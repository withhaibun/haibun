/**
 * The read of task states over a store: each state from the records, edges, assertions and invalidations the store holds, a fixed
 * count of store reads whatever the count of records, the refusal of a set past the bound, and the records that conform to a waypoint.
 */
import { MADE_HERE } from "../../domains/record-identity.js";
import { describe, expect, it } from "vitest";
import { runEngineWrite } from "../domains/engine-writes.js";
import * as z from "zod";
import { declareDomain } from "../../domains/declared-at.js";
import { mapDefinitionsToDomains } from "../../domains/domains.js";
import { resolveOrigin } from "../../adapters/source-files.js";
import { OPEN_TEST_LEVELS, storeOfDomains, WRITER_DEFINITIONS } from "../../test/declared-types.js";
import { SEQ_PATH_LABEL } from "../../domains/record-labels.js";
import { stepMethodName } from "../../steps/domains/step-method.js";
import { Access, AccessQuery, LinkRelations, PersistedVertexSchema, type AccessLevel, type Visibility } from "../../domains/resources.js";
import { readerAt, runAsInstance, runInCall, runReadingAsTheInstance } from "../../domains/capability-context.js";
import {
	EARL_ASSERTION_EDGE,
	EARL_LABEL,
	EARL_OUTCOME,
	earlDomainDefinitions,
	TEST_CASE_KIND,
	TEST_SUBJECT_EDGE,
	TEST_SUBJECT_KIND,
	waypointTestCase,
	type TNamedTest,
} from "../../domains/earl.js";
import { EXCEEDED_BOUND, REFUSAL_CAUSE } from "../../domains/refusal.js";
import { RECORDED_STATUS } from "../../domains/protocol.js";
import { typeCollectionRemedy, type TIndividualAddress } from "../../domains/references.js";
import { INVALIDATION_DOMAINS, INVALIDATION_LABEL } from "../domains/invalidation.js";
import { NODE_KEY, referenceTo } from "../domains/unit.js";
import { featureTestId } from "../domains/suite.js";
import { TASK_STATE, TASK_STATES_FIELD, TASK_WAITS_FOR_FIELD } from "../domains/task-state.js";
import { pageRecordGoneRefusal, RecordQueries } from "./record-query.js";
import { getDefaultWorld } from "../../test/lib.js";
import { GraphQuerySchema, MAX_REACHING_RECORDS, PAGE_ROWS, pageBound } from "../../steps/domains/quad-types.js";
import { EDGES_FIELD } from "../domains/individual-with-edges.js";
import { writeEarlAssertions } from "./earl-assertions.js";
import { incompleteTasks, readCriteria, readStatingCalls, readTaskStates, type TTaskStatesPorts } from "./task-states.js";
import { DECLARED_READ_BOUND, exceeded } from "./declared-edge-reads.js";
import { EARL_TEST_REQUIREMENT, HAIBUN_URN } from "../../domains/vocabularies.js";
import { directStaleRecordsPorts } from "../../test/stale-records-ports.js";
import { ACTION_STATUS, type TActionStatus } from "../../domains/action-status.js";

const TASK = "Task";
const NOTE = "Remark";
const ACTIVITY = "Activity";
const DOCUMENT = "Document";
const ROW = "Row";
/** The top of the repository of these tests' files. */
const TOP = "/repository";
/** The files of a working directory `suite` beneath the top of the repository, each held by the package `p`. */
const FILES: TTaskStatesPorts["files"] = { path: (file) => (file.startsWith(`${TOP}/`) ? `p/${file.slice(TOP.length + 1)}` : `p/suite/${file}`) };
const AT = "2026-12-06T00:00:00.000Z";
const Identified = PersistedVertexSchema.extend({ id: z.string() });
const DOMAINS = [
	declareDomain({
		selectors: ["task"],
		schema: Identified.extend({ actionStatus: z.string() }),
		description: "A task.",
		topology: {
			persistedAs: TASK,
			identity: MADE_HERE,
			id: "id",
			accessLevel: [Access.confidential, Access.unrestricted],
			properties: { id: LinkRelations.IDENTIFIER.rel, actionStatus: LinkRelations.ACTION_STATUS.rel },
			edges: {
				[LinkRelations.REQUIRES.rel]: { rel: LinkRelations.REQUIRES.rel, range: TASK, reference: true },
				[LinkRelations.PART_OF.rel]: { rel: LinkRelations.PART_OF.rel, range: TASK, reference: true },
				[LinkRelations.REPLACES.rel]: { rel: LinkRelations.REPLACES.rel, range: TASK, reference: true },
				[LinkRelations.CONFORMS_TO.rel]: { rel: LinkRelations.CONFORMS_TO.rel, range: [EARL_LABEL.testCase, DOCUMENT], reference: true },
			},
		},
	}),
	declareDomain({
		selectors: ["document"],
		schema: Identified,
		description: "A document, whose id is its path from the top of its repository.",
		topology: { persistedAs: DOCUMENT, identity: MADE_HERE, id: "id", accessLevel: [Access.confidential, Access.unrestricted], properties: { id: LinkRelations.IDENTIFIER.rel } },
	}),
	declareDomain({
		selectors: ["remark"],
		schema: Identified,
		description: "A remark that conforms to a waypoint and doesn't state an actionStatus.",
		topology: {
			persistedAs: NOTE,
			identity: MADE_HERE,
			id: "id",
			accessLevel: [Access.confidential, Access.unrestricted],
			properties: { id: LinkRelations.IDENTIFIER.rel },
			edges: { [LinkRelations.CONFORMS_TO.rel]: { rel: LinkRelations.CONFORMS_TO.rel, range: EARL_LABEL.testCase, reference: true } },
		},
	}),
	declareDomain({
		selectors: ["activity"],
		schema: Identified.extend({ endedAtTime: z.string().nullable().optional() }),
		description: "An activity that names the task it carries out as its plan, open until it states when it ended.",
		topology: {
			persistedAs: ACTIVITY,
			identity: MADE_HERE,
			id: "id",
			accessLevel: [Access.confidential, Access.unrestricted],
			properties: { id: LinkRelations.IDENTIFIER.rel, endedAtTime: LinkRelations.ENDED_AT_TIME.rel },
			edges: { [LinkRelations.HAD_PLAN.rel]: { rel: LinkRelations.HAD_PLAN.rel, range: TASK, reference: true } },
		},
	}),
	declareDomain({
		selectors: ["row"],
		schema: Identified.extend({ name: z.string(), validFor: z.string().optional() }),
		description: "A row of a plan, a requirement whose verdict its parts state.",
		topology: {
			persistedAs: ROW,
			identity: MADE_HERE,
			id: "id",
			subClassOf: EARL_TEST_REQUIREMENT,
			accessLevel: [Access.confidential, Access.unrestricted],
			properties: { id: LinkRelations.IDENTIFIER.rel, name: LinkRelations.NAME.rel, validFor: LinkRelations.VALID_FOR.rel },
			displayLabel: "name",
			edges: {
				[LinkRelations.PART_OF.rel]: { rel: LinkRelations.PART_OF.rel, range: ROW, reference: true },
				[LinkRelations.CONFORMS_TO.rel]: { rel: LinkRelations.CONFORMS_TO.rel, range: [EARL_LABEL.testCase, DOCUMENT], reference: true },
			},
		},
	}),
	...earlDomainDefinitions,
	...INVALIDATION_DOMAINS,
];
const WAYPOINT = waypointTestCase("the release is signed").id;
const task = (id: string) => ({ persistedAs: TASK, id });
/** The address of the test case `id`. */
const test = (id: string) => ({ persistedAs: EARL_LABEL.testCase, id });
/** The cause of the prerequisite `id` the store doesn't hold, which the task `by` requires. */
const unheldNamedBy = (id: string, by: string) => ({ cause: REFUSAL_CAUSE.unheld, ref: task(id), namedBy: [{ record: task(by), rel: LinkRelations.REQUIRES.rel }] });

