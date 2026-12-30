/**
 * The list a step's products hold. A domain whose products hold a list declares the array field that is its list, the field
 * of each item that states its time for a list of records, and the companion fields that narrow with the items (`listOf`).
 * Its products state how many items the list has and whether that count is a floor (`CountedFields`). A list combinator
 * applies a listing to the list of the step its statement ends with, and dispatch reads that step's declaration from its
 * products domain.
 */
import * as z from "zod";
import { CountedSchema } from "./hypermedia.js";
import { compareByOrder, satisfies, type TSearchCondition } from "../steps/domains/quad-types.js";
import { FILTER_OPERATORS } from "../steps/domains/filter-operators.js";
import { CONCEPT_OPERATOR, EXPR, notComparison, WHOSE_OPERATOR, whoseComparison } from "../steps/domains/statement-ast.js";
import { VERIFICATION_TIME, VERIFICATION_TIME_TERM } from "../steps/domains/names.js";
import { actionList } from "./actions.js";
import type { TFeatureStep } from "../steps/domains/stepper.js";
import { namesOf, referencedName } from "../records/domains/unit.js";
import { VERDICT } from "./protocol.js";

/** An item of a list. */
export type TListItem = Record<string, unknown>;

/** Returns a companion field's value for the items a combinator kept, from the products that held the whole list and the texts the
 *  list was matched against. */
type TNarrowing = (items: readonly TListItem[], products: Readonly<Record<string, unknown>>, matched: readonly string[]) => unknown;

/** Which array field of a domain's products is its list, the field of each item that states its time, for a list of records,
 *  and how each companion field narrows to the items a combinator keeps. */
export type TListDeclaration = Readonly<{ items: string; fields?: readonly string[]; time?: string; narrows?: Readonly<Partial<Record<string, TNarrowing>>> }>;

/** The fields the items of the array field `items` of `schema` declare, or undefined where the schema doesn't state an item shape. */
const itemFieldsOf = (schema: z.ZodType, items: string): string[] | undefined => {
	const list = schema instanceof z.ZodObject ? schema.shape[items] : undefined;
	const item = list instanceof z.ZodArray ? list.element : undefined;
	return item instanceof z.ZodObject && item.def.catchall === undefined ? Object.keys(item.shape) : undefined;
};

/** Declares the list a domain's products hold: the array field of the schema that is the list, the fields its items declare where the
 *  schema states them, and, where they apply, the field of each item that states its time and the companion fields that narrow with the items. */
export const listOf = <S extends z.ZodType<Record<string, unknown>>>(
	schema: S,
	items: keyof z.infer<S> & string,
	more?: { time?: string; narrows?: Partial<Record<keyof z.infer<S> & string, TNarrowing>> },
): TListDeclaration => {
	const fields = itemFieldsOf(schema, items);
	return { items, ...(fields === undefined ? {} : { fields }), ...more };
};

/** The entries of a record whose keys are in `kept`. A companion field keyed by its items' ids narrows with it. */
export const keptEntries = <T>(record: Record<string, T>, kept: ReadonlySet<string>): Record<string, T> =>
	Object.fromEntries(Object.entries(record).filter(([key]) => kept.has(key)));

/** A list as a listing reads it: its items, how many there are, whether that count is a floor, whether its reader doesn't read every record, so the
 *  list can lack one, and the field of each item that states its time, where its domain declares one. */
export type TList = { items: TListItem[]; total: number; saturated: boolean; partial: boolean; time?: string; fields?: readonly string[]; matched?: readonly string[] };
/** Why a combinator makes no list. It states refuted where it checked the list's count and the count didn't hold. Any other refusal leaves the statement unknown: a combinator
 *  that doesn't apply to the list, or a count that the items the list left out could change. */
export type TListRefusal = { refused: string; verdict?: typeof VERDICT.refuted };
/** What a combinator makes of a list: another list, or why it can't. */
export type TListing = (list: TList) => TList | TListRefusal;
/** The list with only `items` of its items, counted. The count is a floor where the list held fewer items than it counted, since an item it left out could be kept. */
const narrowedTo = (list: TList, items: TListItem[]): TList => ({ ...list, items, total: items.length, saturated: list.saturated || list.items.length < list.total });

