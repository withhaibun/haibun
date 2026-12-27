/**
 * A feature's trace (L5): the sources it read, what its steps read and wrote of the store with what each earlier feature had written of what each read, and
 * whether a step it ran left something outside the store.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { getDefaultWorld, getTestWorldWithOptions, testWithWorld, warmPipeline } from "../../test/lib.js";
import { AStepper, declareSteps, type CStepper, type IHasCycles, type IStepperCycles } from "../../steps/domains/stepper.js";
import { storeDeclaring } from "../../test/declared-types.js";
import TestSteps from "../../test/TestSteps.js";
import VariablesStepper from "../../../steps/variables-stepper.js";
import Haibun from "../../../steps/haibun-stepper.js";
import { CAUSE, OUTSIDE_STORE, STORE_WIDE, type TCause, type TObservedWrite } from "../domains/feature-trace.js";
import { curieOf, WRITE_VERB } from "../../records/domains/unit.js";
import { Access } from "../../domains/access-levels.js";
import { MEDIA_TYPE } from "../../domains/media-types.js";
import { BODY_LABEL } from "../../domains/record-labels.js";
import { OUTSIDE_ACTION } from "../../domains/vocabularies.js";
import { OK } from "../../domains/protocol.js";
import { bundleOutputKey, featureImportsKey } from "../../domains/digest.js";
import { FeatureEffects } from "./feature-effects.js";
import { FeatureVariables } from "./feature-variables.js";

const LABEL = "Note";
const STEPPERS = ["Graph", "Mail"];
const DIGEST = expect.any(String);
const BY_FIRST = { "/first": DIGEST };
/** What every feature reads outside the store, where no earlier one left anything there. */
const NOTHING_OUTSIDE = { [OUTSIDE_STORE]: {} };
const aWrite = (label: string, id: string): TObservedWrite => ({ verb: WRITE_VERB.create, parts: [{ label, id, edges: [] }] });

beforeAll(warmPipeline);

