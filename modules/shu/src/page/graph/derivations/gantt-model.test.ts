import { DAY_MS, DAY_MS as DAY } from "@haibun/core/lib/actuality/domains/record-time.js";
import { describe, it, expect } from "vitest";
import { quadsToGanttModel, isGanttable, cascadeReschedule, canonicalRel, rescheduleWrites, clusterOmittingTasks, UNDATED_TASK_MS } from "./gantt-model.js";
import type { TGanttTask } from "./gantt-model.js";
import { SCHEMA_DAYS_OF_WEEK } from "@haibun/core/lib/domains/vocabularies.js";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { buildGraphModelFromQuads } from "../../../derivations/graph-model.js";
import { groupKeyOf } from "./grouping.js";
import { timelineOf } from "./interval-model.js";
import type { TCluster, TQuad } from "@haibun/core/lib/quad-types.js";
import { TASK_STATE, type TTaskState } from "@haibun/core/lib/records/domains/task-state.js";
import type { TStatesOf } from "./gantt-model.js";
import { ACTION_STATUS } from "@haibun/core/lib/domains/action-status.js";

const day = (d: string): number => Date.parse(d);
/** A read of task states that names no subject. */
const NO_STATES: TStatesOf = new Map();
/** The values a read of task states states of each task: its states and its prerequisites, by id. */
const stated = (tasks: Record<string, [states: TTaskState[], prerequisites?: string[]]>): TStatesOf =>
	new Map(
		Object.entries(tasks).map(([id, [states, prerequisites = []]]) => [
			id,
			{ persistedAs: "Task", id, states, prerequisites: prerequisites.map((of) => ({ persistedAs: "Task", id: of })), waitsFor: [], unresolved: [], tests: [] },
		]),
	);
const q = (subject: string, predicate: string, object: unknown, namedGraph = "Task"): TQuad => ({ subject, predicate, object, namedGraph, timestamp: 1 }) as TQuad;
/** The planned start a task states. */
const scheduled = (id: string, at: string): TQuad => q(id, LinkRelations.SCHEDULED_TIME.rel, at);
/** The status each of `ids` states, as a task does. */
const potential = (...ids: string[]): TQuad[] => ids.map((id) => q(id, LinkRelations.ACTION_STATUS.rel, ACTION_STATUS.potential));

