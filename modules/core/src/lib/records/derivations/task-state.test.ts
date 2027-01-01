import { describe, expect, it } from "vitest";
import { Access } from "../../domains/access-levels.js";
import { LinkRelations } from "../../domains/link-relations.js";
import { EARL_LABEL } from "../../domains/earl.js";
import { StepEndEvent, VERDICT, type TActionResult, type TVerdict } from "../../domains/protocol.js";
import { REFUSAL_CAUSE } from "../../domains/refusal.js";
import { individualRemedy } from "../../domains/references.js";
import { itemAt } from "../../domains/item-at.js";
import { WAYPOINT_NAMESPACE } from "../../domains/vocabularies.js";
import { InvalidationSchema } from "../domains/invalidation.js";
import {
	InReadSchema,
	PARTIAL_READ_SAID,
	TASK_STATE,
	incompleteSaid,
	TaskReadSchema,
	TaskRecordSchema,
	TaskStatesSchema,
	TestVerdictSchema,
	type TTaskEdge,
	type TTaskRead,
	type TTaskRecord,
	type TTaskStatesResult,
} from "../domains/task-state.js";
import { holdsTaskStates, taskStates, toldStates, toldVerdict, verdictOfEach } from "./task-state.js";
import { ACTION_STATUS, type TActionStatus } from "../../domains/action-status.js";

const ACTION = "Action";
const AT = "2026-12-06T00:00:00.000Z";
const task = (id: string, actionStatus: TActionStatus): TTaskRecord => ({ persistedAs: ACTION, id, actionStatus });
const edge = (from: string, rel: string, to: string, toType = ACTION): TTaskEdge => ({ subject: { persistedAs: ACTION, id: from }, rel, object: { persistedAs: toType, id: to } });
const waypoint = `${WAYPOINT_NAMESPACE}${encodeURIComponent("the release is signed")}`;
const read = (tasks: TTaskRecord[], edges: TTaskEdge[] = [], verdicts: TTaskRead["verdicts"] = [], unresolved: TTaskRead["unresolved"] = []): TTaskRead => ({
	tasks,
	edges,
	verdicts,
	unresolved,
});
const queued = { actionStatus: ACTION_STATUS.completed, attempts: 1, scheduledTime: AT, atTime: AT, generatedAtTime: AT, accessLevel: Access.confidential };
const invalidationOf = (id: string, depth: number) => InvalidationSchema.parse({ ...queued, id: `i-${id}`, invalidatedType: ACTION, invalidatedId: id, depth });

/** The states of each task of a result that isn't refused, by its id. */
function statesOf(result: TTaskStatesResult): Record<string, readonly string[]> {
	if ("refused" in result) throw new Error(`the read is refused: ${result.refused.cause}`);
	return Object.fromEntries(result.tasks.map(({ id, states }) => [id, states]));
}

