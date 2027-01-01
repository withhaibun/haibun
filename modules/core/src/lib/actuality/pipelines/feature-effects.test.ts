/**
 * A feature's trace (L5): the sources it read, what its steps read and wrote of the store with what each earlier feature had written of what each read, and
 * whether a step it ran left something outside the store.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import * as z from "zod";
import { beforeAll, describe, expect, it } from "vitest";
import { getDefaultWorld, getTestWorldWithOptions, reachingFiles, testWithWorld, warmPipeline } from "../../test/lib.js";
import { AStepper, declareSteps, type CStepper, type IHasCycles, type IStepperCycles } from "../../steps/domains/stepper.js";
import { storeDeclaring } from "../../test/declared-types.js";
import TestSteps from "../../test/TestSteps.js";
import VariablesStepper from "../../../steps/variables-stepper.js";
import Haibun from "../../../steps/haibun-stepper.js";
import { CAUSE, OUTSIDE_STORE, STORE_WIDE, type TCause, type TFeatureTrace, type TObservedWrite } from "../domains/feature-trace.js";
import { curieOf, WRITE_VERB } from "../../records/domains/unit.js";
import { Access } from "../../domains/access-levels.js";
import { MEDIA_TYPE } from "../../domains/media-types.js";
import { BODY_LABEL, SEQ_PATH_LABEL } from "../../domains/record-labels.js";
import { LinkRelations, PersistedVertexSchema } from "../../domains/resources.js";
import { MADE_HERE } from "../../domains/record-identity.js";
import { declareDomain } from "../../domains/declared-at.js";
import { resolveOrigin } from "../../adapters/source-files.js";
import { seqPathDomainDefinition } from "../domains/seq-path.js";
import { OUTSIDE_ACTION } from "../../domains/vocabularies.js";
import { DOMAIN_FILE_PATH, DOMAIN_FILE_TREE, mapDefinitionsToDomains } from "../../domains/domains.js";
import { READ_FILES_ACTION, WRITE_FILES_ACTION } from "../../domains/storage-port.js";
import { testTempDir } from "../../test/temp-dir.js";
import { OK } from "../../domains/protocol.js";
import { outlivedFeature } from "../../domains/capability-context.js";
import { bundleOutputKey, featureImportsKey } from "../../domains/digest.js";
import { featuresToRun } from "../derivations/feature-currency.js";
import { StepCalls } from "../../steps/pipelines/call-step.js";
import { runSteppers } from "../../actuality/domains/world.js";
import { stepMethodName } from "../../steps/domains/step-method.js";
import { FeatureEffects } from "./feature-effects.js";
import { FeatureVariables } from "./feature-variables.js";
import { NO_TYPES } from "../../test/reached-types.js";

const LABEL = "Note";
const aType = (persistedAs: string) =>
	declareDomain({
		selectors: [persistedAs.toLowerCase()],
		schema: PersistedVertexSchema.extend({ id: z.string() }),
		description: persistedAs,
		topology: { persistedAs, identity: MADE_HERE, id: "id", accessLevel: Access.confidential, properties: { id: LinkRelations.IDENTIFIER.rel } },
	});
const STEPPERS = ["Graph", "Mail"];
const DIGEST = expect.any(String);
const BY_FIRST = { "/first": DIGEST };
/** What every feature reads outside the store, where no earlier one left anything there. */
const NOTHING_OUTSIDE = { [OUTSIDE_STORE]: {} };
const aWrite = (label: string, id: string): TObservedWrite => ({ verb: WRITE_VERB.create, parts: [{ label, id, edges: [] }] });

