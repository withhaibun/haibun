/**
 * The fields a graph snapshot states of a record it samples, from what the record's type declares: the title that names its
 * node, the time that places it, the field a read orders its type by, the spans and forecasts that size it, and the state
 * and the level it is counted by. The snapshot states each record's link beside these fields: a field the view doesn't draw
 * reaches the reader when the view opens the record through that link.
 */
import { ACTUALITY_FIELD } from "../../actuality/domains/seq-path.js";
import { isSubPropertyOf } from "../../domains/link-relations.js";
import type { TReadDeclaration } from "../../records/derivations/read-records.js";
import { GRAPH_SNAPSHOT_FIELD_MAX, GRAPH_SNAPSHOT_RELS } from "../domains/quad-types.js";

/** What a type declares of its records that a graph view reads: the property or edge that titles them, the time each was
 *  generated, the time a read orders them by, each property with the rel it states, and the categories a store counts them by. */
export type TGraphViewFields = {
	/** The field that titles the type's records (`titledBy`), where the type declares one. A type titled through an edge names
	 *  no property here: the edge the snapshot states carries the title of the record at its end. */
	title?: string;
	/** The field that holds the time each record was generated (`createdField`), which a type's declaration names. */
	created?: string;
	/** The field a read orders the type's records by (`defaultSortField`), which the view places a node at. */
	validTime: string;
	/** Each property of the type with the rel it states (`fields`). */
	rels: Readonly<Record<string, string>>;
	/** The fields a store counts the type's records by (`countedBy`): the state and the level of a record. */
	countedBy: readonly string[];
};

/**
 * Returns the fields of `type` a graph snapshot states: its title and its generated time first, then the rest in the order the
 * type declares its properties. A name the type doesn't declare as a property isn't returned, since the snapshot states what
 * the record holds as a field; a type titled through an edge reaches the title through the edge the snapshot states. Throws
 * where the drawn fields pass `GRAPH_SNAPSHOT_FIELD_MAX`, naming them, since the snapshot states the whole set a type declared
 * the view draws rather than a shorter one.
 */
export function graphSnapshotFields(type: string, { title, created, validTime, rels, countedBy }: TGraphViewFields): string[] {
	const marks = countedBy.filter((field) => field !== ACTUALITY_FIELD);
	const drawn = new Set(
		Object.entries(rels)
			.filter(([field, rel]) => field === title || field === validTime || marks.includes(field) || GRAPH_SNAPSHOT_RELS.some((upper) => isSubPropertyOf(rel, upper)))
			.map(([field]) => field),
	);
	const named = [title, created].filter((field): field is string => field !== undefined);
	const stated = [...named, ...Object.keys(rels).filter((field) => drawn.has(field) && !named.includes(field))];
	if (stated.length > GRAPH_SNAPSHOT_FIELD_MAX)
		throw new Error(
			`${type} draws ${stated.length} fields (${stated.join(", ")}), over the ${GRAPH_SNAPSHOT_FIELD_MAX} a graph snapshot states of one record. ` +
				`Draw a field through the record's link, or read the records of ${type} in a view that opens them`,
		);
	return stated;
}

/**
 * Returns the fields a graph snapshot states of a record of `label`, read from the store's declaration of the type, or
 * `undefined` where the read states the record whole. A concern catalog's declaration names no properties and no categories,
 * so it names no fields for a view to draw, and dropping every field would send a reader a record of nothing; whole records
 * state what that reader dereferences today.
 */
export function declarationSnapshotFields(label: string, declaration: TReadDeclaration): string[] | undefined {
	const { title, created, defaultSort, rels, countedBy } = declaration;
	if (rels === undefined || countedBy === undefined) return undefined;
	return graphSnapshotFields(label, {
		...(title === undefined || title.through ? {} : { title: title.key }),
		...(created === undefined ? {} : { created }),
		validTime: defaultSort,
		rels,
		countedBy,
	});
}
