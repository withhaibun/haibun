/**
 * The ids of the records each type's class expression selects for a clustered read's sample, read through a compile the reader states:
 * the site compiles through actuality's declarations and the reasoner, and a page compiles through the catalog and its index alone. An
 * expression that doesn't compile, and a query that selects more records than the sample's bound, are refused with the field that states
 * the query, since a sample that dropped the rest would draw a part of the selection as all of it.
 */
import { EXCEEDED_BOUND, REFUSAL_CAUSE } from "../../domains/refusal.js";
import { CausedRefusal, REMEDY } from "../../transport/domains/rpc-wire.js";
import { QUERIES_FIELD, type TGraphQuery, type TOnlyRecords } from "../../steps/domains/quad-types.js";
import { readOneOver, type TRecordReader } from "./record-reads.js";

/** A type's query compiled to a store's read within a bound: the read, that the query selects no record, or why it doesn't compile. */
export type TSelectionCompiled = { query: TGraphQuery } | { none: unknown } | { refused: string };

/** Returns the ids of the records of each type that `queries` states a class expression of, compiled through `compile`, within
 *  `perTypeLimit`, each read record's id read by `idOf`. Throws the refusal of an expression that doesn't compile, and of a query that
 *  selects more than `perTypeLimit`. */
export async function selectedRecords(
	compile: (label: string, expression: string) => Promise<TSelectionCompiled>,
	store: TRecordReader,
	idOf: (record: Readonly<Record<string, unknown>>) => string,
	{ perTypeLimit, queries }: { perTypeLimit: number; queries: Readonly<Record<string, string>> },
): Promise<TOnlyRecords> {
	const read = async ([label, expression]: readonly [string, string]): Promise<[string, string[]]> => {
		const field = `${QUERIES_FIELD}.${label}`;
		const compiled = await compile(label, expression);
		if ("refused" in compiled) throw new CausedRefusal({ cause: REFUSAL_CAUSE.invalid, field, issue: compiled.refused }, { do: REMEDY.edit, field });
		if ("none" in compiled) return [label, []];
		const { bound: _bound, ...stated } = compiled.query;
		const found = await readOneOver(store, { ...stated, label }, perTypeLimit);
		if (found.length > perTypeLimit)
			throw new CausedRefusal(
				{ cause: REFUSAL_CAUSE.exceeds, bound: EXCEEDED_BOUND.records, stated: String(found.length), held: String(perTypeLimit) },
				{ do: REMEDY.edit, field },
			);
		return [label, found.map(idOf)];
	};
	return Object.fromEntries(await Promise.all(Object.entries(queries).map(read)));
}
