/**
 * The rel-to-field lookup of each persisted type, and the declarations of a type it checks: the fields that end an interrupted
 * record, the retention of ended records, and the sets of properties two records don't share.
 */
import * as z from "zod";
import { LinkRelations, declaredEdgeRel, isSubPropertyOf, type THypermediaTopology } from "./resources.js";
import { ACTUALITY_FIELD } from "../actuality/domains/seq-path.js";
import { unwrap, unwrapToShape } from "./zod-unwrap.js";
import type { TTitledBy } from "./title-sources.js";

/** Rel-to-field lookup for resource types. Derived from topology at runtime. */
export type ResourceRels = {
	types: string[];
	field(type: string, rel: string): string | undefined;
	idField(type: string): string;
	createdField(type: string): string;
	nameField(type: string): string | undefined;
	contentField(type: string): string | undefined;
	/** The property or edge that titles this type, where it declares one. */
	titledBy(type: string): TTitledBy | undefined;
	/** The type's edges that own their target (`ownedEdgesOf`). */
	ownedEdges(type: string): ReadonlySet<string>;
	/** Whether the type records actuality itself (`topology.instrumentation`). */
	instrumentation(type: string): boolean;
	/** The fields a store counts the type's removed records by (`topology.countedBy`), empty where it doesn't declare them.
	 *  Throws for a type that isn't declared. */
	countedBy(type: string): readonly string[];
	/** The days a store keeps ended records of the type by `actionStatus` (`topology.retention`), or undefined where it doesn't declare them. */
	retention(type: string): Readonly<Record<string, number>> | undefined;
	/** The sets of properties that two of the type's records don't share (`topology.unique`), empty where it doesn't declare one. */
	uniqueFields(type: string): readonly (readonly string[])[];
	/** The fields a start-up writes in a record of an instrumentation type that an interrupted actuality left without an end,
	 *  or undefined where the type doesn't state an end. */
	ending(type: string): TEnding | undefined;
	fields(type: string): Record<string, string>;
	schema(type: string): z.ZodType;
};

/** What a start-up writes in a record that an interrupted actuality left without an end: the time it ended, the status that
 *  states it was interrupted, the start-up step that ended it, and the time of writing where the type states one. `actuality`
 *  is the field that names the record's actuality, by the id `actualityFeatureOf` returns. */
export type TEnding = { end: string; status: string; endedBy: string; actuality: string; recordedAt?: string };

/** The refusal of an instrumentation type that states an end without the status, ender and actuality that a start-up needs to end a record. */
export const endingIncompleteRefusal = (type: string, end: string): string =>
	`${type} records its end in ${end}, so it must also map a property to each of ${LinkRelations.ACTION_STATUS.rel}, ${LinkRelations.WAS_ENDED_BY.rel} and ${ACTUALITY_FIELD}. At start-up, a record that an interrupted process left open is ended through those three properties. Declare all three`;

/** The refusal of a retention whose status field doesn't state its values as an enum. */
export const retentionNotEnumRefusal = (type: string, status: string): string =>
	`${type} declares retention by ${status}, so its schema must declare ${status} as an enum. Declare it with z.enum`;

/** The refusal of a retention that names a status value the status field doesn't hold, which lists the values it holds. */
export const retentionUnheldRefusal = (type: string, unheld: readonly string[], status: string, values: readonly unknown[]): string =>
	`${type} declares retention for ${unheld.join(", ")}, and ${status} has no such value. Use one of ${values.join(", ")}`;

/** The refusal of a retention whose days for a status are not a whole number above 0, which names each status and its days. */
export const retentionNotWholeRefusal = (type: string, unwhole: ReadonlyArray<readonly [string, number]>): string =>
	`${type} declares retention of ${unwhole.map(([key, days]) => `${days} days for ${key}`).join(", ")}. Give the days as a whole number above 0`;

/** Returns the ending of an instrumentation type that maps a property to `prov:endedAtTime`, or undefined where it doesn't
 *  map one. Throws where it doesn't also state its status, the step that ended it and its actuality, since a start-up ends
 *  a record an interrupted actuality left open by those fields. The step is an edge field, which names the step's record by its id. */
export function endingOf(type: string, topology: THypermediaTopology, fieldByRel: (rel: string) => string | undefined): TEnding | undefined {
	const end = fieldByRel(LinkRelations.ENDED_AT_TIME.rel);
	if (!topology.instrumentation || end === undefined) return undefined;
	const status = fieldByRel(LinkRelations.ACTION_STATUS.rel);
	const endedBy = Object.entries(topology.edges === undefined ? {} : topology.edges).find(([edge, def]) =>
		isSubPropertyOf(declaredEdgeRel(type, edge, def), LinkRelations.WAS_ENDED_BY.rel),
	)?.[0];
	const actuality = topology.properties[ACTUALITY_FIELD] === undefined ? undefined : ACTUALITY_FIELD;
	if (status === undefined || endedBy === undefined || actuality === undefined) throw new Error(endingIncompleteRefusal(type, end));
	const recordedAt = fieldByRel(LinkRelations.RECORDED_AT_TIME.rel);
	return { end, status, endedBy, actuality, ...(recordedAt === undefined ? {} : { recordedAt }) };
}

/** Returns the retention `type` declares by its status field `status`. Throws where the field doesn't state its values as an enum,
 *  where a key isn't one of those values, and where a number of days isn't a whole number above 0, since a store removes the records
 *  of each status the retention names after its days. */
export function retentionOf(type: string, schema: z.ZodType, status: string, retention: Readonly<Record<string, number>>): Readonly<Record<string, number>> {
	const field = unwrapToShape(schema)?.[status];
	const inner = field === undefined ? undefined : unwrap(field).inner;
	if (!(inner instanceof z.ZodEnum)) throw new Error(retentionNotEnumRefusal(type, status));
	const values: readonly unknown[] = inner.options;
	const unheld = Object.keys(retention).filter((key) => !values.includes(key));
	if (unheld.length > 0) throw new Error(retentionUnheldRefusal(type, unheld, status, values));
	const unwhole = Object.entries(retention).filter(([, days]) => !Number.isInteger(days) || days < 1);
	if (unwhole.length > 0) throw new Error(retentionNotWholeRefusal(type, unwhole));
	return retention;
}

/** The refusal of a type that declares a unique set holding no property. */
export const emptyUniqueSetRefusal = (type: string): string => `${type} declares an empty unique set. A unique set lists one or more of the type's properties`;

/** The refusal of a type whose unique set names a field its properties don't declare. */
export const undeclaredUniqueRefusal = (type: string, fields: readonly string[], undeclared: readonly string[]): string =>
	`${type} declares [${fields.join(", ")}] unique, and ${undeclared.join(", ")} isn't one of its properties; declare it in properties or remove it from the set`;

/** Returns the sets of properties `type` declares unique. Throws for an empty set or a field its topology doesn't declare as a
 *  property, since a store compares the values a record's properties hold. */
export function uniqueFieldsOf(type: string, topology: THypermediaTopology): readonly (readonly string[])[] {
	const sets = topology.unique === undefined ? [] : topology.unique;
	for (const fields of sets) {
		const undeclared = fields.filter((field) => topology.properties[field] === undefined);
		if (fields.length === 0) throw new Error(emptyUniqueSetRefusal(type));
		if (undeclared.length > 0) throw new Error(undeclaredUniqueRefusal(type, fields, undeclared));
	}
	return sets;
}