/** A store of the domains, its read counted, and the read's ports over it. */
function storeWithPorts() {
	const store = storeOfDomains(DOMAINS, OPEN_TEST_LEVELS);
	const reads = { count: 0 };
	const counted = {
		readRecords: (query: Parameters<typeof store.readRecords>[0]) => {
			reads.count += 1;
			return store.readRecords(query);
		},
	};
	const ports: TTaskStatesPorts = { ...directStaleRecordsPorts(counted, mapDefinitionsToDomains(DOMAINS, resolveOrigin)), files: FILES };
	return { store, ports, reads };
}
/** The file that declares the feature and the waypoint, by its source, which its tests state, and by its path from the working directory `suite`,
 *  which a record that conforms to it names it by. */
const RELEASE_PATH = "p/suite/features/release.feature";
const RELEASE_FROM_WORKING = "features/release.feature";
const releaseDocument = referenceTo(DOCUMENT, RELEASE_FROM_WORKING);
const FEATURE_AT_PATH = { id: "p/suite/config.json#/features/release.feature#Release", name: "Release", kind: TEST_CASE_KIND.feature, sourcePath: RELEASE_PATH };
const WAYPOINT_AT_PATH = { id: waypointTestCase("the release is signed").id, name: "the release is signed", kind: TEST_CASE_KIND.waypoint, sourcePath: RELEASE_PATH };
/** The node of the task `id` at `actionStatus`, with `edges`. */
const taskNode = (id: string, actionStatus: TActionStatus, edges: Record<string, unknown> = {}) => ({
	[NODE_KEY.type]: TASK,
	id,
	actionStatus,
	accessLevel: Access.unrestricted,
	...edges,
});
/** A feature's test case, as a supervised run names it: its config's id with the feature's path as its fragment. */
const FEATURE_TEST = "p/suite/config.json#/features/release.feature#Release";
/** The EARL assertion of the `outcome` of the test `test`, the waypoint's where none is stated, made by the step `step`. */
const asserted = (
	step: string,
	outcome: (typeof EARL_OUTCOME)[keyof typeof EARL_OUTCOME],
	test: TNamedTest = { id: WAYPOINT, name: "the release is signed", kind: TEST_CASE_KIND.waypoint },
) => ({
	accessLevel: Access.confidential,
	assertor: { id: HAIBUN_URN.actuality, name: "the test's actuality" },
	subject: { id: "urn:test:config" },
	step,
	results: [{ test, result: { outcome } }],
});
/** An invalidation of the task `id` at `accessLevel`, started by a write at `atTime`: at depth 1 a write of a record the task depends on
 *  flags it stale, and at depth 0 the task's own write states it written again. */
const invalidationOf = (
	id: string,
	{ depth, accessLevel, atTime }: { depth: number; accessLevel: AccessLevel; atTime: string } = { depth: 1, accessLevel: Access.unrestricted, atTime: AT },
) => ({
	[NODE_KEY.type]: INVALIDATION_LABEL,
	id: `invalidation ${id} ${depth} ${atTime}`,
	invalidatedType: TASK,
	invalidatedId: id,
	depth,
	actionStatus: ACTION_STATUS.completed,
	attempts: 1,
	scheduledTime: atTime,
	atTime,
	generatedAtTime: atTime,
	accessLevel,
});

