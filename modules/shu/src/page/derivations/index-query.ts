/**
 * The index's query as its settings and its summary state it: the sub-searches its class expression holds, the query a change of
 * type leaves, and the order of its records. The address holds one class expression (`x`), so a sub-search is a `value`
 * restriction of a field among the expression's conjuncts, and a reload restores it from the address alone.
 */
import { allOf, anyOf, hasValue, manchesterOf, type TClassExpression } from "@haibun/core/lib/records/domains/class-expression.js";
import { namesOf, parseClassExpression } from "@haibun/core/lib/records/derivations/class-expression.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { INDEX_LAYOUT, type TIndexLayout } from "@haibun/core/lib/domains/resources.js";
import { THREAD_ORDER, typeGroupOf, type THypermediaConcern, type TTypeGroupKey } from "@haibun/core/lib/domains/hypermedia.js";
import type { TViewQuery } from "../domains/view-query.js";
import { THREAD_ORDER_STATED } from "../../domains/elements.js";

/** The sub-searches a class expression holds, by field, and the rest of the expression, which a reader wrote. */
export type TSubSearches = { selected: Record<string, string[]>; written: string | undefined };

/** How the index orders its records: by a field in a direction, by thread, or by how well each matches a search. */
export const INDEX_ORDER = { field: "field", thread: "thread", ranked: "ranked" } as const;
export type TIndexOrder =
	| { kind: typeof INDEX_ORDER.field; field: string; order: TViewQuery["order"]; grouped: boolean }
	| { kind: typeof INDEX_ORDER.thread; field: typeof THREAD_ORDER }
	| { kind: typeof INDEX_ORDER.ranked };

/** How a summary writes each direction of a field's order. */
export const ORDER_DIRECTION = { asc: "ascending", desc: "descending" } as const;
/** The text of the order of a search, which ranks its records by how well each matches. */
export const RANKED_ORDER = "by match";

/** Returns the index's order as a summary writes it. */
export const orderText = (order: TIndexOrder): string =>
	order.kind === INDEX_ORDER.field
		? `${order.grouped ? "grouped by " : ""}${order.field} ${ORDER_DIRECTION[order.order]}`
		: order.kind === INDEX_ORDER.thread
			? THREAD_ORDER_STATED
			: RANKED_ORDER;

/** Returns the conjuncts of an expression: the parts of each `and` it holds at its top, else the expression itself. */
const conjunctsOf = (expression: TClassExpression): TClassExpression[] => ("and" in expression ? expression.and.flatMap(conjunctsOf) : [expression]);

/** Returns the conjuncts of the expression `x` states, or undefined where it doesn't parse, which the instance refuses with its cause. */
function parsedConjuncts(x: string): TClassExpression[] | undefined {
	try {
		return conjunctsOf(parseClassExpression(x));
	} catch {
		return undefined;
	}
}

/** Returns the fields an expression restricts on the records it selects, or undefined where it doesn't parse. What a relation reaches is another record, whose
 *  fields aren't among them. */
export function restrictedFields(x: string): string[] | undefined {
	const restricted = (part: TClassExpression): string[] =>
		"and" in part ? part.and.flatMap(restricted) : "or" in part ? part.or.flatMap(restricted) : "property" in part && !part.inverse ? [part.property] : [];
	return parsedConjuncts(x)?.flatMap(restricted);
}

/** Returns the field and value of a conjunct that restricts a field to a text value or to a record, which a sub-search selects.
 *  An edge's restriction names the record by its id, which the store's index matches at the edge's other end. */
const restrictionOf = (part: TClassExpression): { field: string; value: string } | undefined =>
	"literal" in part && !part.inverse
		? part.literal.datatype === undefined
			? { field: part.property, value: part.literal.lexical }
			: undefined
		: "value" in part && !part.inverse
			? { field: part.property, value: part.value }
			: undefined;

/** Returns the field and the values a conjunct restricts it to: one restriction, or an `or` of restrictions of one field. */
const selectionOf = (part: TClassExpression): { field: string; values: string[] } | undefined => {
	const restrictions = ("or" in part ? part.or : [part]).map(restrictionOf);
	const [first] = restrictions;
	if (first === undefined || !restrictions.every((restriction) => restriction?.field === first.field)) return undefined;
	return { field: first.field, values: restrictions.flatMap((restriction) => restriction?.value ?? []) };
};

/** Returns the expression of `parts`, or undefined where there isn't a part. */
const expressionOf = (parts: readonly TClassExpression[]): string | undefined => (parts.length === 0 ? undefined : manchesterOf(allOf(parts)));