describe("taskStates", () => {
	it("waits for the prerequisites of the task it is part of, and reads a task completed only where each of its parts is completed", () => {
		const tasks = [
			task("lane", ACTION_STATUS.potential),
			task("row", ACTION_STATUS.potential),
			task("first", ACTION_STATUS.active),
			task("done", ACTION_STATUS.completed),
			task("part", ACTION_STATUS.active),
		];
		const edges = [
			edge("row", LinkRelations.PART_OF.rel, "lane"),
			edge("lane", LinkRelations.REQUIRES.rel, "first"),
			edge("part", LinkRelations.PART_OF.rel, "done"),
			edge("first", LinkRelations.REQUIRES.rel, "done"),
		];
		const result = taskStates(read(tasks, edges));
		if ("refused" in result) throw new Error("the read is refused");
		const of = (id: string) => result.tasks.find((states) => states.id === id);
		expect(of("row")?.states, "its lane's prerequisite is active").toEqual([TASK_STATE.open, TASK_STATE.blocked]);
		expect(of("row")?.waitsFor).toEqual([{ persistedAs: ACTION, id: "first" }]);
		expect(of("first")?.states, "a completed prerequisite with an active part").toEqual([TASK_STATE.open, TASK_STATE.blocked]);
		expect(of("first")?.waitsFor).toEqual([{ persistedAs: ACTION, id: "done" }]);
	});

	it("states each prerequisite the read holds, completed or not, its own and those of the task it is part of, which a schedule places it after", () => {
		const tasks = [task("lane", ACTION_STATUS.potential), task("row", ACTION_STATUS.potential), task("first", ACTION_STATUS.completed), task("second", ACTION_STATUS.active)];
		const edges = [
			edge("row", LinkRelations.PART_OF.rel, "lane"),
			edge("lane", LinkRelations.REQUIRES.rel, "first"),
			edge("row", LinkRelations.DEPENDS_ON.rel, "second"),
			edge("row", LinkRelations.REQUIRES.rel, "second"),
			edge("row", LinkRelations.REQUIRES.rel, "absent"),
		];
		const result = taskStates(read(tasks, edges));
		if ("refused" in result) throw new Error("the read is refused");
		const of = (id: string) => result.tasks.find((states) => states.id === id);
		expect(of("row")?.prerequisites, "each once, the read's absent record left to its unresolved prerequisites").toEqual([
			{ persistedAs: ACTION, id: "second" },
			{ persistedAs: ACTION, id: "first" },
		]);
		expect(of("row")?.waitsFor).toEqual([{ persistedAs: ACTION, id: "second" }]);
		expect(of("first")?.prerequisites).toEqual([]);
	});

	it("reads a potential task whose prerequisites and parts are completed as ready, and an active one as unblocked only", () => {
		const tasks = [
			task("next", ACTION_STATUS.potential),
			task("doing", ACTION_STATUS.active),
			task("done", ACTION_STATUS.completed),
			task("lane", ACTION_STATUS.potential),
			task("open-part", ACTION_STATUS.potential),
		];
		const edges = [edge("next", LinkRelations.REQUIRES.rel, "done"), edge("doing", LinkRelations.REQUIRES.rel, "done"), edge("open-part", LinkRelations.PART_OF.rel, "lane")];
		expect(statesOf(taskStates(read(tasks, edges)))).toMatchObject({
			next: [TASK_STATE.open, TASK_STATE.unblocked, TASK_STATE.ready],
			doing: [TASK_STATE.open, TASK_STATE.unblocked],
			lane: [TASK_STATE.open, TASK_STATE.unblocked],
		});
	});

	it("reads a prerequisite through dcterms:requires and through dependsOn, each a subproperty of intervalAfter", () => {
		const tasks = [task("a", ACTION_STATUS.potential), task("b", ACTION_STATUS.active), task("c", ACTION_STATUS.completed), task("d", ACTION_STATUS.potential)];
		const states = statesOf(taskStates(read(tasks, [edge("a", LinkRelations.REQUIRES.rel, "b"), edge("d", LinkRelations.DEPENDS_ON.rel, "c")])));
		expect(states).toEqual({
			a: [TASK_STATE.open, TASK_STATE.blocked],
			b: [TASK_STATE.open, TASK_STATE.unblocked],
			c: [],
			d: [TASK_STATE.open, TASK_STATE.unblocked, TASK_STATE.ready],
		});
	});

	it("reads a task whose prerequisite the read doesn't return as neither blocked nor unblocked", () => {
		expect(statesOf(taskStates(read([task("a", ACTION_STATUS.potential)], [edge("a", LinkRelations.REQUIRES.rel, "absent")])))).toEqual({ a: [TASK_STATE.open] });
	});

	it("reads a task whose prerequisite the read lists as unresolved as blocked, never unblocked, and lists it with the task", () => {
		const absent = { persistedAs: ACTION, id: "absent" };
		const tasks = [task("a", ACTION_STATUS.potential), task("b", ACTION_STATUS.completed), task("c", ACTION_STATUS.potential)];
		const edges = [edge("a", LinkRelations.REQUIRES.rel, "absent"), edge("c", LinkRelations.REQUIRES.rel, "b")];
		const result = taskStates(read(tasks, edges, [], [{ task: { persistedAs: ACTION, id: "a" }, prerequisite: absent }]));
		if ("refused" in result) throw new Error("the read is refused");
		expect(result.tasks.map(({ id, states, unresolved }) => ({ id, states, unresolved }))).toEqual([
			{ id: "a", states: [TASK_STATE.open, TASK_STATE.blocked], unresolved: [{ cause: REFUSAL_CAUSE.unheld, ref: absent }] },
			{ id: "b", states: [], unresolved: [] },
			{ id: "c", states: [TASK_STATE.open, TASK_STATE.unblocked, TASK_STATE.ready], unresolved: [] },
		]);
	});

	it("reads a completed task whose prerequisite is unresolved as holding no blocked state", () => {
		const unresolved = [{ task: { persistedAs: ACTION, id: "a" }, prerequisite: { persistedAs: ACTION, id: "absent" } }];
		expect(statesOf(taskStates(read([task("a", ACTION_STATUS.completed)], [edge("a", LinkRelations.REQUIRES.rel, "absent")], [], unresolved)))).toEqual({ a: [] });
	});

	it("reads a task that another record replaces as superseded", () => {
		const tasks = [task("old", ACTION_STATUS.potential), task("new", ACTION_STATUS.active)];
		const states = statesOf(taskStates(read(tasks, [edge("new", LinkRelations.REPLACES.rel, "old")])));
		expect(states).toEqual({ old: [TASK_STATE.open, TASK_STATE.unblocked, TASK_STATE.superseded], new: [TASK_STATE.open, TASK_STATE.unblocked] });
	});

	it("reads a task that an activity names as its plan through prov:hadPlan as claimed, and so not ready", () => {
		const tasks = [task("claimed", ACTION_STATUS.potential), task("free", ACTION_STATUS.potential)];
		const claim: TTaskEdge = { subject: { persistedAs: "Claim", id: "claim" }, rel: LinkRelations.HAD_PLAN.rel, object: { persistedAs: ACTION, id: "claimed" } };
		expect(statesOf(taskStates(read(tasks, [claim])))).toEqual({
			claimed: [TASK_STATE.open, TASK_STATE.unblocked],
			free: [TASK_STATE.open, TASK_STATE.unblocked, TASK_STATE.ready],
		});
	});

	it("refuses prerequisites that form a cycle in the same words whatever order the read states its tasks and edges in, with a remedy that opens the first record", () => {
		const tasks = [task("free", ACTION_STATUS.potential), task("a", ACTION_STATUS.potential), task("b", ACTION_STATUS.potential), task("c", ACTION_STATUS.potential)];
		const edges = [edge("c", LinkRelations.REQUIRES.rel, "a"), edge("a", LinkRelations.DEPENDS_ON.rel, "b"), edge("b", LinkRelations.REQUIRES.rel, "c")];
		const records = ["a", "b", "c"].map((id) => ({ persistedAs: ACTION, id }));
		const refused = { cause: REFUSAL_CAUSE.cycle, rel: LinkRelations.INTERVAL_AFTER.rel, records };
		const later = [task("e", ACTION_STATUS.potential), task("d", ACTION_STATUS.potential)];
		const laterEdges = [edge("e", LinkRelations.REQUIRES.rel, "d"), edge("d", LinkRelations.REQUIRES.rel, "e")];
		for (const stated of [read(tasks, edges), read(tasks.toReversed(), edges.toReversed()), read([...later, ...tasks], [...laterEdges, ...edges])])
			expect(taskStates(stated)).toEqual({ refused, remedy: individualRemedy(itemAt(records, 0)) });
	});

	it("refuses a task that requires itself", () => {
		const result = taskStates(read([task("a", ACTION_STATUS.potential)], [edge("a", LinkRelations.REQUIRES.rel, "a")]));
		const a = { persistedAs: ACTION, id: "a" };
		expect(result).toEqual({ refused: { cause: REFUSAL_CAUSE.cycle, rel: LinkRelations.INTERVAL_AFTER.rel, records: [a] }, remedy: individualRemedy(a) });
	});

	it("reads a task whose invalidation the caller passes as stale", () => {
		const stale = { ...task("a", ACTION_STATUS.completed), invalidation: invalidationOf("a", 1) };
		expect(statesOf(taskStates(read([stale])))).toEqual({ a: [TASK_STATE.stale] });
	});

	it("refuses an invalidation that names another task or that the task's own write started", () => {
		expect(TaskRecordSchema.safeParse({ ...task("a", ACTION_STATUS.potential), invalidation: invalidationOf("b", 1) }).success).toBe(false);
		expect(TaskRecordSchema.safeParse({ ...task("a", ACTION_STATUS.potential), invalidation: invalidationOf("a", 0) }).success).toBe(false);
		expect(TaskRecordSchema.safeParse({ ...task("a", ACTION_STATUS.potential), invalidation: invalidationOf("a", 1) }).success).toBe(true);
	});

	it("refuses a read that states a task twice or a test's verdict twice", () => {
		const verdict = { persistedAs: EARL_LABEL.testCase, id: waypoint, verdict: VERDICT.proved, stale: false };
		expect(TaskReadSchema.safeParse(read([task("a", ACTION_STATUS.potential), task("a", ACTION_STATUS.completed)])).success).toBe(false);
		expect(TaskReadSchema.safeParse(read([task("a", ACTION_STATUS.potential)], [], [verdict, { ...verdict, verdict: VERDICT.refuted }])).success).toBe(false);
		expect(TaskReadSchema.safeParse(read([task("a", ACTION_STATUS.potential)], [], [verdict])).success).toBe(true);
	});

	it("reads a task whose conformsTo test holds a proved verdict as verified", () => {
		const verdicts = [{ persistedAs: EARL_LABEL.testCase, id: waypoint, verdict: VERDICT.proved, stale: false }];
		const result = taskStates(read([task("a", ACTION_STATUS.completed)], [edge("a", LinkRelations.CONFORMS_TO.rel, waypoint, EARL_LABEL.testCase)], verdicts));
		expect(statesOf(result)).toEqual({ a: [TASK_STATE.verified] });
	});

	it("reads a task as stale where the latest assertion of a test it conforms to is flagged, since a record that assertion used was written", () => {
		const verdicts = [{ persistedAs: EARL_LABEL.testCase, id: waypoint, verdict: VERDICT.proved, stale: true }];
		const result = taskStates(read([task("a", ACTION_STATUS.completed)], [edge("a", LinkRelations.CONFORMS_TO.rel, waypoint, EARL_LABEL.testCase)], verdicts));
		expect(statesOf(result)).toEqual({ a: [TASK_STATE.stale, TASK_STATE.verified] });
	});

	it("reads a task as refuted where its conformsTo waypoint is told false, and as neither where the read doesn't return its verdict", () => {
		const conforms = [edge("a", LinkRelations.CONFORMS_TO.rel, waypoint, EARL_LABEL.testCase)];
		const tasks = [task("a", ACTION_STATUS.completed)];
		expect(statesOf(taskStates(read(tasks, conforms, [{ persistedAs: EARL_LABEL.testCase, id: waypoint, verdict: VERDICT.refuted, stale: false }])))).toEqual({
			a: [TASK_STATE.refuted],
		});
		expect(statesOf(taskStates(read(tasks, conforms)))).toEqual({ a: [] });
	});
});