describe("quadsToGanttModel / isGanttable (fields recognised via the gantt upper concepts)", () => {
	const quads = [
		q("t1", LinkRelations.STARTED_AT_TIME.rel, "2026-01-01"),
		q("t1", LinkRelations.ENDED_AT_TIME.rel, "2026-01-05"),
		q("t1", "name", "Design"),
		q("t2", LinkRelations.STARTED_AT_TIME.rel, "2026-01-05"),
		q("t2", LinkRelations.DURATION.rel, "P4D"), // without an explicit end → derived from duration
		q("t2", LinkRelations.ESTIMATED_DURATION.rel, "P2D"),
		q("t2", LinkRelations.DEPENDS_ON.rel, "t1"),
		q("x", "name", "Not a task"),
	];

	it("extracts start/end, derives end from duration, and carries the estimated duration and the prerequisites the read states", () => {
		expect(quadsToGanttModel(quads, canonicalRel, NO_STATES).tasks.find((t) => t.id === "t2")?.prerequisites, "a relation the read doesn't state").toEqual([]);
		const m = quadsToGanttModel(quads, canonicalRel, stated({ t2: [[TASK_STATE.open], ["t1"]] }));
		expect(m.tasks.find((t) => t.id === "t1")).toMatchObject({ start: day("2026-01-01"), end: day("2026-01-05"), label: "t1" });
		const t2 = m.tasks.find((t) => t.id === "t2");
		expect(t2?.end).toBe(day("2026-01-05") + 4 * DAY_MS);
		expect(t2?.effortMs, "the work core reads from its estimated duration").toBe(2 * DAY_MS);
		expect(t2?.prerequisites).toEqual(["t1"]);
		expect(m.tasks.find((t) => t.id === "x")).toBeUndefined(); // without schema:startTime → not a task
	});

	it("sorts tasks by start then id", () => {
		const m = quadsToGanttModel(quads, canonicalRel, NO_STATES);
		expect(m.tasks.map((t) => t.id)).toEqual(["t1", "t2"]);
	});

	it("a start-kind instant without an end is a zero-length milestone task, placed at its moment", () => {
		const m = quadsToGanttModel([q("note", LinkRelations.STARTED_AT_TIME.rel, "2026-08-03")], canonicalRel, NO_STATES);
		expect(m.tasks).toHaveLength(1);
		expect(m.tasks[0]).toMatchObject({ id: "note", start: day("2026-08-03"), end: day("2026-08-03") });
	});

	it("an event states the schedule it repeats by, read from the schedule's own record, and none where that record isn't a schedule", () => {
		const event = [q("standup", LinkRelations.START_DATE.rel, "2026-12-16T09:00:00Z"), q("standup", LinkRelations.EVENT_SCHEDULE.rel, "standup/schedule")];
		const frequency = q("standup/schedule", LinkRelations.REPEAT_FREQUENCY.rel, "P1W");
		const weekdays = q("standup/schedule", LinkRelations.BY_DAY.rel, [SCHEMA_DAYS_OF_WEEK[2]]);
		const repeatsOf = (schedule: TQuad[]) => quadsToGanttModel(event, canonicalRel, NO_STATES, [...event, ...schedule]).tasks.map(({ repeats }) => repeats);
		expect(repeatsOf([frequency, weekdays])).toEqual([{ startDate: "2026-12-16T09:00:00Z", schedule: { repeatFrequency: "P1W", byDay: [SCHEMA_DAYS_OF_WEEK[2]] } }]);
		expect(repeatsOf([weekdays])).toEqual([undefined]);
	});

	it("a record's generation time is NOT subject time: generatedAtTime alone doesn't yield a task", () => {
		expect(quadsToGanttModel([q("rec", LinkRelations.GENERATED_AT_TIME.rel, "2026-08-03")], canonicalRel, NO_STATES).tasks).toHaveLength(0);
	});

	it("several start-kind/end-kind times aggregate to the true interval (min start, max end), regardless of quad order", () => {
		const m = quadsToGanttModel(
			[q("s", LinkRelations.ENDED_AT_TIME.rel, "2026-01-05"), q("s", LinkRelations.START_TIME.rel, "2026-01-03"), q("s", LinkRelations.STARTED_AT_TIME.rel, "2026-01-01")],
			canonicalRel,
			NO_STATES,
		);
		expect(m.tasks[0]).toMatchObject({ start: day("2026-01-01"), end: day("2026-01-05") });
	});

	it("carries the task states the read states of each subject, and none of a subject it doesn't name", () => {
		const m = quadsToGanttModel(quads, canonicalRel, stated({ t2: [[TASK_STATE.open, TASK_STATE.blocked]] }));
		expect(m.tasks.map(({ id, states }) => ({ id, states }))).toEqual([
			{ id: "t1", states: [] },
			{ id: "t2", states: [TASK_STATE.open, TASK_STATE.blocked] },
		]);
	});

	it("sizes a task that states no start by its effort, so an effort-only row's bar is its effort's length", () => {
		const states = stated({ plan: [[TASK_STATE.open]] });
		const plan = [...potential("plan"), q("plan", LinkRelations.GENERATED_AT_TIME.rel, "2026-03-04"), q("plan", LinkRelations.ESTIMATED_DURATION.rel, "P3D")];
		const from = day("2026-03-04");
		expect(quadsToGanttModel(plan, canonicalRel, states).tasks.map(({ id, start, end }) => [id, start, end])).toEqual([["plan", from, from + 3 * DAY_MS]]);
	});

	it("places a task that states no start after its prerequisites for a day, from the first start, else the first time a record was generated", () => {
		const open = [TASK_STATE.open];
		const states = stated({ read: [open], write: [open, ["read"]], ship: [open, ["write", "read"]] });
		const plan = [
			...potential("read", "write", "ship"),
			q("read", LinkRelations.GENERATED_AT_TIME.rel, "2026-03-04"),
			q("write", LinkRelations.GENERATED_AT_TIME.rel, "2026-03-04"),
		];
		const spans = (m: ReturnType<typeof quadsToGanttModel>) => m.tasks.map(({ id, start, end }) => [id, start, end]);
		const from = day("2026-03-04");
		expect(spans(quadsToGanttModel(plan, canonicalRel, states))).toEqual([
			["read", from, from + UNDATED_TASK_MS],
			["write", from + UNDATED_TASK_MS, from + 2 * UNDATED_TASK_MS],
			["ship", from + 2 * UNDATED_TASK_MS, from + 3 * UNDATED_TASK_MS],
		]);
		const dated = [q("read", LinkRelations.STARTED_AT_TIME.rel, "2026-01-01"), q("read", LinkRelations.ENDED_AT_TIME.rel, "2026-01-03"), ...plan];
		expect(spans(quadsToGanttModel(dated, canonicalRel, states)).slice(1, 2), "after a prerequisite's recorded end").toEqual([["write", day("2026-01-03"), day("2026-01-04")]]);
		expect(
			quadsToGanttModel(dated, canonicalRel, states).tasks.map(({ id, dated }) => [id, dated]),
			"only the read is dated by its record",
		).toEqual([
			["read", true],
			["write", false],
			["ship", false],
		]);
		const estimated = [...plan, q("write", LinkRelations.ESTIMATED_DURATION.rel, "PT2H")];
		expect(spans(quadsToGanttModel(estimated, canonicalRel, states)).slice(1), "for its estimated duration, and its dependant after it").toEqual([
			["write", from + UNDATED_TASK_MS, from + UNDATED_TASK_MS + 2 * 3_600_000],
			["ship", from + UNDATED_TASK_MS + 2 * 3_600_000, from + 2 * UNDATED_TASK_MS + 2 * 3_600_000],
		]);
	});

	it("draws a row that states a forecast at its forecast start and end, still undated, whatever its prerequisites end", () => {
		const states = stated({ a: [[]], b: [[]] });
		const start = day("2026-03-05T09:00:00Z");
		const forecast = [
			...potential("a", "b"),
			q("a", LinkRelations.FORECAST_START.rel, "2026-03-05T09:00:00.000Z"),
			q("a", LinkRelations.FORECAST_END.rel, "2026-03-05T12:00:00.000Z"),
			q("a", LinkRelations.ESTIMATED_DURATION.rel, "PT3H"),
			q("b", LinkRelations.FORECAST_START.rel, "2026-03-05T12:00:00.000Z"),
			q("b", LinkRelations.FORECAST_END.rel, "2026-03-05T14:00:00.000Z"),
		];
		const tasks = quadsToGanttModel(forecast, canonicalRel, states).tasks;
		expect(tasks.map(({ id, start: from, end, dated }) => [id, from, end, dated])).toEqual([
			["a", start, start + 3 * 3_600_000, false],
			["b", start + 3 * 3_600_000, start + 5 * 3_600_000, false],
		]);
	});

	it("isGanttable is true iff some subject carries a schema:startTime-kind property or is a task the read states", () => {
		expect(isGanttable(quads, canonicalRel, NO_STATES)).toBe(true);
		expect(isGanttable([q("x", "name", "y")], canonicalRel, NO_STATES)).toBe(false);
		expect(isGanttable(potential("x"), canonicalRel, stated({ x: [[]] }))).toBe(true);
		const verified = stated({ x: [[TASK_STATE.verified]] });
		expect(isGanttable([q("x", "name", "y")], canonicalRel, verified), "a record that states no actionStatus, as a test case, has no work to schedule").toBe(false);
		expect(quadsToGanttModel([q("x", "name", "y")], canonicalRel, verified, []).tasks).toEqual([]);
	});
});