describe("readTaskStates", () => {
	it("reads each state from what the store holds: prerequisites, a replacement, a test's latest assertion and an invalidation", async () => {
		const { store, ports } = storeWithPorts();
		await store.merge(taskNode("done", ACTION_STATUS.completed));
		await store.merge(taskNode("waiting", ACTION_STATUS.potential, { [LinkRelations.REQUIRES.rel]: referenceTo(TASK, "open") }));
		await store.merge(taskNode("open", ACTION_STATUS.active, { [LinkRelations.REQUIRES.rel]: referenceTo(TASK, "done") }));
		await store.merge(taskNode("old", ACTION_STATUS.potential));
		await store.merge(taskNode("new", ACTION_STATUS.potential, { [LinkRelations.REPLACES.rel]: referenceTo(TASK, "old") }));
		await store.merge(taskNode("signed", ACTION_STATUS.completed, { [LinkRelations.CONFORMS_TO.rel]: referenceTo(EARL_LABEL.testCase, WAYPOINT) }));
		await runAsInstance(() => writeEarlAssertions(store, asserted("step 1", EARL_OUTCOME.failed), "2026-12-06T00:00:00.000Z"));
		await runAsInstance(() => writeEarlAssertions(store, asserted("step 2", EARL_OUTCOME.passed), "2026-12-06T00:01:00.000Z"));
		await runEngineWrite(() => store.merge(invalidationOf("new")));
		const read = await readTaskStates(ports, ["waiting", "open", "old", "new", "signed"].map(task));
		expect(read).toEqual({
			tasks: [
				{ ...task("waiting"), states: [TASK_STATE.open, TASK_STATE.blocked], prerequisites: [task("open")], waitsFor: [task("open")], unresolved: [], tests: [] },
				{ ...task("open"), states: [TASK_STATE.open, TASK_STATE.unblocked], prerequisites: [task("done")], waitsFor: [], unresolved: [], tests: [] },
				{ ...task("old"), states: [TASK_STATE.open, TASK_STATE.unblocked, TASK_STATE.superseded], prerequisites: [], waitsFor: [], unresolved: [], tests: [] },
				{ ...task("new"), states: [TASK_STATE.open, TASK_STATE.unblocked, TASK_STATE.ready, TASK_STATE.stale], prerequisites: [], waitsFor: [], unresolved: [], tests: [] },
				{ ...task("signed"), states: [TASK_STATE.verified], prerequisites: [], waitsFor: [], unresolved: [], tests: [test(WAYPOINT)] },
			],
		});
	});

	it("reads a task as verified by any test it conforms to, as a feature's, and as refuted where one of its tests failed", async () => {
		const { store, ports } = storeWithPorts();
		const feature = referenceTo(EARL_LABEL.testCase, FEATURE_TEST);
		await store.merge(taskNode("ran", ACTION_STATUS.completed, { [LinkRelations.CONFORMS_TO.rel]: feature }));
		await store.merge(taskNode("both", ACTION_STATUS.completed, { [LinkRelations.CONFORMS_TO.rel]: [feature, referenceTo(EARL_LABEL.testCase, WAYPOINT)] }));
		await runAsInstance(() =>
			writeEarlAssertions(store, asserted("step 1", EARL_OUTCOME.passed, { id: FEATURE_TEST, name: "Release", kind: TEST_CASE_KIND.feature }), "2026-12-06T00:00:00.000Z"),
		);
		await runAsInstance(() => writeEarlAssertions(store, asserted("step 2", EARL_OUTCOME.failed), "2026-12-06T00:01:00.000Z"));
		expect(await readTaskStates(ports, ["ran", "both"].map(task))).toEqual({
			tasks: [
				{ ...task("ran"), states: [TASK_STATE.verified], prerequisites: [], waitsFor: [], unresolved: [], tests: [test(FEATURE_TEST)] },
				{ ...task("both"), states: [TASK_STATE.refuted], prerequisites: [], waitsFor: [], unresolved: [], tests: [test(FEATURE_TEST), test(WAYPOINT)] },
			],
		});
	});

	it("reads a task that conforms to a document as verified where each test whose source is the document's path is proved, and without a verdict where no test states the path", async () => {
		const { store, ports } = storeWithPorts();
		await store.merge(taskNode("released", ACTION_STATUS.completed, { [LinkRelations.CONFORMS_TO.rel]: releaseDocument }));
		await store.merge(taskNode("elsewhere", ACTION_STATUS.completed, { [LinkRelations.CONFORMS_TO.rel]: referenceTo(DOCUMENT, "suite/features/other.feature") }));
		const states = async () => (await readTaskStates(ports, ["released", "elsewhere"].map(task))) as { tasks: { states: string[] }[] };
		await runAsInstance(() => writeEarlAssertions(store, asserted("step 1", EARL_OUTCOME.passed, FEATURE_AT_PATH), "2026-12-06T00:00:00.000Z"));
		expect(
			(await states()).tasks.map((each) => each.states),
			"the one test that states the path is proved",
		).toEqual([[TASK_STATE.verified], []]);
		await runAsInstance(() => writeEarlAssertions(store, asserted("step 2", EARL_OUTCOME.failed, WAYPOINT_AT_PATH), "2026-12-06T00:01:00.000Z"));
		expect(
			(await states()).tasks.map((each) => each.states),
			"a second test of the path is told false",
		).toEqual([[TASK_STATE.refuted], []]);
		await runAsInstance(() => writeEarlAssertions(store, asserted("step 3", EARL_OUTCOME.passed, WAYPOINT_AT_PATH), "2026-12-06T00:02:00.000Z"));
		expect((await states()).tasks.map((each) => each.states)).toEqual([[TASK_STATE.verified], []]);
	});

	it("reads the prerequisites of the task a task is part of, and a parent's parts, from what the store holds", async () => {
		const { store, ports } = storeWithPorts();
		await store.merge(taskNode("first", ACTION_STATUS.active));
		await store.merge(taskNode("lane", ACTION_STATUS.potential, { [LinkRelations.REQUIRES.rel]: referenceTo(TASK, "first") }));
		await store.merge(taskNode("row", ACTION_STATUS.potential, { [LinkRelations.PART_OF.rel]: referenceTo(TASK, "lane") }));
		await store.merge(taskNode("stage", ACTION_STATUS.completed));
		await store.merge(taskNode("step", ACTION_STATUS.active, { [LinkRelations.PART_OF.rel]: referenceTo(TASK, "stage") }));
		await store.merge(taskNode("after", ACTION_STATUS.potential, { [LinkRelations.REQUIRES.rel]: referenceTo(TASK, "stage") }));
		expect(await readTaskStates(ports, ["row", "stage", "after"].map(task))).toEqual({
			tasks: [
				{ ...task("row"), states: [TASK_STATE.open, TASK_STATE.blocked], prerequisites: [task("first")], waitsFor: [task("first")], unresolved: [], tests: [] },
				{ ...task("stage"), states: [], prerequisites: [], waitsFor: [], unresolved: [], tests: [] },
				{ ...task("after"), states: [TASK_STATE.open, TASK_STATE.blocked], prerequisites: [task("stage")], waitsFor: [task("stage")], unresolved: [], tests: [] },
			],
		});
	});

	it("states no task states of a record whose type doesn't state actionStatus", async () => {
		const { store, ports } = storeWithPorts();
		await store.merge({ [NODE_KEY.type]: NOTE, id: "r1", accessLevel: Access.unrestricted });
		expect(await readTaskStates(ports, [{ persistedAs: NOTE, id: "r1" }])).toEqual({
			tasks: [{ persistedAs: NOTE, id: "r1", states: [], prerequisites: [], waitsFor: [], unresolved: [], tests: [] }],
		});
	});

	it("states no task states of a record whose actionStatus isn't a schema.org ActionStatusType, as a step record's recorded status", async () => {
		const { store, ports } = storeWithPorts();
		await store.merge({ ...taskNode("step", ACTION_STATUS.completed), actionStatus: RECORDED_STATUS.completed });
		await store.merge(taskNode("after", ACTION_STATUS.potential, { [LinkRelations.REQUIRES.rel]: referenceTo(TASK, "step") }));
		expect(await readTaskStates(ports, ["step", "after"].map(task))).toEqual({
			tasks: [
				{ ...task("step"), states: [], prerequisites: [], waitsFor: [], unresolved: [], tests: [] },
				// A prerequisite that isn't a task is read as an absent one: its task is neither blocked nor unblocked.
				{ ...task("after"), states: [TASK_STATE.open], prerequisites: [], waitsFor: [], unresolved: [], tests: [] },
			],
		});
	});

	it("reads a task whose prerequisite the store holds as a reference, or doesn't hold, as blocked, and lists the prerequisite", async () => {
		const { store, ports } = storeWithPorts();
		await store.merge({ [NODE_KEY.type]: TASK, [NODE_KEY.id]: "promised", accessLevel: Access.unrestricted });
		await store.merge(taskNode("waits", ACTION_STATUS.potential, { [LinkRelations.REQUIRES.rel]: referenceTo(TASK, "promised") }));
		await store.merge(taskNode("also-waits", ACTION_STATUS.potential, { [LinkRelations.REQUIRES.rel]: referenceTo(TASK, "never-written") }));
		expect(await readTaskStates(ports, ["waits", "also-waits"].map(task))).toEqual({
			tasks: [
				{ ...task("waits"), states: [TASK_STATE.open, TASK_STATE.blocked], prerequisites: [], waitsFor: [], unresolved: [unheldNamedBy("promised", "waits")], tests: [] },
				{
					...task("also-waits"),
					states: [TASK_STATE.open, TASK_STATE.blocked],
					prerequisites: [],
					waitsFor: [],
					unresolved: [unheldNamedBy("never-written", "also-waits")],
					tests: [],
				},
			],
		});
	});

	it("reads the task as unblocked once the record replaces the reference", async () => {
		const { store, ports } = storeWithPorts();
		await store.merge({ [NODE_KEY.type]: TASK, [NODE_KEY.id]: "promised", accessLevel: Access.unrestricted });
		await store.merge(taskNode("waits", ACTION_STATUS.potential, { [LinkRelations.REQUIRES.rel]: referenceTo(TASK, "promised") }));
		await store.merge(taskNode("promised", ACTION_STATUS.completed));
		expect(await readTaskStates(ports, [task("waits")])).toEqual({
			tasks: [{ ...task("waits"), states: [TASK_STATE.open, TASK_STATE.unblocked, TASK_STATE.ready], prerequisites: [task("promised")], waitsFor: [], unresolved: [], tests: [] }],
		});
	});

	it("reads a task that an open activity names as its plan as claimed and not ready, and a task whose activity ended as ready", async () => {
		const { store, ports } = storeWithPorts();
		await store.merge(taskNode("claimed", ACTION_STATUS.potential));
		await store.merge(taskNode("null-ended", ACTION_STATUS.potential));
		await store.merge(taskNode("released", ACTION_STATUS.potential));
		await store.merge({ [NODE_KEY.type]: ACTIVITY, id: "open claim", accessLevel: Access.unrestricted, [LinkRelations.HAD_PLAN.rel]: referenceTo(TASK, "claimed") });
		await store.merge({
			[NODE_KEY.type]: ACTIVITY,
			id: "null-ended claim",
			accessLevel: Access.unrestricted,
			endedAtTime: null,
			[LinkRelations.HAD_PLAN.rel]: referenceTo(TASK, "null-ended"),
		});
		const ended = { [NODE_KEY.type]: ACTIVITY, id: "ended claim", accessLevel: Access.unrestricted, endedAtTime: AT, [LinkRelations.HAD_PLAN.rel]: referenceTo(TASK, "released") };
		await store.merge(ended);
		expect(await readTaskStates(ports, ["claimed", "null-ended", "released"].map(task))).toEqual({
			tasks: [
				{ ...task("claimed"), states: [TASK_STATE.open, TASK_STATE.unblocked], prerequisites: [], waitsFor: [], unresolved: [], tests: [] },
				{ ...task("null-ended"), states: [TASK_STATE.open, TASK_STATE.unblocked], prerequisites: [], waitsFor: [], unresolved: [], tests: [] },
				{ ...task("released"), states: [TASK_STATE.open, TASK_STATE.unblocked, TASK_STATE.ready], prerequisites: [], waitsFor: [], unresolved: [], tests: [] },
			],
		});
	});

	it("reads one task and a hundred in the same count of store reads", async () => {
		const readsOf = async (count: number) => {
			const { store, ports, reads } = storeWithPorts();
			const ids = Array.from({ length: count }, (_, n) => `t${n}`);
			for (const [n, id] of ids.entries()) {
				const edges = { [LinkRelations.REQUIRES.rel]: referenceTo(TASK, `before ${n}`), [LinkRelations.CONFORMS_TO.rel]: referenceTo(EARL_LABEL.testCase, WAYPOINT) };
				await store.merge(taskNode(`before ${n}`, ACTION_STATUS.completed));
				await store.merge(taskNode(id, ACTION_STATUS.potential, edges));
				await runEngineWrite(() => store.merge(invalidationOf(id)));
			}
			await runAsInstance(() => writeEarlAssertions(store, asserted("step 1", EARL_OUTCOME.passed), AT));
			const read = await readTaskStates(ports, ids.map(task));
			expect(read).toEqual({
				tasks: ids.map((id, n) => ({
					...task(id),
					states: [TASK_STATE.open, TASK_STATE.unblocked, TASK_STATE.ready, TASK_STATE.stale, TASK_STATE.verified],
					prerequisites: [task(`before ${n}`)],
					waitsFor: [],
					unresolved: [],
					tests: [test(WAYPOINT)],
				})),
			});
			return reads.count;
		};
		expect(await readsOf(100)).toBe(await readsOf(1));
	});

	it("refuses more records than its bound with the bound, the count and a remedy that opens the type's collection, and doesn't read", async () => {
		const { ports, reads } = storeWithPorts();
		const records = Array.from({ length: DECLARED_READ_BOUND + 1 }, (_, n) => task(`t${n}`));
		expect(await readTaskStates(ports, records)).toEqual({
			refused: { cause: REFUSAL_CAUSE.exceeds, bound: EXCEEDED_BOUND.records, stated: String(DECLARED_READ_BOUND + 1), held: String(DECLARED_READ_BOUND) },
			remedy: typeCollectionRemedy(TASK),
		});
		expect(reads.count).toBe(0);
	});
});