describe("incompleteSaid", () => {
	it("states each prerequisite, with its actionStatus where the store holds it as a task", () => {
		const said = incompleteSaid([
			{ prerequisite: { persistedAs: "Task", id: "oven" }, actionStatus: ACTION_STATUS.active },
			{ prerequisite: { persistedAs: "Task", id: "flour" } },
		]);
		expect(said).toBe(`it requires Task:oven, whose actionStatus is ${ACTION_STATUS.active}, and Task:flour, which the store doesn't hold as a task`);
	});
});

describe("verdictOfEach", () => {
	const of = (...verdicts: (keyof typeof VERDICT | undefined)[]) =>
		verdictOfEach(verdicts.map((verdict) => (verdict === undefined ? undefined : { verdict, stale: false }))).verdict;

	it("is proved where each part is proved, and unknown where there is no part or a part is told neither", () => {
		expect(of(VERDICT.proved, VERDICT.proved)).toBe(VERDICT.proved);
		expect(of()).toBe(VERDICT.unknown);
		expect(of(VERDICT.proved, VERDICT.unknown)).toBe(VERDICT.unknown);
		expect(of(VERDICT.proved, undefined)).toBe(VERDICT.unknown);
	});

	it("is refuted where any part is told false, whatever the order of its parts, and a contradiction where each is told true and one false", () => {
		expect(of(VERDICT.unknown, VERDICT.refuted)).toBe(VERDICT.refuted);
		expect(of(VERDICT.refuted, VERDICT.unknown)).toBe(VERDICT.refuted);
		expect(of(VERDICT.proved, VERDICT.contradiction)).toBe(VERDICT.contradiction);
		expect(of(VERDICT.contradiction, VERDICT.unknown)).toBe(VERDICT.refuted);
	});

	it("is stale where an invalidation flags a part", () => {
		expect(
			verdictOfEach([
				{ verdict: VERDICT.proved, stale: true },
				{ verdict: VERDICT.proved, stale: false },
			]),
		).toEqual({ verdict: VERDICT.proved, stale: true });
	});
});

