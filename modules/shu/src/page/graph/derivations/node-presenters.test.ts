import { describe, it, expect } from "vitest";
import { CLASS_LABEL, LinkRelations, PROPERTY_LABEL, SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { RECORDED_STATUS, SUBSTEP_LEVEL } from "@haibun/core/lib/domains/protocol.js";
import { SEQ_PATH_FIELD } from "@haibun/core/lib/actuality/domains/seq-path.js";
import { ACTION_STATUS_MARKS, MARK_COLOUR, REFERENCE_MARK_STYLE, TASK_STATE_MARKS } from "../../derivations/status-mark.js";
import { REFERENCE_MARK } from "@haibun/core/lib/records/domains/unit.js";
import { TASK_STATE, TASK_STATES_FIELD } from "@haibun/core/lib/records/domains/task-state.js";
import { colorForType } from "./type-colors.js";
import { presenterForType, CAPABILITY_PRESENTER, estimatedEffortOf } from "./node-presenters.js";
import { ACTION_STATUS } from "@haibun/core/lib/domains/action-status.js";

describe("node presenters (per-@type, capability-driven default)", () => {
	it.each([
		{ said: "a blocked task", states: [TASK_STATE.blocked], color: MARK_COLOUR.fault, icon: TASK_STATE_MARKS.blocked.icon },
		{ said: "an unblocked task", states: [TASK_STATE.unblocked], color: MARK_COLOUR.info, icon: TASK_STATE_MARKS.unblocked.icon },
		{ said: "a verified task", states: [TASK_STATE.verified], color: MARK_COLOUR.ok, icon: TASK_STATE_MARKS.verified.icon },
		{ said: "a stale verified task, which stale outranks", states: [TASK_STATE.verified, TASK_STATE.stale], color: MARK_COLOUR.pending, icon: TASK_STATE_MARKS.stale.icon },
		{ said: "a superseded task", states: [TASK_STATE.superseded, TASK_STATE.blocked], color: MARK_COLOUR.undecided, icon: TASK_STATE_MARKS.superseded.icon },
	])("colours $said from the status palette and marks its name with the symbol of its leading state, a signal besides colour", ({ states, color, icon }) => {
		const placed = { time: { start: 10, end: 30, zExtent: 44 } };
		const m = CAPABILITY_PRESENTER.present({ id: "t1", name: "Design", type: "Task", properties: { [TASK_STATES_FIELD]: states } }, placed);
		expect(m).toMatchObject({ kind: "box", color, label: `${icon} Design` });
	});

	it.each([
		{ said: "a completed task, which no waypoint verifies", status: ACTION_STATUS.completed, mark: ACTION_STATUS_MARKS.completed },
		{ said: "a failed task", status: ACTION_STATUS.failed, mark: ACTION_STATUS_MARKS.failed },
	])("colours $said, which holds no task state, from its actionStatus and marks its name with that status's symbol", ({ status, mark }) => {
		const placed = { time: { start: 10, end: 30, zExtent: 44 } };
		const m = CAPABILITY_PRESENTER.present(
			{ id: "t1", name: "Design", type: "Action", properties: { [TASK_STATES_FIELD]: [], [LinkRelations.ACTION_STATUS.rel]: status } },
			placed,
		);
		expect(m).toMatchObject({ kind: "box", color: mark.color, label: `${mark.icon} Design` });
	});

	it("marks a task by its states rather than the actionStatus they derive from", () => {
		const properties = { [TASK_STATES_FIELD]: [TASK_STATE.open, TASK_STATE.unblocked], [LinkRelations.ACTION_STATUS.rel]: ACTION_STATUS.potential };
		expect(CAPABILITY_PRESENTER.present({ id: "t1", name: "Design", type: "Action", properties }, {})).toMatchObject({ label: `${TASK_STATE_MARKS.unblocked.icon} Design` });
	});

	it("a record without task states keeps its type's colour and its name alone", () => {
		const m = CAPABILITY_PRESENTER.present({ id: "a", name: "Alice", type: "Person", properties: { [TASK_STATES_FIELD]: [] } }, {});
		expect(m).toMatchObject({ label: "Alice", color: colorForType("Person") });
	});

	it("marks a record the store doesn't hold with the warning colour and the reference symbol, a free chip even where tasks are placed", () => {
		const m = CAPABILITY_PRESENTER.present({ id: "heat-oven", name: "heat-oven", type: "Action", properties: { [REFERENCE_MARK]: true } }, {});
		expect(m).toMatchObject({ kind: "chip", label: `${REFERENCE_MARK_STYLE.icon} heat-oven`, color: REFERENCE_MARK_STYLE.color, role: { kind: "free" } });
	});

	it("default presenter renders a free chip when it doesn't have a time placement", () => {
		const m = CAPABILITY_PRESENTER.present({ id: "a", name: "Alice", type: "Person" }, {});
		expect(m).toMatchObject({ kind: "chip", label: "Alice", role: { kind: "free" } });
		expect(m.color).toBeTruthy(); // a stable per-type colour (shared colorForType)
	});

	it("default presenter renders a duration box with a time role when the layout placed it as a task", () => {
		const m = CAPABILITY_PRESENTER.present({ id: "t1", name: "Design", type: "Task" }, { time: { start: 10, end: 30, zExtent: 44 } });
		expect(m).toMatchObject({ kind: "box", zExtent: 44, role: { kind: "time", start: 10, end: 30 } });
	});

	it("a cluster is never a box, even when a time placement is present", () => {
		const m = CAPABILITY_PRESENTER.present({ id: "c", name: "+3", type: "Task", isCluster: true }, { time: { start: 0, end: 1, zExtent: 5 } });
		expect(m.kind).toBe("chip");
	});

	it("a schema Property a standard declares but the data never uses (inData=false) is marked faint; a present one is not", () => {
		const p = presenterForType(PROPERTY_LABEL);
		expect(p.present({ id: "unusedTerm", name: "unusedTerm", type: PROPERTY_LABEL, properties: { inData: false } }, {}).faint).toBe(true);
		expect(p.present({ id: "maker", name: "maker", type: PROPERTY_LABEL }, {}).faint).toBeFalsy();
	});

	it.each([
		{ said: "a passed step", properties: { [LinkRelations.ACTION_STATUS.rel]: RECORDED_STATUS.completed }, color: MARK_COLOUR.ok },
		{ said: "a failed step", properties: { [LinkRelations.ACTION_STATUS.rel]: RECORDED_STATUS.failed }, color: MARK_COLOUR.fault },
		{ said: "a running level", properties: { [LinkRelations.ACTION_STATUS.rel]: RECORDED_STATUS.running }, color: MARK_COLOUR.pending },
		{
			said: "a nested call that failed",
			properties: { [LinkRelations.ACTION_STATUS.rel]: RECORDED_STATUS.failed, [SEQ_PATH_FIELD.level]: SUBSTEP_LEVEL },
			color: MARK_COLOUR.undecided,
		},
		{ said: "a record that doesn't state an outcome", properties: {}, color: colorForType(SEQ_PATH_LABEL) },
	])("colours $said by the outcome its record states, as a timeline marks its row", ({ properties, color }) => {
		expect(CAPABILITY_PRESENTER.present({ id: "1-0.1.1.1", name: "a step", type: SEQ_PATH_LABEL, properties }, {}).color).toBe(color);
	});

	it("presenterForType gives a schema type its own mark, and every other type the default", () => {
		expect(presenterForType("Person")).toBe(CAPABILITY_PRESENTER);
		expect(presenterForType(CLASS_LABEL).present({ id: "Person", name: "Person", type: CLASS_LABEL }, {}).kind).toBe("square");
		expect(presenterForType(PROPERTY_LABEL).present({ id: "maker", name: "maker", type: PROPERTY_LABEL }, {}).kind).toBe("lozenge");
	});
});

describe("estimatedEffortOf", () => {
	it("words the work core reads from a record's estimated duration, and none where it states none or states one that isn't a duration", () => {
		const of = (properties: Record<string, unknown>) => estimatedEffortOf({ properties });
		expect(of({ [LinkRelations.ESTIMATED_DURATION.rel]: "P1DT2H30M" })).toBe("1 d 2 h 30 min");
		expect(of({ [LinkRelations.ESTIMATED_DURATION.rel]: "soon" })).toBeUndefined();
		expect(of({})).toBeUndefined();
	});
});
