/**
 * Derives the targets a relation filter names. Every store compares a relation by these targets, so a filter finds the same records
 * whichever store reads it. A value names a record by its typed CURIE, `Type:id`, or by its id. A relation whose range is Resource
 * may link to any record or IRI, so its value is a typed CURIE or an absolute IRI, and a bare id is refused.
 */
import { edgeReach } from "../../domains/domain-topology.js";
import { REFUSAL_CAUSE } from "../../domains/refusal.js";
import { CausedRefusal, REMEDY } from "../../transport/domains/rpc-wire.js";
import { recordOfCurie, type TRecordName } from "../domains/unit.js";
import { ABSOLUTE_IRI } from "./term-definitions.js";

/** The targets a relation filter names: records by type and id, and ids that a record of any type in `reaches` may hold. Where the relation is `open`,
 *  each of `ids` is an IRI, which the filtered record may also state as the value of its field, as it does for an IRI no record has as its id. */
export type TFilterTargets = { records: TRecordName[]; ids: string[]; reaches: string[]; open: boolean };

/** The statement of a value that names no target of the open relation `relation` of `label`: it is neither a typed CURIE of a persisted type nor an absolute IRI. */
export const unnamedTargetSaid = (label: string, relation: string, value: string): string =>
	`the filter on ${label}'s relation ${relation} has the value ${JSON.stringify(value)}, which identifies no target. That relation can link to any record or IRI, so give the target as Type:id through referenceTo, or as a full IRI.`;

/** The issue a refusal of an unnamed target states. */
export const UNNAMED_TARGET = "unnamed-target";

/** Returns the targets that `values` name in a filter on the relation `relation` of `label`, whose ranges are `ranges`, among the types `persisted`.
 *  Throws where a value names no target of an open relation. */
export function filterTargets(label: string, relation: string, ranges: readonly string[], persisted: readonly string[], values: readonly string[]): TFilterTargets {
	const { reaches, open } = edgeReach(ranges, persisted);
	const records: TRecordName[] = [];
	const ids: string[] = [];
	for (const value of values) {
		const curie = recordOfCurie(value);
		const named = curie !== undefined && reaches.includes(curie.label) ? curie : undefined;
		if (named !== undefined) records.push(named);
		if (!open) ids.push(value);
		else if (named === undefined) {
			if (!ABSOLUTE_IRI.test(value))
				throw new CausedRefusal(
					{ cause: REFUSAL_CAUSE.invalid, field: relation, issue: UNNAMED_TARGET },
					{ do: REMEDY.edit, field: relation },
					unnamedTargetSaid(label, relation, value),
				);
			ids.push(value);
		}
	}
	return { records, ids, reaches, open };
}