describe("a task's bar over the records it generated", () => {
	/** A finished task that names two commits, which a read holds apart from the records drawn. */
	const task = [q("t", LinkRelations.ACTION_STATUS.rel, "schema:CompletedActionStatus"), q("t", LinkRelations.GENERATED.rel, "late"), q("t", LinkRelations.GENERATED.rel, "early")];
	const commits = [q("early", LinkRelations.GENERATED_AT_TIME.rel, "2026-02-01", "Commit"), q("late", LinkRelations.GENERATED_AT_TIME.rel, "2026-02-03", "Commit")];
	const states = stated({ t: [[]] });
	const spanOf = (quads: TQuad[]) => quadsToGanttModel(quads, canonicalRel, states, [...quads, ...commits]).tasks.map(({ start, end, dated }) => [start, end, dated]);

	it("spans the earliest to the latest generation time of those records", () => {
		expect(spanOf(task)).toEqual([[day("2026-02-01"), day("2026-02-03"), true]]);
	});

	it("spans its own times with theirs", () => {
		expect(spanOf([...task, q("t", LinkRelations.STARTED_AT_TIME.rel, "2026-01-31")])).toEqual([[day("2026-01-31"), day("2026-02-03"), true]]);
	});

	it("is placed as an undated task where the read doesn't hold what it names", () => {
		expect(quadsToGanttModel(task, canonicalRel, states).tasks.map(({ dated }) => dated)).toEqual([false]);
	});
});