/** What the instance does as a feature starts. */
let starting: (starter: Starter, index: number) => Promise<unknown> = () => Promise.resolve();
class Starter extends AStepper implements IHasCycles {
	description = "Acts as a feature starts.";
	cycles: IStepperCycles = {
		featureStarted: async ({ index }) => {
			await starting(this, index);
		},
	};
	steps = declareSteps({ sends: { exact: "send as it starts", description: "Sends a note.", contract: { actionType: OUTSIDE_ACTION.send }, action: () => OK } });
	send = () => StepCalls.of(this.getWorld(), runSteppers(this.getWorld())).typed(stepMethodName(this, "sends"), {});
	reads = () => this.getWorld().shared.getStore().query({ namedGraph: LABEL });
}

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
		expect(first.trace([], {})).toEqual({ sources: {}, used: { [LABEL]: {}, ...NOTHING_OUTSIDE }, generated: { [STORE_WIDE]: DIGEST, [LABEL]: DIGEST }, types: NO_TYPES });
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
		const { generated } = await traced("/writes", () => store.create({ "@type": LABEL, id: "n1", body: "a note", accessLevel: Access.confidential }));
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
		expect(effects.trace([], {})).toEqual({ sources: {}, used: { [STORE_WIDE]: {}, ...NOTHING_OUTSIDE }, generated: { [STORE_WIDE]: DIGEST, [LABEL]: DIGEST }, types: NO_TYPES });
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

	it("states each type of which the feature read and wrote records, of a store that opens empty too, and none that a start cycle reached or that records the actuality", () => {
		const world = getDefaultWorld();
		world.domains = mapDefinitionsToDomains([aType(LABEL), aType("Email"), aType("Clock"), seqPathDomainDefinition], resolveOrigin);
		const effects = new FeatureEffects(world, "/feature", new Map());
		effects.starting("Starter", () => effects.wrote(aWrite("Clock", "c1")));
		effects.started();
		effects.openedEmpty([LABEL]);
		effects.wrote(aWrite(LABEL, "n1"));
		effects.wrote(aWrite(SEQ_PATH_LABEL, "s1"));
		for (const key of [curieOf({ label: LABEL, id: "n1" }), "Email", STORE_WIDE]) effects.read(key);
		const { types, generated } = effects.trace([], {});
		expect(types).toEqual({ used: ["Email", LABEL], generated: [LABEL] });
		expect(generated, "a store that opens empty hands no feature another's records").not.toHaveProperty(LABEL);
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
				keeps: { exact: "keep a note", description: "Keeps a note where none is kept.", action: () => (kept.has("a note") ? OK : (kept.add("a note"), outlivedFeature(), OK)) },
			});
		}
		const kept = new Set<string>();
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
		expect(await traced("keep a note", [Outside]), "an act that its code states where it is done").toBe(true);
		expect(await traced("keep a note", [Outside]), "the same line where the act is found done").toBe(false);
	});

	it("states a file a step writes by its path, which the features that read it or its directory read, and no other", async () => {
		const dir = testTempDir("named-files-");
		class Files extends AStepper {
			description = "Writes and reads files of the host.";
			steps = declareSteps({
				writes: {
					gwta: `write a note to {where: ${DOMAIN_FILE_PATH}}`,
					description: "Writes a note.",
					alsoRequires: [WRITE_FILES_ACTION],
					contract: { actionType: OUTSIDE_ACTION.create, changes: [] },
					action: ({ where }) => (writeFileSync(where, "a note"), OK),
				},
				reads: {
					gwta: `read a note from {where: ${DOMAIN_FILE_PATH}}`,
					description: "Reads a note.",
					alsoRequires: [READ_FILES_ACTION],
					contract: { actionType: OUTSIDE_ACTION.check, changes: [] },
					action: () => OK,
				},
				lists: {
					gwta: `list the notes of {where: ${DOMAIN_FILE_TREE}}`,
					description: "Lists notes.",
					alsoRequires: [READ_FILES_ACTION],
					contract: { actionType: OUTSIDE_ACTION.check, changes: [] },
					action: () => OK,
				},
			});
		}
		const world = getTestWorldWithOptions({ options: reachingFiles({ read: [dir], write: [dir] }), moduleOptions: {} });
		world.runtime.digest = {};
		const written = join(dir, "one.txt");
		writeFileSync(join(dir, "two.txt"), "another note");
		const contents = {
			"/features/reads-first": `read a note from "${written}"`,
			"/features/writes": `write a note to "${written}"`,
			"/features/reads": `read a note from "${written}"`,
			"/features/lists": `list the notes of "${dir}"`,
			"/features/other": `read a note from "${join(dir, "two.txt")}"`,
		};
		const { ok, featureResults } = await testWithWorld(
			world,
			Object.entries(contents).map(([path, content]) => ({ path, content })),
			[Files],
		);
		expect(ok).toBe(true);
		const traces = featureResults.map(
			({ path, trace }): TFeatureTrace => ({
				path,
				passed: true,
				source: path === "/features/writes" ? "f0" : "f1",
				sources: {},
				used: trace?.used ?? {},
				generated: trace?.generated ?? {},
				types: NO_TYPES,
			}),
		);
		expect(
			traces.flatMap(({ generated }) => (OUTSIDE_STORE in generated ? [generated] : [])),
			"no feature leaves what isn't named",
		).toEqual([]);
		const listed = Object.keys(contents);
		const reruns = featuresToRun(listed, traces, { sources: Object.fromEntries(listed.map((path) => [path, "f1"])), fingerprints: {} }, 0);
		expect(
			reruns.map(({ path }) => path),
			"the changed writer and the features that read what it writes",
		).toEqual(["/features/writes", "/features/reads", "/features/lists"]);
	});

	describe("where an instance's start acts", () => {
		/** Runs three features of an instance that `acts` as each starts, the first two of which state nothing of their own, and returns their traces. */
		const traced = async (acts: (sender: Starter, index: number) => Promise<unknown>, line = "passes") => {
			starting = acts;
			const world = getTestWorldWithOptions();
			world.runtime.digest = { config: "c1", Starter: "s1", TestSteps: "t1" };
			const features = ["/features/a", "/features/b", "/features/c"].map((path, at) => ({ path, content: at === 2 ? line : "passes" }));
			const { featureResults } = await testWithWorld(world, features, [TestSteps, Starter]);
			return featureResults.map(({ path, trace }): TFeatureTrace => {
				if (trace === undefined) throw new Error(`${path} has no trace`);
				return { path, passed: true, source: "f1", sources: trace.sources, used: trace.used, generated: trace.generated, types: trace.types };
			});
		};
		const sends = (starter: Starter) => starter.send();
		const outside = (traces: readonly TFeatureTrace[]) => traces.map(({ generated }) => OUTSIDE_STORE in generated);
		/** The features that run again once `changed` holds another digest. */
		const stale = (traces: readonly TFeatureTrace[], changed: string) => {
			const listed = traces.map(({ path }) => path);
			const fingerprints = { config: "c1", Starter: "s1", TestSteps: "t1", [changed]: "changed" };
			return featuresToRun(listed, traces, { sources: Object.fromEntries(listed.map((path) => [path, "f1"])), fingerprints }, 0).map(({ path }) => path);
		};
		const ALL = ["/features/a", "/features/b", "/features/c"];

		it("states no act of the start as the feature's that runs first, and states the same act of a feature's line", async () => {
			expect(outside(await traced(sends))).toEqual([false, false, false]);
			expect(outside(await traced(sends, "send as it starts")), "the line of the last").toEqual([false, false, true]);
		});

		it("makes each feature stale where the start's source, the config or an option changed, also where the start acted for the first alone", async () => {
			const acting = {
				"a step as each feature starts": sends,
				"a step as the first starts": (starter: Starter, index: number) => (index === 1 ? starter.send() : Promise.resolve()),
				"a read alone, since the store kept what an earlier start wrote": (starter: Starter) => starter.reads(),
			};
			for (const [said, acts] of Object.entries(acting))
				for (const changed of ["Starter", "config"]) expect(stale(await traced(acts), changed), `${said}: ${changed}`).toEqual(ALL);
			expect(stale(await traced(() => Promise.resolve()), "Starter"), "a start that acts on nothing").toEqual([]);
		});
	});

	it("states another content of what it left outside the store at each run, and the same where it runs only to provide what the store lost", () => {
		const left = (featureNum: number, cause: TCause) => {
			const world = getDefaultWorld();
			world.tag = { ...world.tag, featureNum };
			world.runtime.featureCauses = { "/sends": cause };
			world.runtime.featureTraces = [{ path: "/sends", passed: true, sources: {}, used: {}, generated: { [OUTSIDE_STORE]: "an earlier run" }, types: NO_TYPES }];
			const effects = new FeatureEffects(world, "/sends", new Map());
			effects.ran("Mail", true);
			return effects.trace([], {}).generated[OUTSIDE_STORE];
		};
		const changed: TCause = { kind: CAUSE.input, of: "src", was: "s1", now: "s2", age: 0 };
		expect(left(1, changed)).not.toBe(left(2, changed));
		expect(left(1, { kind: CAUSE.provides, of: "/reads", age: 0 })).toBe("an earlier run");
	});
});