describe("incompleteTasks", () => {
	it("returns each required record that isn't a completed task, in order: an open one with its status, a reference and an absent one", async () => {
		const { store, ports } = storeWithPorts();
		await store.merge(taskNode("done", ACTION_STATUS.completed));
		await store.merge(taskNode("active", ACTION_STATUS.active, { [LinkRelations.REQUIRES.rel]: referenceTo(TASK, "referenced") }));
		const read = await incompleteTasks(ports, ["done", "active", "referenced", "absent"].map(task));
		expect(read).toEqual([{ prerequisite: task("active"), actionStatus: ACTION_STATUS.active }, { prerequisite: task("referenced") }, { prerequisite: task("absent") }]);
		expect(await incompleteTasks(ports, [task("done")])).toEqual([]);
	});
});

describe("a page of RecordQueries: its derived column", () => {
	const query = (label = TASK) => ({ label, bound: pageBound(PAGE_ROWS), accessLevel: AccessQuery.all });
	it("adds each task's states to every page of a type that states an actionStatus, and none to a page of a type that doesn't", async () => {
		const { store, ports } = storeWithPorts();
		await store.merge(taskNode("done", ACTION_STATUS.completed));
		await store.merge(taskNode("waiting", ACTION_STATUS.potential, { [LinkRelations.REQUIRES.rel]: referenceTo(TASK, "done") }));
		await store.merge({ [NODE_KEY.type]: NOTE, id: "r1", accessLevel: Access.unrestricted });
		const read = (q: ReturnType<typeof query>) => new RecordQueries(getDefaultWorld()).page(q, (compiled) => store.readRecords(compiled), ports);
		const derived = await read(query());
		if (!("vertices" in derived)) throw new Error(`the page is refused: ${JSON.stringify(derived)}`);
		expect(Object.fromEntries(derived.vertices.map((vertex) => [vertex.id, vertex[TASK_STATES_FIELD]]))).toEqual({
			done: [],
			waiting: [TASK_STATE.open, TASK_STATE.unblocked, TASK_STATE.ready],
		});
		const plain = await read(query(NOTE));
		if (!("vertices" in plain)) throw new Error(`the page is refused: ${JSON.stringify(plain)}`);
		expect(plain.vertices.map((vertex) => TASK_STATES_FIELD in vertex)).toEqual([false]);
	});

	it("states a reference to each prerequisite a blocked record waits for, which a view links", async () => {
		const { store, ports } = storeWithPorts();
		await store.merge(taskNode("first", ACTION_STATUS.active));
		await store.merge(taskNode("next", ACTION_STATUS.potential, { [LinkRelations.REQUIRES.rel]: referenceTo(TASK, "first") }));
		const page = await new RecordQueries(getDefaultWorld()).page(query(), (compiled) => store.readRecords(compiled), ports);
		if (!("vertices" in page)) throw new Error(`the page is refused: ${JSON.stringify(page)}`);
		expect(Object.fromEntries(page.vertices.map((vertex) => [vertex.id, vertex[TASK_WAITS_FOR_FIELD]]))).toEqual({ first: [], next: [referenceTo(TASK, "first")] });
	});
});