describe("a feature's trace", () => {
	it("states each key read once, with the feature that wrote it, leaves out what it wrote itself, and states each record written", async () => {
		const writers = new Map<string, Map<string, string>>();
		const store = storeDeclaring({ [LABEL]: {} });
		const first = new FeatureEffects(getDefaultWorld(), "/first", writers);
		store.observeWith(first);
		await store.versionOf({ label: LABEL, id: "n1" });
		await store.clear(LABEL);
		await store.query({ namedGraph: LABEL });
		expect(first.trace([], {})).toEqual({ sources: {}, used: { [LABEL]: {}, ...NOTHING_OUTSIDE }, generated: { [STORE_WIDE]: DIGEST, [LABEL]: DIGEST } });
		const second = new FeatureEffects(getDefaultWorld(), "/second", writers);
		store.observeWith(second);
		await store.query({});
		expect(second.trace([], {}).used, "the feature that wrote the store before the read").toEqual({ [STORE_WIDE]: BY_FIRST, ...NOTHING_OUTSIDE });
	});

	it("states a removal under each type whose records the removed one owns, which a read of one of them by its id reads", async () => {
		const writers = new Map<string, Map<string, string>>();
		const store = storeDeclaring({ [LABEL]: { contents: [{ field: "body", mediaType: MEDIA_TYPE.plain }] } });
		const traced = async (path: string, act: () => Promise<unknown>) => {
			const effects = new FeatureEffects(getDefaultWorld(), path, writers);
			store.observeWith(effects);
			await act();
			return effects.trace([], {});
		};
		const { generated } = await traced("/writes", () => store.create({ "@type": LABEL, id: "n1", body: "a note", accessLevel: Access.private }));
		const body = Object.keys(generated).find((key) => key.startsWith(curieOf({ label: BODY_LABEL, id: "" })));
		if (body === undefined) throw new Error("the note's text is a Body");
		await traced("/removes", () => store.remove({ label: LABEL, id: "n1" }));
		const { used } = await traced("/reads", () => store.versionOf({ label: BODY_LABEL, id: body.slice(curieOf({ label: BODY_LABEL, id: "" }).length) }));
		expect(used).toEqual({ [BODY_LABEL]: { "/writes": DIGEST, "/removes": DIGEST }, ...NOTHING_OUTSIDE });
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
		expect(effects.trace([], {})).toEqual({ sources: {}, used: { [STORE_WIDE]: {}, ...NOTHING_OUTSIDE }, generated: { [STORE_WIDE]: DIGEST, [LABEL]: DIGEST } });
	});

	it("leaves out what it reads and writes of a store that opens empty with each feature, which hands no feature another's records", () => {
		const writers = new Map<string, Map<string, string>>();
		const opened = (path: string) => {
			const effects = new FeatureEffects(getDefaultWorld(), path, writers);
			effects.openedEmpty([LABEL]);
			return effects;
		};
		const first = opened("/first");
		first.wrote(aWrite(LABEL, "n1"));
		first.wrote(aWrite("Email", "e1"));
		expect(Object.keys(first.trace([], {}).generated).sort()).toEqual([STORE_WIDE, "Email", "Email:e1"].sort());
		const second = opened("/second");
		for (const key of [`${LABEL}:n1`, LABEL, "Email:e1", STORE_WIDE]) second.read(key);
		expect(second.trace([], {}).used).toEqual({ "Email:e1": BY_FIRST, [STORE_WIDE]: BY_FIRST, ...NOTHING_OUTSIDE });
	});

	it("states the records it read as actuality started by their type, and each record a feature wrote by itself, so its size doesn't grow with the store", () => {
		const writers = new Map<string, Map<string, string>>();
		new FeatureEffects(getDefaultWorld(), "/first", writers).wrote(aWrite(LABEL, "made"));
		const reader = new FeatureEffects(getDefaultWorld(), "/reader", writers);
		for (let at = 0; at < 1000; at++) for (const label of [LABEL, "Email"]) reader.read(`${label}:${at}`);
		reader.read(`${LABEL}:made`);
		expect(reader.trace([], {}).used).toEqual({ [LABEL]: BY_FIRST, Email: {}, [`${LABEL}:made`]: BY_FIRST, ...NOTHING_OUTSIDE });
		reader.read(LABEL);
		expect(reader.trace([], {}).used, "the read of the type itself states the type's writer").toEqual({
			[LABEL]: BY_FIRST,
			Email: {},
			[`${LABEL}:made`]: BY_FIRST,
			...NOTHING_OUTSIDE,
		});
	});

	it("states, for a record that no feature wrote, what each earlier feature had written of its type, and leaves out what it wrote itself", () => {
		const writers = new Map<string, Map<string, string>>();
		new FeatureEffects(getDefaultWorld(), "/first", writers).wrote(aWrite(LABEL, "n1"));
		const reader = new FeatureEffects(getDefaultWorld(), "/reader", writers);
		reader.read(`${LABEL}:n2`);
		expect(reader.trace([], {}).used).toEqual({ [LABEL]: BY_FIRST, ...NOTHING_OUTSIDE });
		const both = new FeatureEffects(getDefaultWorld(), "/both", writers);
		both.wrote(aWrite(LABEL, "n3"));
		both.read(`${LABEL}:n2`);
		expect(both.trace([], {}).used).toEqual({ [LABEL]: BY_FIRST, ...NOTHING_OUTSIDE });
	});

	it("states what each earlier feature had written of a type that the feature read after it wrote a record of the type itself", () => {
		const writers = new Map<string, Map<string, string>>();
		new FeatureEffects(getDefaultWorld(), "/first", writers).wrote(aWrite(LABEL, "n1"));
		const both = new FeatureEffects(getDefaultWorld(), "/both", writers);
		both.wrote(aWrite(LABEL, "n2"));
		for (const key of [LABEL, STORE_WIDE]) both.read(key);
		expect(both.trace([], {}).used).toEqual({ [LABEL]: BY_FIRST, [STORE_WIDE]: BY_FIRST, ...NOTHING_OUTSIDE });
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
		expect(featureResults[0]?.trace?.generated).toHaveProperty(LABEL);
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

	it("states that it left something outside the store where a step it ran did something there that outlives it, and not otherwise", async () => {
		class Outside extends AStepper {
			description = "Sends a message and pauses the feature.";
			steps = declareSteps({
				sends: { exact: "send a note", description: "Sends a note.", contract: { actionType: OUTSIDE_ACTION.send }, action: () => OK },
				checks: { exact: "check the service", description: "Checks a service.", contract: { actionType: OUTSIDE_ACTION.check }, action: () => OK },
				pauses: { exact: "pause the feature", description: "Pauses the feature.", contract: { actionType: OUTSIDE_ACTION.control }, action: () => OK },
			});
		}
		const traced = async (content: string, steppers: CStepper[]) => {
			const world = getTestWorldWithOptions();
			world.runtime.digest = {};
			return OUTSIDE_STORE in ((await testWithWorld(world, [{ path: "/features/traced", content }], steppers)).featureResults[0]?.trace?.generated ?? {});
		};
		expect(await traced(`The value is noted.\ngiven noted as 1\nvariable noted is 1`, [Haibun, VariablesStepper])).toBe(false);
		expect(await traced(`given noted as 1\npasses`, [VariablesStepper, TestSteps]), "a step that states no effect outside the store").toBe(false);
		expect(await traced("pause the feature", [Outside]), "a ControlAction ends with the feature").toBe(false);
		expect(await traced("check the service", [Outside]), "a CheckAction changes nothing").toBe(false);
		expect(await traced("send a note", [Outside]), "a SendAction outlives the feature").toBe(true);
	});

	it("states another content of what it left outside the store at each run, and the same where it runs only to provide what the store lost", () => {
		const left = (featureNum: number, cause: TCause) => {
			const world = getDefaultWorld();
			world.tag = { ...world.tag, featureNum };
			world.runtime.featureCauses = { "/sends": cause };
			world.runtime.featureTraces = [{ path: "/sends", passed: true, sources: {}, used: {}, generated: { [OUTSIDE_STORE]: "an earlier run" } }];
			const effects = new FeatureEffects(world, "/sends", new Map());
			effects.ran("Mail", true);
			return effects.trace([], {}).generated[OUTSIDE_STORE];
		};
		const changed: TCause = { kind: CAUSE.input, of: "src", was: "s1", now: "s2", age: 0 };
		expect(left(1, changed)).not.toBe(left(2, changed));
		expect(left(1, { kind: CAUSE.provides, of: "/reads", age: 0 })).toBe("an earlier run");
	});
});
