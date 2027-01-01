/**
 * The page's reads of actuality's records, each routed to the site or the device (CA4F4): the graph query, a record with
 * its edges, the edges that reach a record, a type's select values, and a span's shape. A read calls the site, and where
 * the site doesn't respond, reads the graph the page holds through the function by which the site reads its own store. A
 * site's refusal is what it returns, a record it doesn't hold among them. The page reads what it holds only of a type the
 * catalog declares, and otherwise the site's failure is what the read throws.
 */
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { counted, MAX_PAGE_ROWS } from "@haibun/core/lib/domains/hypermedia.js";
import * as z from "zod";
import {
	DensityQuerySchema,
	DensityResultSchema,
	GraphQueryResultSchema,
	GraphQuerySchema,
	IncomingEdgesSchema,
	type TRecordQueryFields,
	pageBound,
	recordFieldsOf,
	type TPageBound,
	type TDensityRequest,
	type TDensityResult,
	type TGraphQueryResult,
	type TIncomingEdges,
	type TReachingWindow,
	type TOnlyRecords,
} from "@haibun/core/lib/quad-types.js";
import type { TCachedGraph } from "../client-cache/ports.js";
import { AccessQuery, ceilingFor, type AccessQueryLevel } from "@haibun/core/lib/domains/access-levels.js";
import { incomingEdges as incomingEdgesHeld, recordWithEdges } from "@haibun/core/lib/records/pipelines/record-reads.js";
import { selectedRecords, type TSelectionCompiled } from "@haibun/core/lib/records/pipelines/selected-records.js";
import { parseClassExpression } from "@haibun/core/lib/records/derivations/class-expression.js";
import { heldMembers, membersNamed } from "@haibun/core/lib/records/derivations/held-members.js";
import type { TTimeWindow } from "@haibun/core/lib/records/domains/time-window.js";
import { heldIdOf } from "@haibun/core/lib/records/derivations/record-iri.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { isServerUnreachable } from "@haibun/core/lib/rpc-wire.js";
import { LIMITED_TO_METHOD, SKIPPING_METHOD } from "@haibun/core/lib/step-discovery.js";
import * as Steps from "../derivations/steps.js";
import { edgeOptions, SUB_SEARCH_BOUND, type PageCatalog, type TSelectOption } from "../derivations/catalog.js";
import { manchesterOf, type TClassExpression } from "@haibun/core/lib/records/domains/class-expression.js";
import type { TCompiledExpression } from "@haibun/core/lib/records/derivations/compiled-expression.js";
import { filterableOf, type TReadDeclarations } from "@haibun/core/lib/records/derivations/read-records.js";
import { atLevel, reads } from "../domains/links.js";
import type { TStepList } from "../machines/registry.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import type { TConduit } from "../ports.js";
import {
	IndividualWithEdgesSchema,
	CORRECTED_FIELD,
	STALE_FIELD,
	STALENESS_UNREAD,
	DERIVATION_UNREAD,
	MODEL_DERIVED_FIELD,
	type TCorrectionRead,
	type TModelDerivation,
	type TTaskStatesOfRead,
	type TIndividualWithEdges,
	type TStaleness,
	RECORD_READ,
} from "@haibun/core/lib/records/domains/individual-with-edges.js";

/** What a read reads: whether the page reads the site, actuality's steps, the conduit, the catalog, and the graph the page
 *  holds with the declarations that graph reads each type by. A page that carries a record of actuality, or reads another
 *  actuality's records, reads only what it holds. */
export type TReadScope = {
	readsSite: boolean;
	steps: () => Promise<TStepList>;
	conduit: () => TConduit;
	catalog: () => PageCatalog;
	held: () => TCachedGraph;
	declarations: () => TReadDeclarations;
	compiler: () => Promise<typeof import("@haibun/core/lib/records/derivations/compiled-expression.js")>;
};

/** The step by which a site offers a type's select values. */
const SELECT_VALUES_STEP = "getSelectValues";

/** The option a site offers for one sub-search field: its value, and the label it is chosen by, which is its own text for a
 *  property and the record's display name for an edge. */
const SelectValueSchema = z.object({ value: z.string(), label: z.string() });
const SelectValuesSchema = z.object({ values: z.record(z.string(), z.array(SelectValueSchema)) });
/** The products of the reads a page renders as representations. Each keeps the hypermedia fields its step adds, such as `_links`
 *  and `_type`, beside the fields its schema checks. */
const PRODUCTS_OF = { rows: GraphQueryResultSchema.loose(), individual: IndividualWithEdgesSchema.loose(), incoming: IncomingEdgesSchema.loose() } as const;

/** Returns what the site returns through `ask`, and where the site doesn't respond, what the page holds through `held`.
 *  `held` returns undefined where the page doesn't hold the records, and the site's failure is then thrown. */