/** The filters, order, offset and limit of a list that a read which takes them applies at its source, in place of the listings
 *  that state them, so the count of the whole list stays the source's count. */
export type TListQuery = { filters?: TSearchCondition[]; order?: { field: string; descending: boolean }; skip?: number; limit?: number };

/** The fields a list query's filters and order name. */
export const queriedFields = ({ filters, order }: TListQuery): string[] => [
	...(filters === undefined ? [] : filters.map(({ predicate }) => predicate)),
	...(order === undefined ? [] : [order.field]),
];

/** One combinator's part of a statement's list: its listing, and the query a read applies in its place where it takes one. */
export type TListStage = { listing: TListing; query?: TListQuery };

const ItemsSchema = z.array(z.record(z.string(), z.unknown()));

/** Returns whether any of the texts contains the given text in a case-insensitive comparison. */
function containsText(texts: Array<string | undefined>, text: string): boolean {
	const sought = text.toLowerCase();
	return texts.some((candidate) => candidate !== undefined && candidate.toLowerCase().includes(sought));
}

/** The text of each value an item holds at its top level, apart from its hypermedia markers, whose keys start with an underscore. */
const valueTexts = (item: TListItem): string[] =>
	Object.entries(item).flatMap(([key, value]) => (key.startsWith("_") || (typeof value !== "string" && typeof value !== "number") ? [] : [String(value)]));

/** The items that hold every word of the text, each in one of their values, compared without regard to case: a word added to the text narrows the items. */
export const matchingItems =
	(text: string): TListing =>
	(list) => {
		const words = text.split(/\s+/).filter((word) => word !== "");
		const items = list.items.filter((item) => words.every((word) => containsText(valueTexts(item), word)));
		return { ...narrowedTo(list, items), matched: [...(list.matched ?? []), text] };
	};

/** The count of the list without its items. */
export const countingItems: TListing = (list) => ({ ...list, items: [] });

/** The refusal of a count below 0 for what it counts. */
const negativeCount = (count: number, what: string): { refused: string } => ({ refused: `can't ${what} ${count} items. Give a count of 0 or more` });

/** The first `count` items. The count of the whole list stays. */
export const limitedItems =
	(count: number): TListing =>
	(list) =>
		count < 0 ? negativeCount(count, "limit a list to") : { ...list, items: list.items.slice(0, count) };

/** The items after the first `count`. The count of the whole list stays. */
export const skippedItems =
	(count: number): TListing =>
	(list) =>
		count < 0 ? negativeCount(count, "skip") : { ...list, items: list.items.slice(count) };

/** The items in the order of a field's values, as a graph read orders them: numbers by size and any other value by its text,
 *  with an item that doesn't hold the field first, or last where the order descends. A field the items don't hold is refused,
 *  naming the fields they hold. */
export const orderedItems =
	(field: string, descending: boolean): TListing =>
	(list) => {
		const unheld = unheldField(list, field, "order by");
		if (unheld !== undefined) return unheld;
		return { ...list, items: [...list.items].sort(compareByOrder<TListItem>([{ key: field, order: descending ? "desc" : "asc" }], (key, item) => item[key])) };
	};

/** The items whose time satisfies the operator against the time, counted. A list whose domain doesn't declare a time is
 *  refused with what to state instead, and an item without a time isn't kept. */
/** The refusal of a combinator that bounds by time a list whose domain declares no time field for its items. */
export const timedItemsRefusal = (combinator: string): string =>
	`the list's domain declares no time field for its items, so ${combinator} can't filter it by time. Use ${combinator} on a list of records, such as the rows of a graph query`;

const timedItems =
	(combinator: string, operator: "gte" | "lt", at: Date): TListing =>
	(list) => {
		const { time } = list;
		if (time === undefined) return { refused: timedItemsRefusal(combinator) };
		const items = list.items.filter((item) => satisfies(item[time], { predicate: time, operator, value: at.toISOString() }));
		return narrowedTo(list, items);
	};

/** The records whose time is at or after the time. */
export const sinceItems = (at: Date): TListing => timedItems("since", "gte", at);
/** The records whose time is before the time. */
export const beforeItems = (at: Date): TListing => timedItems("before", "lt", at);