// U-DECISION: a sub-search is a `value` restriction, or an `or` of them for several chosen values, among the conjuncts of the address's one class expression (`x`), so the address,
// a reload and a recorded search hold it without another query parameter, and the instance reads it as any expression.
/** Returns the sub-searches of `fields` that the expression `x` holds, the first selection of each field, and the rest of it. */
export function subSearchesOf(x: string | null, fields: readonly string[]): TSubSearches {
	if (x === null) return { selected: {}, written: undefined };
	const parts = parsedConjuncts(x);
	if (parts === undefined) return { selected: {}, written: x };
	const selected: Record<string, string[]> = {};
	const rest = parts.filter((part) => {
		const selection = selectionOf(part);
		if (selection === undefined || !fields.includes(selection.field) || selection.field in selected) return true;
		selected[selection.field] = selection.values;
		return false;
	});
	return { selected, written: expressionOf(rest) };
}

/** Returns the class expression a search runs: the expression a reader wrote, and for each sub-search with chosen values the
 *  records that hold any of them, by a `value` restriction on the record each of `edgeFields` reaches and a literal one on every
 *  other field; null where both are empty. */
export function searchExpression(selected: Readonly<Record<string, readonly string[]>>, written: string | undefined, edgeFields: readonly string[] = []): string | null {
	const restrictions = Object.entries(selected).flatMap(([field, values]) =>
		values.length === 0 ? [] : [anyOf(values.map((value) => (edgeFields.includes(field) ? { property: field, inverse: false, value } : hasValue(field, value))))],
	);
	const text = written?.trim();
	const parts = [...(text ? [text] : []), ...(restrictions.length === 0 ? [] : [manchesterOf(allOf(restrictions))])];
	if (parts.length === 0) return null;
	if (parts.length === 1) return itemAt(parts, 0);
	return parts.map((part) => `(${part})`).join(" and ");
}

// U-DECISION: a change of type keeps each conjunct and the sort the new type declares, and clears the rest; the layout returns to
// the new type's own, and the direction stays.
/** Returns the query a change of type to `concern`'s type leaves: the type, the first page, the type's own layout, the sort and the
 *  group where the type declares each as sortable, and each conjunct of the expression whose properties the type declares. */
export function queryOfType(
	query: TViewQuery,
	concern: Pick<THypermediaConcern, "label" | "properties" | "edges" | "sortable">,
	categories: readonly string[],
): Partial<TViewQuery> {
	const declared = new Set([...Object.keys(concern.properties), ...Object.keys(concern.edges)]);
	const parts = query.x === null ? [] : parsedConjuncts(query.x);
	const kept = parts === undefined ? [] : parts.filter((part) => namesOf(part).properties.every((property) => declared.has(property)));
	const among = (fields: readonly string[], field: string | null): string | null => (field !== null && fields.includes(field) ? field : null);
	const x = expressionOf(kept);
	return {
		label: concern.label,
		offset: 0,
		layout: null,
		sort: among(concern.sortable, query.sort),
		group: among(indexGroupFields(concern, categories), query.group),
		x: x === undefined ? null : x,
	};
}

/** Returns the fields the index groups a type's records by: its category fields (`categoryFields`) that the store orders by, since the read
 *  keeps each group's records together by ordering them by its field. */
export const indexGroupFields = (concern: Pick<THypermediaConcern, "sortable">, categories: readonly string[]): string[] =>
	categories.filter((field) => concern.sortable.includes(field));

/** Returns the order the index reads its records in: by match where a search names text, by thread in the thread layout, else by
 *  the group the address names, which keeps each group's records together, else by its sort, or the type's default order, in the
 *  address's direction. */
export function indexOrder(
	query: Pick<TViewQuery, "q" | "sort" | "group" | "order">,
	concern: Pick<THypermediaConcern, "defaultOrder"> | undefined,
	layout: TIndexLayout,
): TIndexOrder {
	if (query.q !== null || concern === undefined) return { kind: INDEX_ORDER.ranked };
	if (layout === INDEX_LAYOUT.thread) return { kind: INDEX_ORDER.thread, field: THREAD_ORDER };
	const field = query.group ?? query.sort ?? concern.defaultOrder.field;
	return { kind: INDEX_ORDER.field, field, order: query.order, grouped: query.group !== null };
}

/** Returns the types the index lists where it holds no query, in the catalog's declared order: each type outside every hidden group,
 *  and each type of a group that `shown` holds. */
export const listedTypes = (
	persisted: Readonly<Record<string, Pick<THypermediaConcern, "label" | "instrumentation" | "configuration">>>,
	shown: ReadonlySet<TTypeGroupKey>,
): string[] =>
	Object.values(persisted)
		.filter((concern) => {
			const group = typeGroupOf(concern);
			return group === undefined || shown.has(group);
		})
		.map(({ label }) => label);