async function askElseHeld<T>(scope: TReadScope, ask: (list: TStepList) => Promise<T>, held: () => Promise<T | undefined>): Promise<T> {
	let failure: unknown = new Error("this page doesn't hold that record of the actuality it reads");
	if (scope.readsSite) {
		try {
			return await ask(await scope.steps());
		} catch (err) {
			if (!isServerUnreachable(err)) throw err;
			failure = err;
		}
	}
	const own = await held();
	if (own === undefined) throw failure;
	return own;
}

/** The staleness of a record the page reads from its held copy, which doesn't run the read as the instance that staleness takes. */
const HELD_STALENESS: TStaleness = { unread: STALENESS_UNREAD.heldCopy };
/** The held correction of a record the page reads from its held copy, which doesn't read the assertions as the instance either. */
const HELD_CORRECTION: TCorrectionRead = { unread: STALENESS_UNREAD.heldCopy };
/** Whether a model took part in a record the page reads from its held copy, which doesn't read the record's influences. */
const HELD_DERIVATION: TModelDerivation = { verdict: VERDICT.unknown, unread: DERIVATION_UNREAD.heldCopy };
/** A held copy's task states, which the page doesn't read. */
const HELD_TASK_STATES: TTaskStatesOfRead = { unread: STALENESS_UNREAD.heldCopy };

/** `page`, rows the page read from its held copy, each stating that the read didn't read its staleness, and where the query states
 *  `corrections` or `derivations`, that it didn't read its held correction or whether a model took part in it. */
const heldRows = (page: TGraphQueryResult, { corrections, derivations }: Pick<TPageQuery, "corrections" | "derivations">): TGraphQueryResult => ({
	...page,
	vertices: page.vertices.map((vertex) => ({
		...vertex,
		[STALE_FIELD]: HELD_STALENESS,
		...(corrections === true ? { [CORRECTED_FIELD]: HELD_CORRECTION } : {}),
		...(derivations === true ? { [MODEL_DERIVED_FIELD]: HELD_DERIVATION } : {}),
	})),
});

/** Whether the catalog declares the type `label`, whose records the page reads where the site doesn't respond. */
const declares = (scope: TReadScope, label: string): boolean => scope.catalog().type(label) !== undefined;

/** A count as the page states it: a count whose expression the page builds as its parts. */
export type TPageDensity = Omit<TDensityRequest, "expression"> & { expression?: TClassExpression | string };

/** A read as the page states it: a record query whose expression the page builds as its parts, or a reader typed as text. */
export type TPageQuery = Omit<TRecordQueryFields, "expression"> & { bound: TPageBound; expression?: TClassExpression | string };
/** A page query that states its window's first row, so each later window reads from it. The read states the level and the window of time it is made at. */
export type TWindowQuery = Omit<TPageQuery, "accessLevel" | "window"> & { offset: number };

/** Returns an expression, as the page built it or a reader typed it, as its parts. */
const partsOf = (expression: TClassExpression | string): TClassExpression => (typeof expression === "string" ? parseClassExpression(expression) : expression);

/** Returns an expression as the site reads it, in Manchester syntax. */
const writtenFor = (expression: TClassExpression | string): string => (typeof expression === "string" ? expression : manchesterOf(expression));

/** The fields of each type, its properties and its edges, by the relation that classifies each, as the catalog declares them. */
const relsIn =
	(catalog: PageCatalog) =>
	(label: string): Readonly<Record<string, string>> =>
		catalog.type(label)?.fields ?? {};

/** What the graph the page holds reads by an expression: the type, the filters its index runs, the members its facts state of the part that
 *  the index doesn't compare, and what the index ran. */
type THeldNarrowing = Pick<TCompiledExpression, "label" | "filters" | "ran"> & { named?: string[] };

/** Returns what the graph the page holds reads by `expression` within `label`, compiled by the fields its index compares, as the site
 *  compiles it. The facts the graph holds state the members of the part the site's reasoner reads. The page reads this graph only where the
 *  site doesn't respond, so the compiler loads on that path. Throws the refusal of a part the facts don't state. */
async function heldNarrowing(scope: TReadScope, expression: TClassExpression | string, stated: string | undefined, named?: readonly string[]): Promise<THeldNarrowing> {
	const { compiledExpression, unlabelledEntailmentRefusal } = await scope.compiler();
	const { label, filters, entailed, ran } = compiledExpression(partsOf(expression), stated, filterableOf(scope.declarations()));
	if (entailed === undefined) return { label, filters, ran };
	if (label === undefined) throw new Error(unlabelledEntailmentRefusal(manchesterOf(entailed)));
	const { reasoner: _site, ...index } = ran;
	return { label, filters, named: membersNamed(heldMembers(entailed, label, await scope.held().all(), relsIn(scope.catalog())), named), ran: index };
}