/** The value of a variable an item binds: the item's id, or its text where it doesn't have one. A number is bound as the number, so a statement compares it by its order. */
export const boundValue = (item: TListItem): string | number => (typeof item.id === "string" || typeof item.id === "number" ? item.id : JSON.stringify(item));

/** A step with an item bound to a variable within its statement: the variable holds the item's value, and the statement reads
 *  each of the item's fields as `variable.field`. */
export const boundTo = (step: TFeatureStep, variable: string, item: TListItem): TFeatureStep => ({
	...step,
	runtimeArgs: { ...step.runtimeArgs, [variable]: boundValue(item) },
	boundItems: { ...step.boundItems, [variable]: item },
	bindsWithin: [variable],
});

/** What separates the names of a field path, such as `record.hasBody`, which names a field of the value an item holds. */
const FIELD_PATH = ".";

/** Returns whether an item holds `field`: its own field of that name, or the field a path names. */
const holds = (item: TListItem, field: string): boolean => field in item || heldAt(item, field) !== undefined;

/** Returns the value an item holds at `field`: its own field of that name, or, for a path such as `record.hasBody`, the field `hasBody`
 *  of the value it holds as `record`. An annotation list's items state their record as `record`. */
const heldAt = (item: TListItem, field: string): unknown =>
	field in item
		? item[field]
		: field.split(FIELD_PATH).reduce<unknown>((held, name) => (typeof held === "object" && held !== null && name in held ? (held as TListItem)[name] : undefined), item);

/** The values a field's value compares by: each value of a field that holds several, and the id and the typed CURIE of the record a
 *  reference names, as a store's read compares an edge by either. */
const comparedValues = (held: unknown): unknown[] =>
	(Array.isArray(held) ? held : [held]).flatMap((one) => {
		const named = referencedName(one);
		return named === undefined ? [one] : namesOf(named);
	});

/** The refusal of a field the list's domain doesn't declare for its items, which names the fields it declares. */
export const undeclaredFieldRefusal = (field: string, combinator: string, declared: readonly string[]): string =>
	`the list's items have no field ${field}. Use ${combinator} with one of the fields they declare: ${declared.join(", ")}`;

/** The refusal of a field that no item of the list holds, which names the fields the items hold. */
export const unheldFieldRefusal = (field: string, combinator: string, held: readonly string[]): string =>
	`the list's items have no field ${field}. Use ${combinator} with one of the fields they have: ${held.join(", ")}`;

/** The refusal of a field the list's items don't hold, naming the fields they hold, where the list holds an item. Where the list's
 *  domain declares its items' fields, the field is the first of a field path they declare, whether or not the list holds an item. */
const unheldField = (list: TList, field: string, combinator: string): { refused: string } | undefined =>
	list.fields !== undefined
		? list.fields.includes(field.split(FIELD_PATH)[0] ?? field)
			? undefined
			: { refused: undeclaredFieldRefusal(field, combinator, list.fields) }
		: list.items.length > 0 && !list.items.some((item) => holds(item, field))
			? { refused: unheldFieldRefusal(field, combinator, [...new Set(list.items.flatMap(Object.keys))].sort()) }
			: undefined;

/** The value a comparison names as whoever calls the step, written bare: `is the caller`. */
export const CALLER_TERM = "the caller";
/** The refusal of a filter by the time of verification: a filter leaves an item out or keeps it, so it can't state that a period hasn't ended yet. */
export const FILTERED_BY_TIME_REFUSAL = `\`whose\` doesn't compare with ${VERIFICATION_TIME_TERM}, since a filter can't state that a period hasn't ended yet. Compare each item, as in \`every x in period is variable x.endTime is less than ${VERIFICATION_TIME_TERM}\``;
/** A field's comparison with a value: the store's operator and the value. */
const FieldComparisonSchema = z.object({
	operator: z.enum(FILTER_OPERATORS),
	value: z.string(),
	values: z.array(z.string()).optional(),
	/** Set where the comparison names whoever calls the step, whose principal the step reads as it runs (`callerComparison`). */
	caller: z.literal(true).optional(),
	/** Set where the comparison names a concept, which the step expands as it runs to the concepts that fall under it (`conceptComparison`). */
	concept: z.literal(true).optional(),
});
export type TFieldComparison = z.infer<typeof FieldComparisonSchema>;
/** Reads a comparison as a line states it, such as `is more than 3` or `matches "Ada"`, through the comparison of its statement into the
 *  store's operator and value. A comparison that names a concept compares by the store's `in`. */