describe("a page of RecordQueries: its withEdges", () => {
	const read = (withEdges?: number) => {
		const { store, ports } = storeWithPorts();
		return {
			store,
			run: () =>
				new RecordQueries(getDefaultWorld()).page(
					{ label: TASK, bound: pageBound(PAGE_ROWS), accessLevel: AccessQuery.all, ...(withEdges === undefined ? {} : { withEdges }) },
					(compiled) => store.readRecords(compiled),
					ports,
				),
		};
	};
	it("returns the outgoing edges of the page's first records in the same read, and leaves the others as the store read them", async () => {
		const { store, run } = read(1);
		await store.merge(taskNode("a-done", ACTION_STATUS.completed));
		await store.merge(taskNode("b-waiting", ACTION_STATUS.potential, { [LinkRelations.REQUIRES.rel]: referenceTo(TASK, "a-done") }));
		const page = await run();
		if (!("vertices" in page)) throw new Error(`the page is refused: ${JSON.stringify(page)}`);
		const edged = page.vertices.filter((vertex) => EDGES_FIELD in vertex);
		expect(edged, "only the first record of the page states its edges").toHaveLength(1);
		expect(edged[0]?.[EDGES_FIELD]).toEqual(expect.any(Array));
	});

	it("is refused where the store doesn't hold a record the page read, rather than stating that it has no edges", async () => {
		const { ports } = storeWithPorts();
		const elsewhere = storeWithPorts().store;
		await elsewhere.merge(taskNode("gone", ACTION_STATUS.completed));
		const query = { label: TASK, bound: pageBound(PAGE_ROWS), accessLevel: AccessQuery.all, withEdges: 1 };
		const page = await new RecordQueries(getDefaultWorld()).page(query, (compiled) => elsewhere.readRecords(compiled), ports);
		expect(page).toEqual({ refused: pageRecordGoneRefusal(TASK, "gone") });
	});

	it("is refused by the schema past the records one read follows, and a query without it returns no edges", async () => {
		expect(GraphQuerySchema.safeParse({ label: TASK, bound: pageBound(1), accessLevel: AccessQuery.all, withEdges: MAX_REACHING_RECORDS + 1 }).success).toBe(false);
		const { store, run } = read();
		await store.merge(taskNode("c", ACTION_STATUS.completed));
		const page = await run();
		if (!("vertices" in page)) throw new Error("the page is refused");
		expect(page.vertices.every((vertex) => !(EDGES_FIELD in vertex))).toBe(true);
	});
});