/** Reads the rows `query` names from the site, as `rows` reads them. */
const siteRows = <S extends z.ZodType>(scope: TReadScope, list: TStepList, query: { label?: string | undefined }, rows: S, signal?: AbortSignal): Promise<z.output<S>> =>
	scope.conduit().follow(reads(Steps.methodOf(list, "graphQuery"), { query }), `query: ${query.label === undefined ? "(any)" : query.label}`, rows, signal);

/** Returns the records that `query` names of those the site holds, each as `record` reads it. The graph the page holds isn't read, since it may lack a record
 *  the site holds, and holds a long value cut. */
export async function rowsOnSite<T>(scope: TReadScope, query: Omit<TPageQuery, "expression">, record: z.ZodType<T>, signal?: AbortSignal): Promise<T[]> {
	return (await siteRows(scope, await scope.steps(), query, GraphQueryResultSchema.extend({ vertices: z.array(record) }), signal)).vertices;
}

/** Returns every record of the type `label` that the site holds and the caller reads (`rowsOnSite`). */
export const recordsOnSite = <T>(scope: TReadScope, label: string, record: z.ZodType<T>, signal?: AbortSignal): Promise<T[]> =>
	rowsOnSite(scope, { label, accessLevel: AccessQuery.all, bound: pageBound(MAX_PAGE_ROWS) }, record, signal);

/** Returns the rows a graph query names. The site reads its expression in Manchester syntax. The graph the page holds reads an
 *  expression whose parts its index runs, and refuses one with a part the reasoner entails. */
export function queryGraph(scope: TReadScope, query: TPageQuery, signal?: AbortSignal): Promise<TGraphQueryResult> {
	const { expression, ...stated } = query;
	const { label } = stated;
	return askElseHeld(
		scope,
		(list) => {
			const read = expression === undefined ? stated : { ...stated, expression: writtenFor(expression) };
			return siteRows(scope, list, read, PRODUCTS_OF.rows, signal);
		},
		async () => {
			if (label !== undefined && !declares(scope, label)) return undefined;
			const { ran, ...narrowed }: Partial<THeldNarrowing> = expression === undefined ? {} : await heldNarrowing(scope, expression, label, stated.named);
			if (narrowed.named?.length === 0) return { vertices: [], ...counted(0), ran };
			const parsed = GraphQuerySchema.safeParse({ ...stated, label, ...narrowed });
			if (!parsed.success || parsed.data.label === undefined) return undefined;
			return { ...heldRows(await scope.held().readRecords(parsed.data), stated), ...(ran === undefined ? {} : { ran }) };
		},
	);
}

/** Returns the ids of the records of each type `queries` states a class expression of, those `window` holds where the read has one, read from the graph the page holds as the site's
 *  clustered read selects them (`heldNarrowing`). Throws the refusal of an expression the held graph doesn't read, such as a class other than
 *  the type, and of a query that selects more records than a page holds, each naming the query's field. */
export function heldSelectedRecords(
	scope: TReadScope,
	{ accessLevel, window, queries }: { accessLevel: AccessQueryLevel; window: TTimeWindow | undefined; queries: Readonly<Record<string, string>> },
): Promise<TOnlyRecords> {
	const compile = async (label: string, expression: string): Promise<TSelectionCompiled> => {
		try {
			const { ran: _index, ...narrowed } = await heldNarrowing(scope, expression, label);
			if (narrowed.named?.length === 0) return { none: true };
			return { query: GraphQuerySchema.parse({ ...narrowed, accessLevel, window, bound: pageBound(MAX_PAGE_ROWS) }) };
		} catch (err) {
			return { refused: errorDetail(err) };
		}
	};
	return selectedRecords(compile, scope.held(), heldIdOf, queries);
}

/** Reads a record with its edges from the site alone, as a reader limited to `accessLevel` reads it. */
const individualOn = (scope: TReadScope, list: TStepList, label: string, id: string, accessLevel: AccessQueryLevel, signal?: AbortSignal) =>
	scope.conduit().follow(atLevel(reads(Steps.methodOf(list, RECORD_READ), { label, id }), accessLevel), `read ${label}:${id}`, PRODUCTS_OF.individual, signal);

/** Returns a record with its edges as the site holds it. The graph the page holds isn't read, for the reason `rowsOnSite` states. */
export const recordOnSite = async (scope: TReadScope, { label, id }: TRecordName): Promise<TIndividualWithEdges> =>
	individualOn(scope, await scope.steps(), label, id, AccessQuery.all);

/** Returns a record with its edges as a reader limited to `accessLevel` reads it, which the call states where it is narrower than every level its
 *  reader reads. The record is named and not selected, so a record of another level within the limit is read. */