export const fieldComparisonSchema = z.preprocess((written, ctx) => {
	if (typeof written !== "string") return written;
	const compared = whoseComparison(written);
	if (compared === undefined) {
		ctx.addIssue({ code: "custom", message: notComparison(written) });
		return written;
	}
	const { operator, value } = compared;
	if (value.kind === EXPR.term && VERIFICATION_TIME.test(value.text)) {
		ctx.addIssue({ code: "custom", message: FILTERED_BY_TIME_REFUSAL });
		return written;
	}
	if (operator === WHOSE_OPERATOR.is && value.kind === EXPR.term && value.text === CALLER_TERM) return { operator, value: "", caller: true };
	// U-DECISION (reactions-and-tags step 6): `falls under` names one concept, which compares as itself until the step expands it.
	if (operator === CONCEPT_OPERATOR) return { operator: WHOSE_OPERATOR["is one of"], value: value.text, values: [value.text], concept: true };
	return operator === WHOSE_OPERATOR["is one of"] ? { operator, value: value.text, values: actionList(value.text) } : { operator, value: value.text };
}, FieldComparisonSchema);

/** The query of a comparison a store's read compares as `whose` does: each but matches, which `whose` compares without regard to case,
 *  and a comparison of a field path, which `whose` reads from the items. */
export const whoseQuery = (field: string, { operator, value, values }: TFieldComparison): TListQuery =>
	operator === WHOSE_OPERATOR.matches || field.includes(FIELD_PATH) ? {} : { filters: [{ predicate: field, operator, value, ...(values === undefined ? {} : { values }) }] };

/** Returns `comparison` with the caller it names as `principal`, the principal to whom the store attributes a write by the caller. For a caller
 *  that didn't prove a key, the comparison states the empty id, which a record's schema refuses, so it keeps an empty list. A
 *  comparison that names a value states it as written. */
export const callerComparison = (comparison: TFieldComparison, principal: string | undefined): TFieldComparison =>
	comparison.caller === true ? { operator: comparison.operator, value: principal === undefined ? "" : principal } : comparison;

/** The items whose value of a field compares with the value as the comparison states, counted. */
export const whoseItems =
	(field: string, { operator, value, values }: TFieldComparison): TListing =>
	(list) => {
		const unheld = unheldField(list, field, "compare");
		if (unheld !== undefined) return unheld;
		const kept = (held: unknown) =>
			operator === WHOSE_OPERATOR.matches
				? held !== undefined && held !== null && containsText([String(held)], value)
				: satisfies(held, { predicate: field, operator, value, ...(values === undefined ? {} : { values }) });
		const items = list.items.filter((item) => comparedValues(heldAt(item, field)).some(kept));
		return narrowedTo(list, items);
	};

/** The first `count` items of each value of a field, counted, so `at least 2, limited to 1 per "subject", …` holds over two subjects and not over two records of one. */
export const perFieldItems =
	(count: number, field: string): TListing =>
	(list) => {
		if (count < 0) return negativeCount(count, "limit each value to");
		const unheld = unheldField(list, field, "limit by");
		if (unheld !== undefined) return unheld;
		const kept = new Map<string, number>();
		const items = list.items.filter((item) => {
			const value = JSON.stringify(comparedValues(item[field]));
			const held = kept.get(value);
			const now = held === undefined ? 1 : held + 1;
			kept.set(value, now);
			return now <= count;
		});
		return narrowedTo(list, items);
	};

/** The refusal of a list that holds `total` items where a statement states exactly `count`. */
export const listCountRefusal = (total: number, count: number): string => `the list has ${total} items, not exactly ${count}`;

/** Whether a list holds its total or more: its count is a floor, or its reader doesn't read every record. */
const holdsOrMore = ({ saturated, partial }: TList): boolean => saturated || partial;

/** The list unchanged where it holds exactly `count` items, and otherwise why it doesn't. A count that is a floor states a
 *  count of at least that many, so it isn't exact. */
