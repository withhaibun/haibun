/**
 * The bound of a read a step states, and the graph query a list's filters, order, offset and limit make of a step's query. A bound
 * outside 1 to `MAX_PAGE_ROWS` is refused with the field that states it and the issue its parse states, never clamped.
 */
import { MAX_PAGE_ROWS } from "../../domains/hypermedia.js";
import { itemAt } from "../../domains/item-at.js";
import type { TListQuery } from "../../domains/lists.js";
import { parseIssueOf, REFUSAL_CAUSE } from "../../domains/refusal.js";
import { refusalError, CausedRefusal, REMEDY } from "../../transport/domains/rpc-wire.js";
import { fieldRefusal } from "../../domains/refusal-terms.js";
import { conditionExpression, KEYWORD, manchesterOf } from "../../records/domains/class-expression.js";
import { LIMITED_TO_METHOD } from "./step-discovery.js";
import { BOUND_PER, listOrder, PageBoundSchema, pageBound, QUERY_BOUND, type TQueryBound, type TRecordQuery } from "./quad-types.js";

/** The list query's field that states its limit, which `limited to` states as its count. */
export const LIST_LIMIT_FIELD = "count";

const WITHOUT_LIMIT = "lists from a source that holds more than one read returns, which limited to states the limit of";

/** The refusal of a list that no `limited to` states the limit of, stated for what lists: a line or a call. */
export const withoutListLimit = (lists: string): CausedRefusal =>
	new CausedRefusal(
		{ cause: REFUSAL_CAUSE.invalid, field: LIST_LIMIT_FIELD, issue: `${lists} ${WITHOUT_LIMIT}` },
		{ do: REMEDY.call, step: LIMITED_TO_METHOD },
		`${lists} ${WITHOUT_LIMIT}. State it as the statement of the line ${LIMITED_TO_METHOD} takes, with no step between them but one that states an offset, an order or a filter its read takes.`,
	);

/** Returns `limit` where it is a bound from 1 to `MAX_PAGE_ROWS`. Throws the refusal of the value `field` states otherwise: the field
 *  and the issue the bound's parse states, with that field to correct as its remedy. */
export function statedBound(field: string, limit: number): number {
	const parsed = PageBoundSchema.safeParse(limit);
	if (parsed.success) return parsed.data;
	throw refusalError(fieldRefusal(field, parseIssueOf(itemAt(parsed.error.issues, 0))));
}

/** Returns the most records a step reads under a list's limit: the lesser of the step's `ceiling` and the list's `limit`, or the ceiling
 *  where the list doesn't state one. Throws the refusal of a list's limit above `MAX_PAGE_ROWS`. */
export function listedLimit(ceiling: number, limit: number | undefined): number {
	if (limit === undefined) return ceiling;
	if (limit > MAX_PAGE_ROWS) statedBound(LIST_LIMIT_FIELD, limit);
	return Math.min(ceiling, limit);
}

/**
 * A graph query that reads the rows its list query's filters keep, in the order, from the offset and to the limit it states, so
 * the store counts every row the query matches. A stated bound holds the list's offset and limit within its page, as the list
 * would read them from that page. A ceiling holds the list's limit to its own, so the lesser of the two applies. Undefined where
 * the query states the part the list query would replace, where it pages its rows before the filters would narrow them, where a
 * named, term, id prefix or reference read orders its rows by its own keys, or where the limit is below a page's least. Throws the refusal of
 * a list's limit above `MAX_PAGE_ROWS`.
 */
export function queriedList(query: TRecordQuery, { filters, order, skip, limit }: TListQuery, bound: TQueryBound): { query: TRecordQuery } | undefined {
	const ceiling = listedLimit(query.bound.limit, limit);
	const ordersOwn =
		query.named !== undefined || query.textQuery !== undefined || query.idPrefix !== undefined || query.references !== undefined || query.referencedBy !== undefined;
	if (order !== undefined && (ordersOwn || query.sortBy !== undefined || query.sortOrder !== undefined)) return undefined;
	// An id prefix read doesn't take a filter or an offset, so the list applies them to its page.
	if (query.idPrefix !== undefined && (filters !== undefined || skip !== undefined)) return undefined;
	if (query.bound.per === BOUND_PER.type) return filters === undefined && skip === undefined && limit === undefined ? { query: { ...query, ...listOrder(order) } } : undefined;
	if ((filters !== undefined || skip !== undefined || limit !== undefined) && query.offset !== undefined) return undefined;
	// A filter over a stated page narrows that page, which a store's filter over every row doesn't read.
	if (filters !== undefined && bound === QUERY_BOUND.stated) return undefined;
	// A stated page holds the rows from the list's offset to its own end; a ceiling holds the list's limit to its own.
	const paged = bound === QUERY_BOUND.stated ? Math.min(ceiling, query.bound.limit - (skip === undefined ? 0 : skip)) : ceiling;
	if (paged < 1) return undefined;
	// A list's filter narrows the read's expression, each a conjunct of it; a comparison of text doesn't compile, so the list applies it.
	const conjuncts = (filters === undefined ? [] : filters).map(conditionExpression);
	if (conjuncts.some((conjunct) => conjunct === undefined)) return undefined;
	const written = [...(query.expression === undefined ? [] : [query.expression]), ...conjuncts.flatMap((conjunct) => (conjunct === undefined ? [] : [manchesterOf(conjunct)]))];
	const narrowed = filters === undefined ? {} : { expression: written.map((text) => `(${text})`).join(` ${KEYWORD.and} `) };
	return { query: { ...query, ...narrowed, ...listOrder(order), ...(skip === undefined ? {} : { offset: skip }), bound: pageBound(paged) } };
}