export const readIndividual = (scope: TReadScope, label: string, id: string, accessLevel: AccessQueryLevel, signal?: AbortSignal): Promise<TIndividualWithEdges> =>
	askElseHeld(
		scope,
		(list) => individualOn(scope, list, label, id, accessLevel, signal),
		async () => {
			const held = await recordWithEdges(scope.held().within(ceilingFor(accessLevel)), label, id, AccessQuery.all);
			return held === undefined ? undefined : { ...held, stale: HELD_STALENESS, corrected: HELD_CORRECTION, modelDerived: HELD_DERIVATION, taskStates: HELD_TASK_STATES };
		},
	);

/** The step that reads the edges that reach a record. */
export const INCOMING_READ = "getIncomingEdges";
/** Whether the page can read the edges that reach a record: the site it reads offers the step to this caller, or the page reads the graph it holds. */
export const readsIncoming = async (scope: TReadScope): Promise<boolean> => !scope.readsSite || Steps.mayCallNamed(await scope.steps(), INCOMING_READ);

/** Returns the edges that reach a record, in `window`. The page reads the window before it reads a record, so a hub reads a
 *  window of its edges rather than each of them. */
export const incomingEdges = (
	scope: TReadScope,
	label: string,
	id: string,
	accessLevel: AccessQueryLevel,
	window: TReachingWindow,
	signal?: AbortSignal,
): Promise<TIncomingEdges> =>
	askElseHeld(
		scope,
		(list) => {
			const read = { method: Steps.methodOf(list, INCOMING_READ), params: { label, id } };
			const windowed = { count: window.bound.limit, statement: { method: SKIPPING_METHOD, params: { count: window.offset, statement: read } } };
			return scope.conduit().follow(atLevel(reads(LIMITED_TO_METHOD, windowed), accessLevel), `what points at ${label}:${id}`, PRODUCTS_OF.incoming, signal);
		},
		async () => (declares(scope, label) ? await incomingEdgesHeld(scope.held().within(ceilingFor(accessLevel)), label, id, window, AccessQuery.all) : undefined),
	);

/** Returns the options each of a type's sub-search fields offers: what the site returns, and where the site doesn't respond,
 *  the values the field holds in the graph the page holds. A field that reaches another type's records offers those records,
 *  each labelled by its display name; a field whose options are more than `SUB_SEARCH_BOUND` offers no sub-search at all. A
 *  site whose steps don't offer the values offers a dropdown without values, and the reader types the value. */
export const selectValuesFor = (scope: TReadScope, label: string): Promise<Record<string, TSelectOption[]>> =>
	askElseHeld(
		scope,
		async (list) => {
			if (!Steps.mayCallNamed(list, SELECT_VALUES_STEP)) return {};
			return (await scope.conduit().follow(reads(Steps.methodOf(list, SELECT_VALUES_STEP), { label }), `select values for ${label}`, SelectValuesSchema)).values;
		},
		async () => {
			if (!declares(scope, label)) return undefined;
			const found = scope.catalog();
			const reached = found.subSearchRanges(label);
			const values: Record<string, TSelectOption[]> = {};
			for (const field of found.categoryFieldsOf(label)) {
				const range = reached[field];
				if (range === undefined) {
					const held = found.type(label)?.declared.enums[field] ?? (await scope.held().distinctPropertyValues(label, field)).values;
					if (held.length <= SUB_SEARCH_BOUND) values[field] = held.map((value) => ({ value, label: value }));
					continue;
				}
				const page = await scope.held().readRecords({ label: range.range, accessLevel: AccessQuery.all, bound: pageBound(SUB_SEARCH_BOUND + 1) });
				const options = edgeOptions(
					range,
					page.vertices.map((vertex) => recordFieldsOf(vertex)),
				);
				if (options !== undefined && options.length > 0) values[field] = options;
			}
			return values;
		},
	);

/** Returns how many records of a type fall in each group, in each division of a span where the count states one. The site counts
 *  over the whole of actuality it holds, and a page without a site counts over what it has read. */
export function densityOf(scope: TReadScope, query: TPageDensity): Promise<TDensityResult> {
	const { expression, ...stated } = query;
	return askElseHeld(
		scope,
		(list) => {
			const count = expression === undefined ? stated : { ...stated, expression: writtenFor(expression) };
			return scope.conduit().follow(reads(Steps.methodOf(list, "density"), { query: count }), `the shape of ${query.label}`, DensityResultSchema);
		},
		async () => {
			if (!declares(scope, query.label)) return undefined;
			const reader = "a count of the graph the page holds";
			const compiled = expression === undefined ? undefined : (await scope.compiler()).indexCompiled(partsOf(expression), query.label, filterableOf(scope.declarations()), reader);
			return await scope.held().density(DensityQuerySchema.parse({ ...stated, filters: compiled?.filters }));
		},
	);
}