describe("cascadeReschedule (dragging a task shifts its transitive dependents)", () => {
	const t = (id: string, start: number, end: number, prerequisites: string[] = []): TGanttTask => ({
		id,
		label: id,
		start,
		end,
		dated: true,
		effortMs: 0,
		prerequisites,
		states: [],
	});
	// a → b → c chain, plus d depending on a directly, plus an unrelated e
	const tasks: TGanttTask[] = [t("a", 0, DAY), t("b", DAY, 2 * DAY, ["a"]), t("c", 2 * DAY, 3 * DAY, ["b"]), t("d", DAY, 2 * DAY, ["a"]), t("e", 0, DAY)];

	it("shifts the dragged task and everything transitively downstream by the same delta", () => {
		const shifted = cascadeReschedule("a", 5 * DAY, tasks);
		expect([...shifted.keys()].sort()).toEqual(["a", "b", "c", "d"]); // e is unrelated → untouched
		expect(shifted.get("a")).toEqual({ start: 5 * DAY, end: 6 * DAY });
		expect(shifted.get("c")).toEqual({ start: 7 * DAY, end: 8 * DAY }); // two hops downstream, same delta
		expect(shifted.has("e")).toBe(false);
	});

	it("shifts only the subtree below the dragged task", () => {
		const shifted = cascadeReschedule("b", -DAY, tasks);
		expect([...shifted.keys()].sort()).toEqual(["b", "c"]); // a (upstream) + d/e unaffected
		expect(shifted.get("b")).toEqual({ start: 0, end: DAY });
	});
});

describe("a task that states when it is planned to start", () => {
	const PLANNED = "2026-02-03T00:00:00.000Z";
	const quads = [...potential("a"), scheduled("a", PLANNED), q("a", LinkRelations.ESTIMATED_DURATION.rel, "PT4H")];
	const states = stated({ a: [[TASK_STATE.open, TASK_STATE.ready]] });

	it("is drawn from that time for its effort, ahead of its forecast, and isn't dated, since its work hasn't started", () => {
		const forecast = [q("a", LinkRelations.FORECAST_START.rel, "2026-01-01T00:00:00.000Z"), q("a", LinkRelations.FORECAST_END.rel, "2026-01-01T04:00:00.000Z")];
		const [task] = quadsToGanttModel([...quads, ...forecast], canonicalRel, states).tasks;
		expect(task).toMatchObject({ start: day(PLANNED), end: day("2026-02-03T04:00:00.000Z"), dated: false });
	});

	it("is drawn from the time its work started once it states one", () => {
		const [task] = quadsToGanttModel([...quads, q("a", LinkRelations.STARTED_AT_TIME.rel, "2026-03-01T00:00:00.000Z")], canonicalRel, states).tasks;
		expect(task).toMatchObject({ start: day("2026-03-01T00:00:00.000Z"), dated: true });
	});
});

