/**
 * A feature's trace (L5): the sources it read, what its steps read and wrote of the store with the feature that wrote what each read, and
 * whether a step it ran did something outside the store that outlives it, so the trace is whole.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { getDefaultWorld, getTestWorldWithOptions, testWithWorld, warmPipeline } from "../../test/lib.js";
import { AStepper, declareSteps, type CStepper, type IHasCycles, type IStepperCycles } from "../../steps/domains/stepper.js";
import { storeDeclaring } from "../../test/declared-types.js";
import TestSteps from "../../test/TestSteps.js";
import VariablesStepper from "../../../steps/variables-stepper.js";
import Haibun from "../../../steps/haibun-stepper.js";
import { READ_AS_STARTED, STORE_WIDE } from "../domains/feature-trace.js";
import { OUTSIDE_ACTION } from "../../domains/vocabularies.js";
import { OK } from "../../domains/protocol.js";
import { bundleOutputKey, featureImportsKey } from "../../domains/digest.js";
import { FeatureEffects } from "./feature-effects.js";
import { FeatureVariables } from "./feature-variables.js";

const LABEL = "Note";
const STEPPERS = ["Graph", "Mail"];

beforeAll(warmPipeline);

describe("a feature's trace", () => {
	it("states each key read once, with the feature that wrote it, leaves out a read of its own write, and states each record written", async () => {
		const writers = new Map<string, string>();
		const store = storeDeclaring({ [LABEL]: {} });
		const first = new FeatureEffects(getDefaultWorld(), "/first", writers);
		store.observeWith(first);
		await store.versionOf({ label: LABEL, id: "n1" });
		await store.clear(LABEL);
		await store.query({ namedGraph: LABEL });
		expect(first.trace([], {})).toEqual({ sources: {}, used: { [LABEL]: READ_AS_STARTED }, generated: [STORE_WIDE, LABEL].sort(), recorded: true });
		const second = new FeatureEffects(getDefaultWorld(), "/second", writers);
		store.observeWith(second);
		await store.query({});
		expect(second.trace([], {}).used, "the feature that wrote the store before the read").toEqual({ [STORE_WIDE]: "/first" });
	});

	it("records the reads and writes of a named store, opened before or after the feature's trace starts", async () => {
		const world = getDefaultWorld();
		const variables = new FeatureVariables(world);
		const before = variables.openNamedStore("before");
		const effects = new FeatureEffects(world, "/named", new Map());
		world.runtime.featureEffects = effects;
		variables.observeWith(effects);
		const after = variables.openNamedStore("after");
		await after.query({});
		await before.clear(LABEL);
		expect(effects.trace([], {})).toEqual({ sources: {}, used: { [STORE_WIDE]: READ_AS_STARTED }, generated: [STORE_WIDE, LABEL].sort(), recorded: true });
	});

	it("reads a key of a store that opened empty as actuality started, and keeps the writer of the whole store", () => {
		const writers = new Map<string, string>();
		const first = new FeatureEffects(getDefaultWorld(), "/first", writers);
		first.wrote(LABEL, "n1");
		first.wrote("Email", "e1");
		const second = new FeatureEffects(getDefaultWorld(), "/second", writers);
		second.openedEmpty([LABEL]);
		for (const key of [`${LABEL}:n1`, LABEL, "Email:e1", STORE_WIDE]) second.read(key);
		expect(second.trace([], {}).used).toEqual({ [LABEL]: READ_AS_STARTED, "Email:e1": "/first", [STORE_WIDE]: "/first" });
	});

	it("states the records it read as actuality started by their type, and each record a feature wrote by itself, so its size doesn't grow with the store", () => {
		const writers = new Map<string, string>();
		new FeatureEffects(getDefaultWorld(), "/first", writers).wrote(LABEL, "made");
		const reader = new FeatureEffects(getDefaultWorld(), "/reader", writers);
		for (let at = 0; at < 1000; at++) for (const label of [LABEL, "Email"]) reader.read(`${label}:${at}`);
		reader.read(`${LABEL}:made`);
		expect(reader.trace([], {}).used).toEqual({ [LABEL]: READ_AS_STARTED, Email: READ_AS_STARTED, [`${LABEL}:made`]: "/first" });
		reader.read(LABEL);
		expect(reader.trace([], {}).used, "the read of the type itself states the type's writer").toEqual({ [LABEL]: "/first", Email: READ_AS_STARTED, [`${LABEL}:made`]: "/first" });
	});

	it("records a write a stepper's start cycle makes as the starting feature's own", async () => {
		class StartWrites extends AStepper implements IHasCycles {
			description = "Writes a record as each feature starts.";
			cycles: IStepperCycles = { startFeature: () => this.getWorld().shared.getStore().clear(LABEL) };
			steps = declareSteps({});
		}
		const world = getTestWorldWithOptions();
		world.runtime.digest = {};
		const { featureResults } = await testWithWorld(world, [{ path: "/features/started", content: "given noted as 1" }], [VariablesStepper, StartWrites]);
		expect(featureResults[0]?.trace?.generated).toContain(LABEL);
	});

	it("reads each source that doesn't name a stepper, and the source of each stepper whose steps it ran", () => {
		const effects = new FeatureEffects(getDefaultWorld(), "/feature", new Map());
		effects.ran("Graph", false);
		const digest = { src: "s1", Graph: "g1", Mail: "m1" };
		expect(effects.trace(STEPPERS, digest).sources).toEqual({ src: "s1", Graph: "g1" });
	});

	it("reads the sources of each bundle output a file its pages loaded names, and of every output where a page loaded what no one observed", () => {
		const [page, view, report] = [bundleOutputKey("build/page", "src/page.ts"), bundleOutputKey("build/page", "src/view.ts"), bundleOutputKey("build", "src/page.ts")];
		const world = getDefaultWorld();
		world.runtime.servedBundles = { "page.js": [page, report], "view-ABC123.js": [view] };
		const digest = { src: "s1", [page]: "p1", [view]: "v1", [report]: "r1" };
		const none = new FeatureEffects(world, "/features/none.feature", new Map());
		expect(none.trace(STEPPERS, digest).sources, "a feature whose pages loaded no bundle").toEqual({ src: "s1" });
		const loads = new FeatureEffects(world, "/features/loads.feature", new Map());
		loads.loaded("page.js");
		loads.loaded("favicon.ico");
		expect(loads.trace(STEPPERS, digest).sources, "each output the file's name names").toEqual({ src: "s1", [page]: "p1", [report]: "r1" });
		const unseen = new FeatureEffects(world, "/features/unseen.feature", new Map());
		unseen.loadedUnseen();
		expect(unseen.trace(STEPPERS, digest).sources).toEqual(digest);
	});

	it("reads the imports of its own file, and not the imports of another feature's", () => {
		const effects = new FeatureEffects(getDefaultWorld(), "/features/a.feature.ts", new Map());
		const digest = { src: "s1", [featureImportsKey("/features/a.feature.ts")]: "a1", [featureImportsKey("/features/b.feature.ts")]: "b1" };
		expect(effects.trace(STEPPERS, digest).sources).toEqual({ src: "s1", [featureImportsKey("/features/a.feature.ts")]: "a1" });
	});

	it("is whole where no step it ran did something outside the store that outlives it, and isn't where one did", async () => {
		class Outside extends AStepper {
			description = "Sends a message and pauses the feature.";
			steps = declareSteps({
				sends: { exact: "send a note", description: "Sends a note.", contract: { actionType: OUTSIDE_ACTION.send }, action: () => OK },
				pauses: { exact: "pause the feature", description: "Pauses the feature.", contract: { actionType: OUTSIDE_ACTION.control }, action: () => OK },
			});
		}
		const traced = async (content: string, steppers: CStepper[]) => {
			const world = getTestWorldWithOptions();
			world.runtime.digest = {};
			return (await testWithWorld(world, [{ path: "/features/traced", content }], steppers)).featureResults[0]?.trace?.recorded;
		};
		expect(await traced(`The value is noted.\ngiven noted as 1\nvariable noted is 1`, [Haibun, VariablesStepper])).toBe(true);
		expect(await traced(`given noted as 1\npasses`, [VariablesStepper, TestSteps]), "a step that states no effect outside the store").toBe(true);
		expect(await traced("pause the feature", [Outside]), "a ControlAction ends with the feature").toBe(true);
		expect(await traced("send a note", [Outside]), "a SendAction outlives the feature").toBe(false);
	});
});