describe("the types whose records hold task states", () => {
	it("are those that state an actionStatus and the test case, by its verdict", () => {
		expect(holdsTaskStates("Action", { name: LinkRelations.NAME.rel, state: { rel: LinkRelations.ACTION_STATUS.rel } })).toBe(true);
		expect(holdsTaskStates("Note", { name: LinkRelations.NAME.rel })).toBe(false);
		expect(holdsTaskStates(EARL_LABEL.testCase, {})).toBe(true);
	});
});

describe("what a caller that doesn't read every record is told", () => {
	const told = (verdict: TVerdict) => toldVerdict({ verdict, stale: false }, true);

	it("is each state that no unread record could refute, with the others apart, and every state where the caller reads each record", () => {
		const states = [TASK_STATE.open, TASK_STATE.unblocked, TASK_STATE.ready, TASK_STATE.stale, TASK_STATE.verified];
		expect(toldStates(states, true)).toEqual({ states: [TASK_STATE.open, TASK_STATE.stale], inRead: { holds: [TASK_STATE.unblocked, TASK_STATE.ready, TASK_STATE.verified] } });
		expect(toldStates(states, false)).toEqual({ states });
	});

	it("is unknown in place of a proved verdict, and a refuted one as it is", () => {
		expect(told(VERDICT.proved)).toEqual({ verdict: VERDICT.unknown, stale: false, inRead: { holds: [TASK_STATE.verified] } });
		for (const verdict of [VERDICT.refuted, VERDICT.contradiction, VERDICT.unknown]) expect(told(verdict)).toEqual({ verdict, stale: false });
		expect(toldVerdict({ verdict: VERDICT.proved, stale: true }, false)).toEqual({ verdict: VERDICT.proved, stale: true });
	});

	it("is refused where a verdict, a task's states or a test's verdict is read, so no gate takes it for one", () => {
		const { inRead } = told(VERDICT.proved);
		expect(InReadSchema.parse(inRead)).toEqual(inRead);
		// @ts-expect-error what the records a caller reads state isn't a verdict
		const result: TActionResult = { ok: false, errorMessage: PARTIAL_READ_SAID, verdict: inRead };
		for (const [schema, value] of [
			[StepEndEvent.shape.verdict, result.verdict],
			[TestVerdictSchema.shape.verdict, inRead],
			[TaskStatesSchema.shape.states, inRead],
			[TaskStatesSchema.shape.states, [inRead]],
		] as const)
			expect(schema.safeParse(value).success).toBe(false);
	});
});