describe("rescheduleWrites (the writes a dragged task's cascade states)", () => {
	const t = (id: string, start: number, end: number, prerequisites: string[] = []): TGanttTask => ({
		id,
		label: id,
		start,
		end,
		dated: true,
		effortMs: 0,
		prerequisites,
		states: [],
	});
	const tasks = [t("a", 0, DAY_MS), t("b", DAY_MS, 2 * DAY_MS, ["a"])];
	const fields = (type: string) => (type === "Task" ? { startField: "begins", endField: "ends" } : { startField: "startedAtTime" });

	it("writes each shifted task's span in the fields of its own type, and the dragged task's type for a task the scene doesn't hold", () => {
		const writes = rescheduleWrites("a", "Task", DAY_MS, tasks, (id) => (id === "b" ? "Milestone" : undefined), fields);
		expect(writes).toEqual([
			{ label: "Task", id: "a", data: { begins: new Date(DAY_MS).toISOString(), ends: new Date(2 * DAY_MS).toISOString() } },
			{ label: "Milestone", id: "b", data: { startedAtTime: new Date(2 * DAY_MS).toISOString() } },
		]);
	});

	it("writes the planned start of the dragged task alone where its type states one, so a task that depends on it is left as it is", () => {
		const planned = (type: string) => (type === "Task" ? { plannedField: "scheduledTime" } : { startField: "startedAtTime" });
		expect(rescheduleWrites("a", "Task", DAY_MS, tasks, () => "Task", planned)).toEqual([{ label: "Task", id: "a", data: { scheduledTime: new Date(DAY_MS).toISOString() } }]);
	});

	it("writes nothing where the dragged task isn't among the tasks", () => {
		expect(rescheduleWrites("missing", "Task", DAY_MS, tasks, () => undefined, fields)).toEqual([]);
	});
});

describe("clusterOmittingTasks (the type a gantt reads further)", () => {
	const task: TGanttTask = { id: "a", label: "a", start: 0, end: DAY_MS, dated: true, effortMs: 0, prerequisites: [], states: [] };
	const cluster = (type: string, omittedCount: number, sampledSubjects: string[]): TCluster => ({
		type,
		totalCount: sampledSubjects.length + omittedCount,
		sampledCount: sampledSubjects.length,
		omittedCount,
		sampledSubjects,
		displayLabels: {},
	});

	it("names a type whose sample leaves out records beside a task, and none where the omitting type holds no task or the task's type is whole", () => {
		expect(clusterOmittingTasks([cluster("Note", 5, ["n"]), cluster("Action", 294, ["a"])], [task])?.type).toBe("Action");
		expect(clusterOmittingTasks([cluster("Note", 5, ["n"]), cluster("Action", 0, ["a"])], [task])).toBeUndefined();
	});
});

describe("a calendar's lanes by an edge to a record", () => {
	const AXIS = LinkRelations.FORECAST_AGENT.rel;
	const task = (id: string, start: string, worker: string): TQuad[] => [q(id, LinkRelations.STARTED_AT_TIME.rel, start), { ...q(id, AXIS, worker), objectType: "Agent" }];

	it("places each task in the lane of the record its edge names, whose own record the calendar doesn't draw", () => {
		const quads = [...task("t1", "2026-01-01", "w1"), ...task("t2", "2026-01-02", "w2"), ...task("t3", "2026-01-03", "w1")];
		const nodes = new Map(buildGraphModelFromQuads(quads, { groupRels: [AXIS] }).nodes.map((n) => [n.id, n]));
		const tasks = quadsToGanttModel(quads, canonicalRel, NO_STATES).tasks;
		const sectionOf = (id: string) => {
			const node = nodes.get(id);
			if (node === undefined) throw new Error(`${id} isn't drawn`);
			const key = groupKeyOf(node, AXIS);
			return { id: key, title: key };
		};
		const shown = tasks.map(({ id }) => ({ id, type: "Action" }));
		const { ruler, places } = timelineOf({ nodes: shown, edges: [], tasks: () => tasks, sectionOf, actorEdges: { from: new Set(), to: new Set() }, labelOf: (id) => id });
		expect(ruler?.sections.map((s) => s.title)).toEqual(["w1", "w2"]);
		const lane = (id: string): number => places.get(id)?.y ?? Number.NaN;
		expect(lane("t1") > lane("t3") && lane("t3") > lane("t2"), "the lanes of w1 are both above w2's").toBe(true);
	});
});
