/**
 * The ids of the records each type's class expression selects for a clustered read's sample, read through a compile the reader states:
 * the site compiles through actuality's declarations and the reasoner, and a page compiles through the catalog and its index alone. An
 * expression that doesn't compile is refused with the field that states the query, as is a query that selects more records than one page
 * holds (`MAX_PAGE_ROWS`), since no read of a store is wider than a page. A selection wider than the sample's own setting isn't refused:
 * the read samples a queried type as it samples any other, taking at most the setting's count of the records it selects, and the type's
 * cluster states how many the sample left out, which is how a view's "+N more" reaches them.
 */
import { MAX_PAGE_ROWS } from "../../domains/hypermedia.js";
import { EXCEEDED_BOUND, REFUSAL_CAUSE } from "../../domains/refusal.js";
import { CausedRefusal, REMEDY } from "../../transport/domains/rpc-wire.js";
import { QUERIES_FIELD, type TGraphQuery, type TOnlyRecords } from "../../steps/domains/quad-types.js";
import { readOneOver, type TRecordReader } from "./record-reads.js";

/** A type's query compiled to a store's read within a bound: the read, that the query selects no record, or why it doesn't compile. */
export type TSelectionCompiled = { query: TGraphQuery } | { none: unknown } | { refused: string };

/** Returns the ids of the records of each type that `queries` states a class expression of, compiled through `compile`, at most
 *  `perTypeLimit` of each selection in sample order, each read record's id read by `idOf`. Throws the refusal of an expression that
 *  doesn't compile, and of a query that selects more than `MAX_PAGE_ROWS` records. */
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
		const selected = await readOneOver(store, { ...stated, label }, MAX_PAGE_ROWS);
		if (selected.length > MAX_PAGE_ROWS)
			throw new CausedRefusal(
				{ cause: REFUSAL_CAUSE.exceeds, bound: EXCEEDED_BOUND.records, stated: String(selected.length), held: String(MAX_PAGE_ROWS) },
				{ do: REMEDY.edit, field },
			);
		// The setting's count of the selection is the sample; the type's cluster counts what the sample leaves out.
		return [label, selected.slice(0, perTypeLimit).map(idOf)];
	};
	return Object.fromEntries(await Promise.all(Object.entries(queries).map(read)));
}