describe("readTaskStates as an unrestricted reader", () => {
	it("reads an unrestricted assertion whose step the reader doesn't read, without that step", async () => {
		const { store, ports } = storeWithPorts();
		await store.merge(taskNode("signed", ACTION_STATUS.completed, { [LinkRelations.CONFORMS_TO.rel]: referenceTo(EARL_LABEL.testCase, WAYPOINT) }));
		await runAsInstance(() => writeEarlAssertions(store, { ...asserted("step 1", EARL_OUTCOME.passed), accessLevel: Access.unrestricted }, AT));
		const withoutStep = {
			...ports.store,
			readRecords: async (query: Parameters<typeof store.readRecords>[0]) => {
				const read = await ports.store.readRecords(query);
				return { ...read, vertices: read.vertices.map(({ [EARL_ASSERTION_EDGE.wasStatedBy]: _step, ...vertex }) => vertex) };
			},
		};
		const read = await readTaskStates({ ...ports, store: withoutStep }, [task("signed")]);
		expect(read).toMatchObject({ tasks: [{ ...task("signed"), states: [TASK_STATE.verified] }] });
	});

	/** The ports a reader holds: its reads at the call in force, and whether a flagged record was written again read as the instance. */
	const instancePorts = (ports: TTaskStatesPorts): TTaskStatesPorts => ({ ...ports, asInstance: runReadingAsTheInstance });
	const asPublic = <T>(work: () => Promise<T>): Promise<T> => runInCall(readerAt(Access.unrestricted), work);
	const LATER = "2026-12-06T00:05:00.000Z";
	/** What the records an unrestricted reader reads state of a task without a prerequisite or a test. */
	const IN_READ = { holds: [TASK_STATE.unblocked, TASK_STATE.ready] };

	it("reads a task whose prerequisite is confidential as blocked to a confidential reader, and answers an unrestricted one as where the task has no prerequisite", async () => {
		const statesAt = async (level: Visibility, requires: Record<string, unknown>) => {
			const { store, ports } = storeWithPorts();
			await store.merge({ ...taskNode("t2", ACTION_STATUS.potential), accessLevel: Access.confidential });
			await store.merge(taskNode("t1", ACTION_STATUS.potential, requires));
			return await runInCall(readerAt(level), () => readTaskStates(instancePorts(ports), [task("t1")]));
		};
		const requires = { [LinkRelations.REQUIRES.rel]: referenceTo(TASK, "t2") };
		expect(await statesAt(Access.confidential, requires)).toMatchObject({ tasks: [{ states: [TASK_STATE.open, TASK_STATE.blocked] }] });
		expect(await statesAt(Access.confidential, {})).toMatchObject({ tasks: [{ states: [TASK_STATE.open, TASK_STATE.unblocked, TASK_STATE.ready] }] });
		const answered = await statesAt(Access.unrestricted, requires);
		expect(answered).toMatchObject({ tasks: [{ states: [TASK_STATE.open], inRead: IN_READ }] });
		expect(answered).toEqual(await statesAt(Access.unrestricted, {}));
	});

	it("reads a task flagged at unrestricted and written again privately as current, and states no field of the confidential invalidation", async () => {
		const { store, ports } = storeWithPorts();
		await store.merge(taskNode("t1", ACTION_STATUS.potential));
		await runEngineWrite(() => store.merge(invalidationOf("t1")));
		await runEngineWrite(() => store.merge(invalidationOf("t1", { depth: 0, accessLevel: Access.confidential, atTime: LATER })));
		const read = await asPublic(() => readTaskStates(instancePorts(ports), [task("t1")]));
		expect(read).toStrictEqual({ tasks: [{ ...task("t1"), states: [TASK_STATE.open], inRead: IN_READ, prerequisites: [], waitsFor: [], unresolved: [], tests: [] }] });
	});

	it("reads a task as stale where the latest assertion of its test is flagged, and current once a later assertion states the verdict again", async () => {
		const { store, ports } = storeWithPorts();
		await store.merge(taskNode("signed", ACTION_STATUS.completed, { [LinkRelations.CONFORMS_TO.rel]: referenceTo(EARL_LABEL.testCase, WAYPOINT) }));
		const [flagged] = await runAsInstance(() => writeEarlAssertions(store, asserted("step 1", EARL_OUTCOME.passed), "2026-12-06T00:00:00.000Z"));
		await runEngineWrite(() => store.merge({ ...invalidationOf("signed"), id: `invalidation ${flagged}`, invalidatedType: EARL_LABEL.assertion, invalidatedId: flagged }));
		expect(await readTaskStates(ports, [task("signed")])).toEqual({
			tasks: [{ ...task("signed"), states: [TASK_STATE.stale, TASK_STATE.verified], prerequisites: [], waitsFor: [], unresolved: [], tests: [test(WAYPOINT)] }],
		});
		await runAsInstance(() => writeEarlAssertions(store, asserted("step 2", EARL_OUTCOME.passed), "2026-12-06T00:01:00.000Z"));
		expect(await readTaskStates(ports, [task("signed")]), "the evaluation after the write").toEqual({
			tasks: [{ ...task("signed"), states: [TASK_STATE.verified], prerequisites: [], waitsFor: [], unresolved: [], tests: [test(WAYPOINT)] }],
		});
	});

	it("reads a test case by its own latest verdict, and a task its test refutes as refuted", async () => {
		const { store, ports } = storeWithPorts();
		const test = { persistedAs: EARL_LABEL.testCase, id: WAYPOINT };
		const states = async (...records: TIndividualAddress[]) => {
			const read = await readTaskStates(ports, records);
			return "refused" in read ? read : read.tasks.map((each) => each.states);
		};
		await store.merge(taskNode("signed", ACTION_STATUS.completed, { [LinkRelations.CONFORMS_TO.rel]: referenceTo(EARL_LABEL.testCase, WAYPOINT) }));
		expect(await states(test, task("signed")), "no assertion states a verdict").toEqual([[], []]);
		await runAsInstance(() => writeEarlAssertions(store, asserted("step 1", EARL_OUTCOME.failed), "2026-12-06T00:00:00.000Z"));
		expect(await states(test, task("signed"))).toEqual([[TASK_STATE.refuted], [TASK_STATE.refuted]]);
		await runAsInstance(() => writeEarlAssertions(store, asserted("step 2", EARL_OUTCOME.passed), "2026-12-06T00:01:00.000Z"));
		expect(await states(test, task("signed"))).toEqual([[TASK_STATE.verified], [TASK_STATE.verified]]);
	});

	it("reads a task flagged at unrestricted alone as stale, stating the state and no field of an invalidation", async () => {
		const { store, ports } = storeWithPorts();
		await store.merge(taskNode("t1", ACTION_STATUS.potential));
		await runEngineWrite(() => store.merge(invalidationOf("t1")));
		const read = await asPublic(() => readTaskStates(instancePorts(ports), [task("t1")]));
		expect(read).toStrictEqual({
			tasks: [{ ...task("t1"), states: [TASK_STATE.open, TASK_STATE.stale], inRead: IN_READ, prerequisites: [], waitsFor: [], unresolved: [], tests: [] }],
		});
	});

	it("doesn't read a task flagged privately as stale to an unrestricted reader, and reads it stale to a confidential one", async () => {
		const { store, ports } = storeWithPorts();
		await store.merge(taskNode("t1", ACTION_STATUS.potential));
		await runEngineWrite(() => store.merge(invalidationOf("t1", { depth: 1, accessLevel: Access.confidential, atTime: AT })));
		const read = await asPublic(() => readTaskStates(instancePorts(ports), [task("t1")]));
		expect(read).toStrictEqual({ tasks: [{ ...task("t1"), states: [TASK_STATE.open], inRead: IN_READ, prerequisites: [], waitsFor: [], unresolved: [], tests: [] }] });
		const privately = await runInCall(readerAt(Access.confidential), () => readTaskStates(instancePorts(ports), [task("t1")]));
		expect(privately, "a confidential reader reads the confidential invalidation").toStrictEqual({
			tasks: [{ ...task("t1"), states: [TASK_STATE.open, TASK_STATE.unblocked, TASK_STATE.ready, TASK_STATE.stale], prerequisites: [], waitsFor: [], unresolved: [], tests: [] }],
		});
	});
});

