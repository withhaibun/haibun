/** What a document states of an activity, as the fields and edges of an `OutsideActivity`. */
import { LinkRelations } from "../../domains/link-relations.js";
import { OUTSIDE_ACTIVITY_LABEL, SOURCE_VERSION_LABEL } from "../../domains/record-labels.js";
import { derivedId } from "../../records/derivations/record-id.js";
import { referenceTo } from "../../records/domains/unit.js";
import { OUTSIDE_ACTIVITY_EDGE, OUTSIDE_ACTIVITY_FIELD, OUTSIDE_ACTIVITY_IDENTITY } from "../domains/outside-activity.js";

const { id: _, name: NAMED, ...STATED } = OUTSIDE_ACTIVITY_FIELD;

/** Returns the id of the activity that the version `source` of a document names `name`. */
export const outsideActivityId = (source: string, name: string): string =>
	derivedId(OUTSIDE_ACTIVITY_LABEL, OUTSIDE_ACTIVITY_IDENTITY, { [NAMED]: name, [OUTSIDE_ACTIVITY_EDGE.wasDerivedFrom]: referenceTo(SOURCE_VERSION_LABEL, source) });

/** Returns what an `OutsideActivity` states of the activity `record`, which a document or an earlier store names `name`: its fields that say what was done, when and how it ended, at the record's
 *  level. Its verdict, its conditions and its digests aren't among them, since nothing here verified them. */
export const outsideActivityFields = (record: Readonly<Record<string, unknown>>, name: string): Record<string, unknown> => ({
	...Object.fromEntries([...Object.values(STATED), LinkRelations.ACCESS_LEVEL.rel].flatMap((field) => (record[field] === undefined ? [] : [[field, record[field]]]))),
	[NAMED]: name,
});
