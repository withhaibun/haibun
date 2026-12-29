import { describe, it, expect } from "vitest";
import { CLASS_LABEL, LinkRelations, PROPERTY_LABEL, SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { RECORDED_STATUS, SUBSTEP_LEVEL } from "@haibun/core/lib/domains/protocol.js";
import { SEQ_PATH_FIELD } from "@haibun/core/lib/actuality/domains/seq-path.js";
import { ACTION_STATUS_MARKS, MARK_COLOUR, REFERENCE_MARK_STYLE, TASK_STATE_MARKS } from "../../derivations/status-mark.js";
import { REFERENCE_MARK } from "@haibun/core/lib/records/domains/unit.js";
import { TASK_STATE, TASK_STATES_FIELD } from "@haibun/core/lib/records/domains/task-state.js";
import { colorForType } from "./type-colors.js";
import { presenterForType, CAPABILITY_PRESENTER, estimatedEffortOf, readableNodeName } from "./node-presenters.js";
import { ACTION_STATUS } from "@haibun/core/lib/domains/action-status.js";

describe("node presenters (per-@type, capability-driven default)", () => {
	it.each([
		{ said: "a blocked task", states: [TASK_STATE.blocked], color: MARK_COLOUR.fault, glyph: TASK_STATE_MARKS.blocked.symbol.glyph },
		{ said: "an unblocked task", states: [TASK_STATE.unblocked], color: MARK_COLOUR.info, glyph: TASK_STATE_MARKS.unblocked.symbol.glyph },
		{ said: "a verified task", states: [TASK_STATE.verified], color: MARK_COLOUR.ok, glyph: TASK_STATE_MARKS.verified.symbol.glyph },
		{
			said: "a stale verified task, which stale outranks",
			states: [TASK_STATE.verified, TASK_STATE.stale],
			color: MARK_COLOUR.pending,
			glyph: TASK_STATE_MARKS.stale.symbol.glyph,
		},
		{ said: "a superseded task", states: [TASK_STATE.superseded, TASK_STATE.blocked], color: MARK_COLOUR.undecided, glyph: TASK_STATE_MARKS.superseded.symbol.glyph },
	])("colours $said from the status palette and marks its name with the symbol of its leading state, a signal besides colour", ({ states, color, glyph }) => {
		const placed = { zExtent: 44 };
		const m = CAPABILITY_PRESENTER.present({ id: "t1", name: "Design", type: "Task", properties: { [TASK_STATES_FIELD]: states } }, placed);
		expect(m).toMatchObject({ kind: "box", color, label: `${glyph} Design` });
	});

	it.each([
		{ said: "a completed task, which no waypoint verifies", status: ACTION_STATUS.completed, mark: ACTION_STATUS_MARKS.completed },
		{ said: "a failed task", status: ACTION_STATUS.failed, mark: ACTION_STATUS_MARKS.failed },
	])("colours $said, which holds no task state, from its actionStatus and marks its name with that status's symbol", ({ status, mark }) => {
		const placed = { zExtent: 44 };
		const m = CAPABILITY_PRESENTER.present(
			{ id: "t1", name: "Design", type: "Action", properties: { [TASK_STATES_FIELD]: [], [LinkRelations.ACTION_STATUS.rel]: status } },
			placed,
		);
		expect(m).toMatchObject({ kind: "box", color: mark.color, label: `${mark.symbol.glyph} Design` });
	});

	it("marks a task by its states rather than the actionStatus they derive from", () => {
		const properties = { [TASK_STATES_FIELD]: [TASK_STATE.open, TASK_STATE.unblocked], [LinkRelations.ACTION_STATUS.rel]: ACTION_STATUS.potential };
		expect(CAPABILITY_PRESENTER.present({ id: "t1", name: "Design", type: "Action", properties }, {})).toMatchObject({
			label: `${TASK_STATE_MARKS.unblocked.symbol.glyph} Design`,
		});
	});

	it("a record without task states keeps its type's colour and its name alone", () => {
		const m = CAPABILITY_PRESENTER.present({ id: "a", name: "Alice", type: "Person", properties: { [TASK_STATES_FIELD]: [] } }, {});
		expect(m).toMatchObject({ label: "Alice", color: colorForType("Person") });
	});

	it("presents a File of an image media type as a picture of itself", () => {
		const m = CAPABILITY_PRESENTER.present({ id: "cat.jpg", name: "cat.jpg", type: "File", properties: { [LinkRelations.MEDIA_TYPE.rel]: "image/jpeg" } }, {});
		expect(m).toMatchObject({ kind: "image", image: "cat.jpg", label: "cat.jpg" });
	});

	it("presents a record as a picture of the File its image edge names", () => {
		const m = CAPABILITY_PRESENTER.present({ id: "catsalot", name: "Catsalot", type: "Place", properties: { [LinkRelations.IMAGE.rel]: "cat.jpg" } }, {});
		expect(m).toMatchObject({ kind: "image", image: "cat.jpg", label: "Catsalot" });
	});

	it("keeps a File of a non-image media type as a chip", () => {
		const m = CAPABILITY_PRESENTER.present({ id: "notes.txt", name: "notes.txt", type: "File", properties: { [LinkRelations.MEDIA_TYPE.rel]: "text/plain" } }, {});
		expect(m).toMatchObject({ kind: "chip", label: "notes.txt" });
	});

	it("marks a record the store doesn't hold with the warning colour and the reference symbol, a free chip even where tasks are placed", () => {
		const m = CAPABILITY_PRESENTER.present({ id: "heat-oven", name: "heat-oven", type: "Action", properties: { [REFERENCE_MARK]: true } }, {});
		expect(m).toMatchObject({ kind: "chip", label: `${REFERENCE_MARK_STYLE.symbol.glyph} heat-oven`, color: REFERENCE_MARK_STYLE.color });
	});

	it("default presenter renders a free chip when it doesn't have a time placement", () => {
		const m = CAPABILITY_PRESENTER.present({ id: "a", name: "Alice", type: "Person" }, {});
		expect(m).toMatchObject({ kind: "chip", label: "Alice" });
		expect(m.color).toBeTruthy(); // a stable per-type colour (shared colorForType)
	});

	it("default presenter renders a duration box as long as the span the layout placed it on", () => {
		const m = CAPABILITY_PRESENTER.present({ id: "t1", name: "Design", type: "Task" }, { zExtent: 44 });
		expect(m).toMatchObject({ kind: "box", zExtent: 44 });
	});

	it("a cluster is never a box, even when a time placement is present", () => {
		const m = CAPABILITY_PRESENTER.present({ id: "c", name: "+3", type: "Task", isCluster: true }, { zExtent: 5 });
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

describe("readableNodeName", () => {
	it("shortens long did:key identifiers and appends their short agent kind", () => {
		const name = "did:key:z6MkpTHR8VNsBxYAAWHut2Geadd9jSwuBV8xRoAnwWsdvktH";
		expect(readableNodeName({ id: name, name, type: "Principal", properties: { kind: "prov:SoftwareAgent" } })).toBe("did:key:z6MkpTHR…sdvktH · SoftwareAgent");
		expect(readableNodeName({ id: name, name, type: "Principal", properties: { kind: "prov:Person" } })).toBe("did:key:z6MkpTHR…sdvktH · Person");
	});

	it("decodes root capability URNs without scheme prefixes", () => {
		const id = "urn:zcap:root:https%3A%2F%2Fexample.org%2Fstore";
		expect(readableNodeName({ id, name: id, type: "Grant" })).toBe("root · example.org/store");
	});

	it("appends email on named records and marks revoked records", () => {
		expect(readableNodeName({ id: "alice@example.org", name: "Alice", type: "Person", properties: { email: "alice@example.org" } })).toBe("Alice <alice@example.org>");
		expect(readableNodeName({ id: "g1", name: "read", type: "Grant", properties: { [LinkRelations.REVOKED.rel]: "2026-01-01T00:00:00Z" } })).toBe("read [revoked]");
	});

	it("leaves ordinary labels unchanged", () => {
		expect(readableNodeName({ id: "n1", name: "Design notes", type: "Note", properties: { kind: "draft" } })).toBe("Design notes");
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