describe("readStatingCalls", () => {
	const STATED = { actionStatus: RECORDED_STATUS.completed, level: "info", actuality: "1", generatedAtTime: AT, recordedAtTime: AT, performedBy: "urn:test:person" };
	const activity = (id: string, accessLevel: AccessLevel, stated: { actualityLevel: string; stepText: string; called?: string }) => ({
		[NODE_KEY.type]: SEQ_PATH_LABEL,
		id,
		accessLevel,
		...STATED,
		...stated,
	});

	it("reads the method and the line of each step, and none of a record that states no step or that the caller doesn't read", async () => {
		const definitions = [...WRITER_DEFINITIONS];
		const store = storeOfDomains(definitions, OPEN_TEST_LEVELS);
		const ports: TTaskStatesPorts = { ...directStaleRecordsPorts(store, mapDefinitionsToDomains(definitions, resolveOrigin)), files: undefined };
		await runEngineWrite(async () => {
			await store.merge(activity("1.1", Access.unrestricted, { actualityLevel: "step", stepText: "attest the door", called: "Doors.attest" }));
			await store.merge(activity("1.2", Access.confidential, { actualityLevel: "step", stepText: "attest the key", called: "Doors.attest" }));
			await store.merge(activity("1", Access.unrestricted, { actualityLevel: "feature", stepText: "The doors" }));
		});
		const read = await runInCall(readerAt(Access.unrestricted), () => readStatingCalls(ports, ["1", "1.1", "1.2"]));
		expect(read).toEqual(new Map([["1.1", { method: stepMethodName("Doors", "attest"), line: "attest the door" }]]));
	});
});

