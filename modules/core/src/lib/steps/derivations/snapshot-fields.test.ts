/**
 * Tests the fields a graph snapshot states of a record: the ones its view draws, and no others. The view draws a node's
 * title, the time that places it, the spans that size it and the categories that mark it; every field it doesn't draw
 * reaches the reader through the record's link. A type whose declaration draws more than the snapshot's bound is refused,
 * since a shortened record isn't the whole set the type's declaration names for the view.
 */
import { describe, expect, it } from "vitest";
import { LinkRelations } from "../../domains/resources.js";
import { ACTUALITY_FIELD } from "../../actuality/domains/seq-path.js";
import { GRAPH_SNAPSHOT_FIELD_MAX } from "../domains/quad-types.js";
import { graphSnapshotFields, type TGraphViewFields } from "./snapshot-fields.js";

/** The declarations of a task-like record: its title, its times, its status, and the fields the view doesn't draw. */
const TASK: TGraphViewFields = {
	title: "name",
	created: "generatedAtTime",
	validTime: "endedAtTime",
	rels: {
		name: LinkRelations.NAME.rel,
		email: LinkRelations.IDENTIFIER.rel,
		body: LinkRelations.CONTENT.rel,
		generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel,
		accessLevel: LinkRelations.ACCESS_LEVEL.rel,
		actionStatus: LinkRelations.ACTION_STATUS.rel,
		startTime: LinkRelations.START_TIME.rel,
		endTime: LinkRelations.END_TIME.rel,
		estimatedDuration: LinkRelations.ESTIMATED_DURATION.rel,
		level: LinkRelations.LABEL.rel,
		[ACTUALITY_FIELD]: LinkRelations.LABEL.rel,
		[LinkRelations.STARTED_AT_TIME.rel]: LinkRelations.STARTED_AT_TIME.rel,
	},
	countedBy: [LinkRelations.ACTION_STATUS.rel, "level", ACTUALITY_FIELD],
};

describe("the fields a graph snapshot states", () => {
	it("states the title, the times, the spans and the status, and none of the fields the view doesn't draw", () => {
		expect(graphSnapshotFields("Action", TASK)).toEqual([
			"name",
			"generatedAtTime",
			"accessLevel",
			"actionStatus",
			"startTime",
			"endTime",
			"estimatedDuration",
			"level",
			"startedAtTime",
		]);
	});

	it("states each category the type is counted by apart from the actuality that wrote the record", () => {
		const stated = graphSnapshotFields("SeqPath", { ...TASK, countedBy: ["level", ACTUALITY_FIELD] });
		expect(stated).toContain("level");
		expect(stated).not.toContain(ACTUALITY_FIELD);
		expect(graphSnapshotFields("SeqPath", { ...TASK, countedBy: [] })).not.toContain("level");
	});

	it("states when a record ends and when it was revoked, whatever its type names those fields, since a graph marks a record that no longer holds", () => {
		const rels = { ...TASK.rels, expiresAt: LinkRelations.EXPIRES.rel, revoked: LinkRelations.REVOKED.rel };
		expect(graphSnapshotFields("Permit", { ...TASK, rels })).toEqual(expect.arrayContaining(["expiresAt", "revoked"]));
	});

	it("states what a permission is over, whatever its type names the field, since a graph links it to the record whose address it is", () => {
		expect(graphSnapshotFields("Permit", { ...TASK, rels: { ...TASK.rels, over: LinkRelations.INVOCATION_TARGET.rel } })).toContain("over");
	});

	it("states the field a read orders the type's records by as the time that places the node", () => {
		expect(graphSnapshotFields("Person", { ...TASK, validTime: "email" })).toContain("email");
	});

	it("refuses a type whose declaration draws more fields than the snapshot's bound, rather than shortening the record", () => {
		const drawn = Object.fromEntries(Array.from({ length: GRAPH_SNAPSHOT_FIELD_MAX + 1 }, (_, n) => [n === 0 ? "generatedAtTime" : `start${n}`, LinkRelations.START_TIME.rel]));
		const declared: TGraphViewFields = { created: "generatedAtTime", validTime: "generatedAtTime", rels: drawn, countedBy: [] };
		expect(() => graphSnapshotFields("Wide", declared)).toThrow(
			new RegExp(`Wide draws ${GRAPH_SNAPSHOT_FIELD_MAX + 1} fields \\(.*\\), over the ${GRAPH_SNAPSHOT_FIELD_MAX} a graph snapshot states`),
		);
	});
});
