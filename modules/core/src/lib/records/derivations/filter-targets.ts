/**
 * Derives the targets a relation filter names. Every store compares a relation by these targets, so a filter finds the same records
 * whichever store reads it. A value names a record by its typed CURIE, `Type:id`, or by its id. A relation whose range is Resource
 * may link to any record or IRI, so its value is a typed CURIE or an absolute IRI, and a bare id is refused.
 */
import { edgeReach } from "../../domains/domain-topology.js";
import { isAbsoluteIri } from "../../domains/iri.js";
import { isSubPropertyOf, RESOURCE_LABEL } from "../../domains/resources.js";
import { statementPredicates } from "../../steps/derivations/statement-predicates.js";
import type { TSearchCondition } from "../../steps/domains/quad-types.js";
import { refusalError } from "../../transport/domains/rpc-wire.js";
import { fieldRefusal } from "../../domains/refusal-terms.js";
import { recordOfCurie, type TRecordName } from "../domains/unit.js";

/** Returns the names under which a record states `property`, where `rels` classifies the fields of the record's type: each field, and each relation of the shared vocabulary,
 *  which a record of any type may state, that is `property` or beneath it (`rdfs:subPropertyOf`). A field that its type classifies as another relation is stated under its own
 *  name alone, and a name that nothing states has none. */
export function namesStating(property: string, rels: Readonly<Record<string, string>>): string[] {
	const own = rels[property];
	if (own !== undefined && own !== property) return [property];
	const stated = { ...Object.fromEntries(statementPredicates().map((rel) => [rel, rel])), ...rels };
	return Object.entries(stated).flatMap(([name, rel]) => (isSubPropertyOf(rel, property) ? [name] : []));
}

/** Returns the relations beneath `relation`, one of a type's own that `rels` classifies, that a record of the type may state. */
export const relationsBeneath = (relation: string, rels: Readonly<Record<string, string>>): string[] =>
	relation in rels ? namesStating(relation, rels).filter((name) => name !== relation) : [];

/** Returns the relations that a filter of a type whose relations reach `references` compares, each with its ranges: the relation it names, and each beneath it. A
 *  relation that the type doesn't declare is one of the shared vocabulary, which reaches any record. */
export const comparedRelations = (
	references: Readonly<Record<string, readonly string[]>>,
	{ predicate, beneath }: Pick<TSearchCondition, "predicate" | "beneath">,
): { relation: string; ranges: readonly string[] }[] =>
	[predicate, ...(beneath === undefined ? [] : beneath)].map((relation) => {
		const ranges = references[relation];
		return { relation, ranges: ranges === undefined ? [RESOURCE_LABEL] : ranges };
	});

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
			if (!isAbsoluteIri(value)) throw refusalError(fieldRefusal(relation, UNNAMED_TARGET), unnamedTargetSaid(label, relation, value));
			ids.push(value);
		}
	}
	return { records, ids, reaches, open };
}