describe("readCriteria", () => {
	/** The row `id`, named `id`, with `edges`. */
	const row = (id: string, edges: Record<string, unknown> = {}) => ({ [NODE_KEY.type]: ROW, id, name: id, accessLevel: Access.unrestricted, ...edges });
	/** The feature `path` of the config `config`, by its source, as a supervised run names its test case. */
	const featureOf = (config: string, path: string): TNamedTest => ({
		id: featureTestId({ config, path, name: path }),
		name: path,
		kind: TEST_CASE_KIND.feature,
		sourcePath: `p/suite${path}`,
	});
	/** The assertion of the feature `test` of the config `config`, whose subject states the config's source and the suite it is part of. */
	const ofConfig = async (
		store: ReturnType<typeof storeWithPorts>["store"],
		config: string,
		test: TNamedTest,
		outcome: (typeof EARL_OUTCOME)[keyof typeof EARL_OUTCOME],
		at: string,
	) => {
		await runAsInstance(() => writeEarlAssertions(store, { ...asserted(at, outcome, test), subject: { id: config, kind: TEST_SUBJECT_KIND.config, sourcePath: config } }, at));
		await runEngineWrite(() =>
			store.merge({
				[NODE_KEY.type]: EARL_LABEL.testSubject,
				id: config,
				accessLevel: Access.confidential,
				[TEST_SUBJECT_EDGE.isPartOf]: referenceTo(EARL_LABEL.testSubject, SUITE),
			}),
		);
	};
	const SUITE = "p/e2e.json";
	const CONFIG = "p/suite/config.json";
	/** Each requirement `readCriteria` reads of the rows, with the targets it conforms to, the rows it is part of, and each test its
	 *  targets name with its latest outcome. */
	const read = async (ports: TTaskStatesPorts) => {
		const criteria = await readCriteria(ports, [ROW]);
		if ("refused" in criteria) throw new Error(`the criteria read was refused: ${JSON.stringify(criteria)}`);
		const outcomeOf = new Map(criteria.tests.map(({ id, latest }) => [id, latest?.outcome]));
		const ids = (edges: readonly { subject: { id: string }; object: { id: string } }[], of: string, end: "subject" | "object") =>
			edges
				.filter((edge) => edge[end === "object" ? "subject" : "object"].id === of)
				.map((edge) => edge[end].id)
				.sort();
		return criteria.requirements
			.map(({ id }) => {
				const targets = ids(criteria.conformsTo, id, "object");
				const tests = targets.flatMap((target) => [...ids(criteria.definedBy, target, "subject"), ...(outcomeOf.has(target) ? [target] : [])]);
				return { id, conformsTo: targets, partOf: ids(criteria.partOf, id, "object"), tests: [...new Set(tests)].sort().map((test) => [test, outcomeOf.get(test)]) };
			})
			.sort((a, b) => a.id.localeCompare(b.id));
	};

	it("lists a requirement whose file no test names without a test, and reads only the types it is given", async () => {
		const { store, ports } = storeWithPorts();
		await store.merge(row("untested", { [LinkRelations.CONFORMS_TO.rel]: referenceTo(DOCUMENT, "features/untested.feature") }));
		await store.merge(taskNode("a task", ACTION_STATUS.potential));
		expect(await read(ports)).toEqual([{ id: "untested", conformsTo: ["features/untested.feature"], partOf: [], tests: [] }]);
	});

	it("reads the requirements a requirement is part of, and each test case its targets name with its latest outcome", async () => {
		const { store, ports } = storeWithPorts();
		await store.merge(row("heading"));
		await store.merge(row("signed", { [LinkRelations.PART_OF.rel]: referenceTo(ROW, "heading"), [LinkRelations.CONFORMS_TO.rel]: referenceTo(EARL_LABEL.testCase, WAYPOINT) }));
		await store.merge(row("released", { [LinkRelations.PART_OF.rel]: referenceTo(ROW, "heading"), [LinkRelations.CONFORMS_TO.rel]: releaseDocument }));
		await runAsInstance(() => writeEarlAssertions(store, asserted("step 1", EARL_OUTCOME.passed), AT));
		await runAsInstance(() => writeEarlAssertions(store, asserted("step 2", EARL_OUTCOME.failed, FEATURE_AT_PATH), AT));
		expect(await read(ports)).toEqual([
			{ id: "heading", conformsTo: [], partOf: [], tests: [] },
			{ id: "released", conformsTo: [RELEASE_FROM_WORKING], partOf: ["heading"], tests: [[FEATURE_AT_PATH.id, EARL_OUTCOME.failed]] },
			{ id: "signed", conformsTo: [WAYPOINT], partOf: ["heading"], tests: [[WAYPOINT, EARL_OUTCOME.passed]] },
		]);
	});

	it("reads the tests of a config's file from each feature asserted of that config, and of a suite's file from each config of it, each by its latest assertion", async () => {
		const { store, ports } = storeWithPorts();
		await store.merge(row("config", { [LinkRelations.CONFORMS_TO.rel]: referenceTo(DOCUMENT, "config.json") }));
		await store.merge(row("suite", { [LinkRelations.CONFORMS_TO.rel]: referenceTo(DOCUMENT, `${TOP}/e2e.json`) }));
		await runEngineWrite(() =>
			store.merge({ [NODE_KEY.type]: EARL_LABEL.testSubject, id: SUITE, kind: TEST_SUBJECT_KIND.suite, sourcePath: SUITE, generatedAtTime: AT, accessLevel: Access.confidential }),
		);
		const [one, two] = [featureOf(CONFIG, "/features/one.feature"), featureOf(CONFIG, "/features/two.feature")];
		await ofConfig(store, CONFIG, one, EARL_OUTCOME.passed, "2026-12-06T00:01:00.000Z");
		await ofConfig(store, CONFIG, two, EARL_OUTCOME.failed, "2026-12-06T00:02:00.000Z");
		await ofConfig(store, CONFIG, two, EARL_OUTCOME.passed, "2026-12-06T00:03:00.000Z");
		const tests = [
			[one.id, EARL_OUTCOME.passed],
			[two.id, EARL_OUTCOME.passed],
		];
		expect(await read(ports)).toEqual([
			{ id: "config", conformsTo: ["config.json"], partOf: [], tests },
			{ id: "suite", conformsTo: [`${TOP}/e2e.json`], partOf: [], tests },
		]);
	});

	it("reads, of two tests at one path of two packages, the one of the file's own", async () => {
		const { store, ports } = storeWithPorts();
		await store.merge(row("released", { [LinkRelations.CONFORMS_TO.rel]: releaseDocument }));
		const own = featureOf(CONFIG, "/features/release.feature");
		const other = { ...featureOf("q/suite/config.json", "/features/release.feature"), sourcePath: "q/suite/features/release.feature" };
		await ofConfig(store, CONFIG, own, EARL_OUTCOME.passed, "2026-12-06T00:01:00.000Z");
		await ofConfig(store, "q/suite/config.json", other, EARL_OUTCOME.failed, "2026-12-06T00:02:00.000Z");
		expect(await read(ports)).toEqual([{ id: "released", conformsTo: [RELEASE_FROM_WORKING], partOf: [], tests: [[own.id, EARL_OUTCOME.passed]] }]);
	});

	it("reads when the evidence of a requirement stopped being valid, from its test's latest assertion and how long the requirement states it is valid", async () => {
		const { store, ports } = storeWithPorts();
		const conforms = { [LinkRelations.CONFORMS_TO.rel]: referenceTo(EARL_LABEL.testCase, WAYPOINT) };
		for (const [id, stated] of Object.entries({ "of an hour": { validFor: "PT1H" }, "of a day": { validFor: "P1D" }, always: {} }))
			await store.merge(row(id, { ...conforms, ...stated }));
		await store.merge(row("never shown", { validFor: "PT1H", [LinkRelations.CONFORMS_TO.rel]: referenceTo(EARL_LABEL.testCase, FEATURE_TEST) }));
		await runAsInstance(() => writeEarlAssertions(store, asserted("step 1", EARL_OUTCOME.passed), AT));
		const outdatedAt = async (now: string) => {
			const criteria = await readCriteria({ ...ports, now: () => Date.parse(now) }, [ROW]);
			if ("refused" in criteria) throw new Error(`the criteria read was refused: ${JSON.stringify(criteria)}`);
			return Object.fromEntries(criteria.requirements.flatMap(({ id, outdated }) => (outdated === undefined ? [] : [[id, outdated]])));
		};
		expect(await outdatedAt("2026-12-06T00:59:00.000Z")).toEqual({});
		expect(await outdatedAt("2026-12-06T02:00:00.000Z")).toEqual({ "of an hour": "2026-12-06T01:00:00.000Z" });
	});

	it("states the actionStatus of each requirement whose type states one", async () => {
		const { store, ports } = storeWithPorts();
		const statuses = Object.values(ACTION_STATUS);
		for (const status of statuses) await store.merge(taskNode(status, status));
		await store.merge(row("without"));
		const [tasks, rows] = [await readCriteria(ports, [TASK]), await readCriteria(ports, [ROW])];
		if ("refused" in tasks || "refused" in rows) throw new Error("the criteria read was refused");
		expect(Object.fromEntries(tasks.requirements.map(({ id, actionStatus }) => [id, actionStatus]))).toEqual(Object.fromEntries(statuses.map((status) => [status, status])));
		expect(rows.requirements.map((each) => "actionStatus" in each)).toEqual([false]);
	});

	it("refuses a requirement type past its bound, with a remedy that opens the type's collection", async () => {
		const { store, ports } = storeWithPorts();
		// Each page the reader returns is full, as the pages of a type that holds more records than the bound are.
		const readRecords: typeof store.readRecords = async (query) => ({
			...(await store.readRecords(query)),
			vertices: Array.from({ length: query.bound.limit }, (_, at) => row(`${query.after}${at}`)),
		});
		expect(await readCriteria({ ...ports, store: { readRecords } }, [ROW])).toEqual(exceeded(ROW, DECLARED_READ_BOUND + 1));
	});
});