export const exactlyItems =
	(count: number): TListing =>
	(list) => {
		if (holdsOrMore(list))
			return {
				refused: `the list has ${list.total} or more items, so it can't be checked for exactly ${count}. Check for at least ${count} instead`,
				...(list.total > count ? { verdict: VERDICT.refuted } : {}),
			};
		return list.total === count ? list : { refused: listCountRefusal(list.total, count), verdict: VERDICT.refuted };
	};

/** The list unchanged where it holds at least `count` items, and otherwise how many it holds. A count that is a floor below `count` leaves unknown whether the list holds
 *  that many, so `not that at least 1, …` doesn't prove that a list whose read left records out holds none. */
export const atLeastItems =
	(count: number): TListing =>
	(list) =>
		list.total >= count
			? list
			: holdsOrMore(list)
				? { refused: `the list has ${list.total} or more items, so it can't be checked for at least ${count}` }
				: { refused: `the list has ${list.total} items, fewer than ${count}`, verdict: VERDICT.refuted };

/** The query that states `query` and then the stage's query. Returns undefined where the stage doesn't have a query, or
 *  where it orders a list whose order, offset or limit `query` already states. */
function joinedQuery(query: TListQuery, { query: next }: TListStage, pushesFilters: boolean): TListQuery | undefined {
	if (next === undefined) return undefined;
	// A filter narrows the whole list, so it joins a query that doesn't yet page it.
	if (next.filters !== undefined)
		return !pushesFilters
			? undefined
			: query.skip === undefined && query.limit === undefined
				? { ...query, filters: query.filters === undefined ? next.filters : [...query.filters, ...next.filters] }
				: undefined;
	if (next.order !== undefined) return Object.keys(query).length === 0 ? { order: next.order } : undefined;
	if (next.skip !== undefined)
		return { ...query, skip: query.skip === undefined ? next.skip : query.skip + next.skip, ...(query.limit === undefined ? {} : { limit: Math.max(query.limit - next.skip, 0) }) };
	if (next.limit !== undefined) return { ...query, limit: query.limit === undefined ? next.limit : Math.min(query.limit, next.limit) };
	return undefined;
}

/** Each query a read may take in place of the first of `stages`, the longest first, with how many stages it states. A list whose items
 *  declare their fields compares them itself, since a store's filter names its stored fields, so its filters don't join a query. */
export function listQueries(stages: readonly TListStage[], pushesFilters = true): { query: TListQuery; stated: number }[] {
	const queries: { query: TListQuery; stated: number }[] = [];
	let query: TListQuery = {};
	for (const stage of stages) {
		const joined = joinedQuery(query, stage, pushesFilters);
		if (joined === undefined) break;
		query = joined;
		queries.unshift({ query, stated: queries.length + 1 });
	}
	return queries;
}

/** Returns the list the stages make of a list, in order, or the refusal of the first stage that refuses. */
export const listed = (list: TList, stages: readonly TListStage[]): TList | TListRefusal =>
	stages.reduce<TList | TListRefusal>((held, { listing }) => ("refused" in held ? held : listing(held)), list);

/** Returns products with the list the stages made of the list they hold, in order, and each companion field narrowed to the
 *  items kept, or why they can't: products that don't hold the counted list their domain declares, or a stage that refuses. */
export function listedProducts(
	products: Record<string, unknown>,
	declared: TListDeclaration,
	stages: readonly TListStage[],
	partial: boolean,
): { products: Record<string, unknown> } | TListRefusal {
	const { items: field, fields, time, narrows } = declared;
	const items = ItemsSchema.safeParse(products[field]);
	const counted = CountedSchema.safeParse(products);
	if (!items.success || !counted.success)
		return { refused: `the step's products are missing the counted list ${field} that their domain declares, so the step returned products that don't fit its domain` };
	const list = listed({ items: items.data, ...counted.data, partial, ...(time === undefined ? {} : { time }), ...(fields === undefined ? {} : { fields }) }, stages);
	if ("refused" in list) return list;
	const kept = list.items;
	const companions = (narrows === undefined ? [] : Object.entries(narrows)).flatMap(([companion, narrow]) =>
		narrow === undefined ? [] : [[companion, narrow(kept, products, list.matched ?? [])]],
	);
	return { products: { ...products, ...Object.fromEntries(companions), [field]: kept, total: list.total, saturated: list.saturated } };
}
