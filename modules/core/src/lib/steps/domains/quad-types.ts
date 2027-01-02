/**
 * The quad and the reads of records: a quad's shape and the pattern that matches it, the graph query, the density query,
 * and the pages and samples a store returns. A quad carries properties, as a property-graph store's vertex carries them,
 * so a store with an engine writes a quad's properties as they are.
 */
import type { TWrittenByEngine } from "../../domains/domain-topology.js";
import { MEDIA_TYPE } from "../../domains/media-types.js";
import * as z from "zod";
import type { TListQuery } from "../../domains/lists.js";
import { readAction, widening } from "../../domains/actions.js";
import { Access, AccessLevelSchema, AccessQueryLevelSchema, broadestOf, LinkRelations, type AccessLevel, type AccessQueryLevel } from "../../domains/resources.js";
import { itemAt } from "../../domains/item-at.js";
import { REFUSAL_CAUSE, RefusalError, REMEDY } from "../../domains/refusal-terms.js";
import { parsedRecord } from "../../domains/json-text.js";
import { COUNT_CEILING, CountedFields, CountedSchema, DEFAULT_SORT_ORDER, MAX_PAGE_ROWS, SORT_ORDER } from "../../domains/hypermedia.js";
import type { TJsonArtifact } from "../../domains/protocol.js";
import { ellipsize } from "../../domains/util.js";
import { curieOf, recordKey, referencedName, type TRecordName } from "../../records/domains/unit.js";
import { holdsList, unwrapToShape } from "../../domains/zod-unwrap.js";
import { uiOnly } from "../../domains/json-schema-of.js";
import { ReadPresentationSchema } from "./card-projection.js";
import { TimeWindowSchema, type TTimeWindow } from "../../records/domains/time-window.js";
import { SPATIAL_CELL_FIELD } from "../../domains/query-surface.js";
import { FILTER_OPERATORS } from "./filter-operators.js";

/**
 * The named graph of the variables actuality holds. The quad store reads it here, so it doesn't import feature-variables.
 */
export const SHARED_GRAPH = "variables";

// --- Graph query schema (core domain, used by any graph/quad query UI) ---

export const DOMAIN_GRAPH_QUERY = "graph-query";

/** Maximum geohash cell precision derived for stored positions (sub-centimetre). */
export const MAX_CELL_PRECISION = 12;
/** Maximum number of whole-cell prefixes allowed in a single `startsWith` condition. */
export const MAX_BOX_CELLS = 64;

/** Store filter operators, extending the statement comparison set with `outside` for wrapping geographic longitude ranges. */
export const STORE_FILTER_OPERATORS = [...FILTER_OPERATORS, "outside"] as const;

export const SearchConditionSchema = z
	.object({
		predicate: z.string().min(1),
		operator: z.enum(STORE_FILTER_OPERATORS),
		value: z.string(),
		value2: z.string().optional(),
		/** The values of an `in` or multi-prefix `startsWith` condition: the field holds or starts with any one of them. */
		values: z.array(z.string()).optional(),
		/** The relations beneath the relation `predicate` (`rdfs:subPropertyOf`) that the condition compares as well: a link of one of them is a link of
		 *  `predicate`, so a record that states either satisfies it. A condition without them compares the relation `predicate` alone. */
		beneath: z.array(z.string().min(1)).min(1).optional(),
	})
	.strict()
	.superRefine((condition, ctx) => {
		if ((condition.operator === "between" || condition.operator === "outside") && condition.value2 === undefined) {
			ctx.addIssue({ code: "custom", path: ["value2"], message: `${condition.operator} requires both value and value2` });
			return;
		}
		if (condition.operator !== "startsWith") return;
		const prefixes = condition.values ?? [condition.value];
		if (prefixes.length > MAX_BOX_CELLS) {
			ctx.addIssue({ code: "custom", path: ["values"], message: `startsWith accepts at most ${MAX_BOX_CELLS} prefixes, received ${prefixes.length}` });
		}
		if (condition.predicate === SPATIAL_CELL_FIELD) {
			for (let index = 0; index < prefixes.length; index += 1) {
				const prefix = prefixes[index];
				if (prefix !== undefined && (prefix.length === 0 || prefix.length > MAX_CELL_PRECISION)) {
					ctx.addIssue({
						code: "custom",
						path: condition.values === undefined ? ["value"] : ["values", index],
						message: `${SPATIAL_CELL_FIELD} prefix length must be between 1 and ${MAX_CELL_PRECISION}, received ${prefix.length}`,
					});
				}
			}
		}
	});
export type TSearchCondition = z.infer<typeof SearchConditionSchema>;

/** The condition that the field `predicate` holds one of `values`, each stated once. Throws where `values` is empty. */
export const holdsOneOf = (predicate: string, values: readonly string[]): TSearchCondition => ({
	predicate,
	operator: "in",
	value: itemAt(values, 0),
	values: [...new Set(values)],
});

/** The condition that the text field `predicate` starts with any one of `prefixes`, each stated once. Throws where `prefixes` is empty. */
export const startsWithOneOf = (predicate: string, prefixes: readonly string[]): TSearchCondition => ({
	predicate,
	operator: "startsWith",
	value: itemAt(prefixes, 0),
	values: [...new Set(prefixes)],
});

/** How the words of a term combine. `every` reads the records that hold every word of the term, and `any` reads the records
 *  that hold one of its words. A search that narrows a set states `every`, and a question put to a search states `any`. */
export const TERM_WORDS = { every: "every", any: "any" } as const;
export type TTermWords = (typeof TERM_WORDS)[keyof typeof TERM_WORDS];

/** The directions of a page's sort. */
export const SortOrderSchema = z.enum(SORT_ORDER);
type TSortOrder = z.infer<typeof SortOrderSchema>;

/** One record by its type and id. */
const NamedRecordSchema = z.object({ label: z.string(), id: z.string() });
/** The relations a reference read follows. */
const ViaSchema = z.array(z.string()).min(1);
/** One record by its type and id, and the relations a reference read follows from it. A read follows every relation where
 *  `via` is absent. */
const ReachedRecordSchema = NamedRecordSchema.extend({ via: ViaSchema.optional() });

/** The most records whose outgoing edges one `reachedFrom` read follows. A reader of more records reads them in several reads. */
export const MAX_REACHING_RECORDS = 50;
/** The most outgoing edges one `reachedFrom` read follows from its records. A store refuses a read whose records hold more edges
 *  through its relations, so the records it reaches fit one page. */
export const MAX_REACHED_EDGES = MAX_PAGE_ROWS;
/** The most outgoing edges one read states of a record, as a page of records, a page of one record's edges and a graph's sample do. Each states the count of the
 *  record's edges beside those it holds. A read of whole records (`owned`) and a write need every edge, and are refused for a record that holds more than `MAX_REACHED_EDGES`. */
export const OUTGOING_EDGE_LIMIT = 200;

/** Several records by their types and ids, and the relations a read follows from each. A read follows every relation where `via`
 *  is absent. */
const ReachingRecordsSchema = z.object({ records: z.array(NamedRecordSchema).min(1), via: ViaSchema.optional() });
export type TReachingRecords = z.infer<typeof ReachingRecordsSchema>;

/** The bound of a page: from 1 to `MAX_PAGE_ROWS` records, so one rule bounds every read. */
export const PageBoundSchema = z.number().int().min(1).max(MAX_PAGE_ROWS);

/** The parts of a graph query apart from its bound, which a reader that pages a read states as it reads each page. */
export const GraphQueryFieldsSchema = z
	.object({
		label: z.string().optional().describe("The one type to read, such as Note."),
		/** The conditions each record of the page satisfies. A read without conditions reads every record of its type. */
		filters: z.array(SearchConditionSchema).optional(),
		/** The window of time that narrows the read to the records it holds, whatever type each is, beside the read's filters. */
		window: TimeWindowSchema.optional(),
		textQuery: z.string().optional(),
		/** The types a text query without a label reads, or the types an id prefix reads. A text query that doesn't name one reads every
		 *  type the store searches, as a query without a label doesn't name one type. */
		types: z.array(z.string()).optional().describe("The types a textQuery or an idPrefix reads. One type goes in label."),
		/** The start of the ids of the records to read across `types`, each type by the id field it declares, compared as a `startsWith`
		 *  filter compares text: literally and with case. Each type reads its first `ID_PREFIX_REACH` such ids at the read's level, in the
		 *  order of its ids, through its id index. The page ranks them across the types by the length of the id, then the id, then the type,
		 *  so the record whose id it is comes first, and holds the first `bound.limit` of them, up to `MAX_ID_PREFIX_ROWS`. The count states every record whose id
		 *  starts with it, to the ceiling. A read that states it reads one page from its first record, and doesn't state a label, a term,
		 *  a sort, named records, a reference or a filter. */
		idPrefix: z.string().min(1).optional().describe("The start of the records' ids, in place of label."),
		/** How the words of `textQuery` combine. A term that doesn't state it reads the records that hold every word. */
		words: z.enum([TERM_WORDS.every, TERM_WORDS.any]).optional(),
		/** Names the field that orders a page of one type. A page without it takes the type's default sort, or the order of `named` where it names its records. A read that states the order of the records it
		 *  selects (`selfOrderedBy`) doesn't state it. */
		sortBy: z.string().min(1).optional(),
		/** The direction of the sort. A page that doesn't state it sorts descending, the latest first. */
		sortOrder: SortOrderSchema.optional(),
		/** The position of the page's first record. A read that doesn't state an offset reads from the first record. */
		offset: z.number().int().nonnegative().optional(),
		/** The id after which a page of one type starts, in the order of its records' ids, ascending. A reader that reads a type in
		 *  pages states the id of the last record of the page before, so a record written or removed between two pages doesn't move
		 *  another past the reader and isn't read twice, and states the empty id for the first page. A read that states it sorts
		 *  ascending, and doesn't state a sort field, an offset, a bound per type, named records, a term or a reference. */
		after: z.string().optional(),
		/** The ceiling of the count, from 1 to `COUNT_CEILING`. A count stops at `COUNT_CEILING` where the query doesn't state one. */
		countTo: z.number().int().optional(),
		/** The level the read reads at: one level, or `AccessQuery.all` for every level its reader holds. */
		accessLevel: AccessQueryLevelSchema.describe("The records' level, or all."),
		fields: z.array(z.string()).optional(),
		/** When true, the page states the plan of its query. */
		explain: z.boolean().optional(),
		/** When true, the read doesn't count the records past the page, and `total` states the page's length. */
		skipCount: z.boolean().optional(),
		/** The record whose referencing records this query reads, through the relations `via` names or through every relation.
		 *  A term, a label and a label's filters narrow the referencing records. A question that names a party, a type and a
		 *  subject is one read. */
		references: ReachedRecordSchema.optional().describe("The record that the results link to."),
		/** The record whose referenced records this query reads, through the relations `via` names or through every relation. */
		referencedBy: ReachedRecordSchema.optional().describe("The record that links to the results."),
		/** The records whose referenced records this query reads, through the relations `via` names or through every relation, in one
		 *  read. Each returned record lists in `FROM_FIELD` the record and the relation of each edge that reaches it. A read names at
		 *  most `MAX_REACHING_RECORDS` records, and a store refuses records that hold more than `MAX_REACHED_EDGES` edges through
		 *  the relations. */
		reachedFrom: ReachingRecordsSchema.optional().describe("The records that link to the results."),
		/** The ids of the records to read, in the order of the page. A named read states the type of its records in `label`. */
		named: z.array(z.string().min(1)).min(1).optional().describe("The ids to read, of the type in label."),
		/** When true, each named record embeds each record it owns, transitively, under the edge its type declares `owns`, as a
		 *  read of that record by its id returns it. A reader reads a record and its parts in one read. */
		owned: z.literal(true).optional(),
		/** How the page presents its records: as rows, or with a card for each record (`CARD_KEY`), which bounds the page at
		 *  `MAX_CARD_PAGE_ROWS`. A read that doesn't state it presents rows. Only the page sets it. */
		present: uiOnly(ReadPresentationSchema.optional()),
		/** The count of the page's first records that each carry their outgoing edges under `EDGES_FIELD`, read in the same read, from 1 to
		 *  `MAX_REACHING_RECORDS`. A read of records that hold more than `MAX_REACHED_EDGES` outgoing edges is refused. */
		withEdges: z.number().int().min(1).max(MAX_REACHING_RECORDS).optional(),
		/** When true, each record of the page carries its held correction under `CORRECTED_FIELD`, read in one bounded read of the page's
		 *  claims and their assertions (`correctionsOfRecords`). A read that doesn't state it reads the records alone. Only the page sets it. */
		corrections: uiOnly(z.literal(true).optional()),
		/** The id of a record of the type `label` names, whose position among every record the query reads, in the read's order, the page states under
		 *  `placed`. A list that reads its query again finds by it where the record a reader was at is now. A read that states it doesn't state a term, a
		 *  reference, an id prefix, `after` or a bound per type. Only the page sets it. */
		placing: uiOnly(z.string().min(1).optional()),
		/** When true, each record of the page states under `MODEL_DERIVED_FIELD` the models that took part in it, read in two bounded reads over
		 *  the page (`Influences`). Only the page sets it. */
		derivations: uiOnly(z.literal(true).optional()),
		/** When true, the read and its count leave out each record that states when it stopped holding (`invalidatedAtTime`), as a recalled tagging does. Only
		 *  the page sets it. */
		withoutRecalled: uiOnly(z.literal(true).optional()),
	})
	.strict();

/** What a query's bound counts: the records of a page, or the first records of each type, which a read states in place of an offset. */
export const BOUND_PER = { page: "page", type: "type" } as const;
/** The bound a query states: `limit` records, from 1 to `MAX_PAGE_ROWS`, of the page or of each type, as `per` states. */
export const QueryBoundSchema = z.object({ limit: PageBoundSchema, per: z.enum([BOUND_PER.page, BOUND_PER.type]) }).strict();
export type TPageBound = z.infer<typeof QueryBoundSchema>;
/** The window of a read of the records that reach one record: its bound and the offset of its first. */
export type TReachingWindow = { bound: TPageBound; offset: number };
/** The bound of a page of `limit` records. */
export const pageBound = (limit: number): TPageBound => ({ limit, per: BOUND_PER.page });
/** The bound of the first `limit` records of each type. */
export const typeBound = (limit: number): TPageBound => ({ limit, per: BOUND_PER.type });

/** A graph query states its bound. A read that doesn't state one is refused, so no read is unbounded. */
export const GraphQuerySchema = GraphQueryFieldsSchema.extend({ bound: QueryBoundSchema }).strict();
export type TGraphQueryFields = z.infer<typeof GraphQueryFieldsSchema>;
export type TGraphQuery = z.infer<typeof GraphQuerySchema>;

/** A read as a caller states it: the records a class expression in Manchester syntax states, within the type `label` names where
 *  it names one, and the rest of a graph query's page. The instance compiles the expression to the filters a store's index runs,
 *  and the reasoner reads the part that needs entailment, so a caller doesn't write a filter. */
const RecordFieldsSchema = /* @__PURE__ */ GraphQueryFieldsSchema.omit({ filters: true, after: true }).extend({
	expression: z.string().min(1).optional().describe("The class expression the records are members of, in Manchester syntax."),
});
export const RecordQuerySchema = /* @__PURE__ */ RecordFieldsSchema.extend({ bound: QueryBoundSchema }).strict();
/** The parts of a record query apart from its bound. */
export type TRecordQueryFields = z.infer<typeof RecordFieldsSchema>;
export type TRecordQuery = z.infer<typeof RecordQuerySchema>;

/** Where each part of a read's expression ran: the store's index, and the reasoner, each in Manchester syntax. A part that
 *  doesn't run there isn't stated. */
const RanSchema = z.object({ index: z.string().optional(), reasoner: z.string().optional() }).strict();
export type TRan = z.infer<typeof RanSchema>;

/** A type a typed read names: its label, and the schema its domain registers, whose output the read returns. */
export type TRecordType<S extends z.ZodType> = { label: string; schema: S };
/** The mark of a type whose records an engine or the type's own steps alone write, which its constant states for its declaration too. */
export type TEngineMark = { readonly writtenByEngine: TWrittenByEngine };
/** A type a check of authority or identity reads by: no other write states what its records hold. */
export type TMarkedRecordType<S extends z.ZodType> = TRecordType<S> & TEngineMark;
/** A graph query as a caller states it, before the schema parses it. */
export type TGraphQueryFieldsInput = z.input<typeof GraphQueryFieldsSchema>;
export type TGraphQueryInput = TGraphQueryFieldsInput & { bound: TPageBound };

/** The records of a page a reader states where it reads one page of a type for a person, such as a view's first page. */
export const PAGE_ROWS = 50;
/** The most records one `idPrefix` read returns. */
export const MAX_ID_PREFIX_ROWS = PAGE_ROWS;
/** The most ids of each type an `idPrefix` read ranks: the type's first ones in the order of its ids, read through its id index. A read
 *  doesn't read every id that starts with a short prefix, and the count states that more start with it. */
export const ID_PREFIX_REACH = COUNT_CEILING;
/** Returns the length of an id in characters, each Unicode code point one, as SQL's `char_length` counts it, which orders an `idPrefix` page. */
export const idLength = (id: string): number => [...id].length;
/** The direction a page sorts in where its read doesn't state one. */
const UNSTATED_SORT_ORDER: TSortOrder = DEFAULT_SORT_ORDER;

/** A graph query with each part a store reads stated. */
type TStatedFields = Required<Pick<TGraphQueryFields, "filters" | "words" | "sortOrder" | "offset" | "explain" | "skipCount">>;
export type TStatedQuery = TGraphQuery & TStatedFields;

/** A graph query with each part it doesn't state read by its rule: without a filter it reads every record, a term reads the
 *  records that hold every word, a page sorts descending from the first record, and a read counts its records and doesn't
 *  state its plan. A query states its own bound. Every store reads a query through this one function. */
export function statedQuery<Q extends TGraphQueryFields>(query: Q): Q & TStatedFields {
	const { filters, words, sortOrder, offset } = query;
	return {
		...query,
		filters: filters === undefined ? [] : filters,
		words: words === undefined ? TERM_WORDS.every : words,
		sortOrder: sortOrder === undefined ? UNSTATED_SORT_ORDER : sortOrder,
		offset: offset === undefined ? 0 : offset,
		explain: query.explain === true,
		skipCount: query.skipCount === true,
	};
}

/**
 * How many records fall in each group of a field, and in each division of a span of time where the read states one.
 *
 * A view of actuality over a span of any length shows its shape rather than its rows: the span divides into a fixed
 * number of buckets, and each bucket states how many records of each group it holds. The result holds that many buckets
 * whatever the span, so a read of an hour and a read of a decade take the same time and return the same size. A read
 * without a span counts every record in one bucket, which is how many records each group of an index holds.
 */
export const DOMAIN_DENSITY_QUERY = "density-query";
export const DOMAIN_RECORD_SELECTION = "record-selection";

/** The span a density read divides: the field whose instant places a record, the instants a record's field compares against,
 *  the last bucket including `to`, and how many divisions the result holds, whatever the span. */
export const DensitySpanSchema = z.object({ timeField: z.string().min(1), from: z.string().min(1), to: z.string().min(1), buckets: z.number().int().positive() }).strict();
export type TDensitySpan = z.infer<typeof DensitySpanSchema>;

export const DensityQuerySchema = z
	.object({
		label: z.string().min(1),
		/** The span whose divisions the counts fall in. A read without one counts every record in one bucket. */
		span: DensitySpanSchema.optional(),
		/** The field a bucket's counts are grouped by. A record that doesn't state it counts under the empty group, so a
		 *  bucket's counts always add up to what it holds. */
		groupBy: z.string().min(1),
		/** When stated, counts each non-empty `groupBy` value under its first `prefixLength` characters, grouping cell keys into larger cells. */
		prefixLength: z.number().int().positive().max(MAX_CELL_PRECISION).optional(),
		/** The conditions each counted record satisfies. A read without conditions counts every record of its type. */
		filters: z.array(SearchConditionSchema).optional(),
		/** The window of time each counted record is in, beside the span whose divisions the counts fall in. */
		window: TimeWindowSchema.optional(),
		accessLevel: AccessQueryLevelSchema,
	})
	.strict();
export type TDensityQuery = z.infer<typeof DensityQuerySchema>;
/** What a read of many types selects their records by: the level they are stored at, or every level its reader holds, and the window of time where it states one. */
export const RecordSelectionSchema = /* @__PURE__ */ DensityQuerySchema.pick({ accessLevel: true, window: true });
export type TRecordSelection = z.infer<typeof RecordSelectionSchema>;
/** How many buckets a density read returns: its span's divisions, or the one bucket of every record. */
export const bucketsOf = (query: Pick<TDensityQuery, "span">): number => query.span?.buckets ?? 1;

/** A count as a caller states it: the records a class expression in Manchester syntax states, counted in each division of a
 *  span where the read states one. The instance compiles the expression to the filters that select what a store's index counts. */
export const DensityRequestSchema = /* @__PURE__ */ DensityQuerySchema.omit({ filters: true })
	.extend({ expression: z.string().min(1).optional().describe("The class expression each counted record is a member of, in Manchester syntax.") })
	.strict();
export type TDensityRequest = z.infer<typeof DensityRequestSchema>;
declare module "../../domains/domains.js" {
	interface DomainTypes {
		[DOMAIN_GRAPH_QUERY]: TRecordQuery;
		[DOMAIN_DENSITY_QUERY]: TDensityRequest;
		[DOMAIN_RECORD_SELECTION]: TRecordSelection;
	}
	interface DomainInputTypes {
		[DOMAIN_GRAPH_QUERY]: z.input<typeof RecordQuerySchema>;
		[DOMAIN_DENSITY_QUERY]: z.input<typeof DensityRequestSchema>;
		[DOMAIN_RECORD_SELECTION]: z.input<typeof RecordSelectionSchema>;
	}
}

/** One entry per bucket, oldest first, each counting its records by group. A bucket that doesn't hold a record is an empty
 *  entry, so the result's length is the bucket count the read states and a view draws the gaps. A bucket's own span is the
 *  span divided by the count, which every reader derives the same way, so the result doesn't state it per bucket. */
export const DensityResultSchema = z.object({ buckets: z.array(z.record(z.string(), z.number().int().nonnegative())) });
export type TDensityResult = z.infer<typeof DensityResultSchema>;

/** The distinct values of one property, in order, and their count to `COUNT_CEILING`. A saturated count states that more
 *  values exist than the list holds. */
export const DistinctValuesSchema = z.object({ values: z.array(z.string()), ...CountedFields });
export type TDistinctValues = z.infer<typeof DistinctValuesSchema>;

/** The keys that order a page besides a field: the record's id and its length in characters, its type, a search's score and the order
 *  of a named read. A type's sample also orders by a record's containment depth and by whether the type's records are part of it. */
export const ORDER_KEY = { id: "@id", idLength: "idLength", type: "@type", score: "score", named: "named", depth: "containmentDepth", hasParts: "hasParts" } as const;
const OrderKeySchema = z.object({ key: z.string(), order: SortOrderSchema });
export type TOrderKey = z.infer<typeof OrderKeySchema>;

/** The field of a reference read's record that lists the relations that reach the record. */
export const VIA_FIELD = "_via";

/** The field of a `reachedFrom` read's record that lists each edge that reaches the record: its relation, and the type and id of
 *  the record that holds it. */
export const FROM_FIELD = "_from";

/** One edge that reaches a record of a `reachedFrom` read: its relation, and the type and id of the record that holds it. */
export const ReachingEdgeSchema = NamedRecordSchema.extend({ rel: z.string() }).strict();
export type TReachingEdge = z.infer<typeof ReachingEdgeSchema>;

/** Whether a key of a read's record is a projection key (`@…`, `_…`), which names the record or the read rather than a field. */
export const isProjectionKey = (key: string): boolean => key.startsWith("_") || key.startsWith("@");

/** A read's record without its projection keys: the fields its type's schema parses. A page holds a served record with its `@id`
 *  and `@type`, and a read projects them on every record. */
export const recordFieldsOf = (record: Readonly<Record<string, unknown>>): Record<string, unknown> =>
	Object.fromEntries(Object.entries(record).filter(([key]) => !isProjectionKey(key)));

/** Returns the fields of a record a read states, as its type's schema parses them: each key without the references to its edge's
 *  targets, its one literal where the schema's field doesn't hold a list, and without a key that holds only references. */
export function fieldsOfNode(record: Readonly<Record<string, unknown>>, schema: z.ZodType): Record<string, unknown> {
	const shape = unwrapToShape(schema);
	return Object.fromEntries(
		Object.entries(recordFieldsOf(record)).flatMap(([key, value]) => {
			const values = [value].flat();
			if (!values.some((one) => referencedName(one) !== undefined)) return [[key, value]];
			const literals = values.filter((one) => referencedName(one) === undefined);
			const field = shape?.[key];
			if (literals.length === 0 || field === undefined) return [];
			return [[key, holdsList(field) ? literals : literals[0]]];
		}),
	);
}

/** The page a graph query returns: its records, their count, and what a store with a query engine adds about the read. The
 *  site's step and a page that reads its own copy return this one shape. */
export const GraphQueryResultSchema = z.object({
	vertices: z.array(z.record(z.string(), z.unknown())),
	...CountedFields,
	cypher: z.string().optional(),
	queryExplain: z.string().optional(),
	sort: z
		.object({
			fields: z.array(z.string()).describe("The fields this label accepts as `sortBy`. A view renders a sort control for these fields only."),
			orders: z.array(SortOrderSchema).describe("The sort directions this label accepts as `sortOrder`."),
			current: z
				.object({ field: z.string().optional(), order: SortOrderSchema })
				.describe("The sort this response applied. The response omits `field` where the read orders rows by relevance or in the store's order."),
		})
		.optional(),
	order: z.array(OrderKeySchema).optional().describe("The keys that order the page. The last key is `@id`, so each record holds one position."),
	perType: z.record(z.string(), CountedSchema).optional().describe("The count of each type, on a page of the first records of each type."),
	omittedEdges: z
		.record(z.string(), z.number().int().positive())
		.optional()
		.describe(
			"The count of the edges the page leaves out of each record that holds more than a page states of one, by the record's `@id`. It counts edges to records the caller reads alone.",
		),
	ran: RanSchema.optional(),
	placed: z
		.number()
		.int()
		.nonnegative()
		.optional()
		.describe("The position of the record that `placing` names. The page omits it where the read doesn't return the record, or counts to its ceiling before it."),
});
export type TGraphQueryResult = z.infer<typeof GraphQueryResultSchema>;

/** A page that `readRecords` returns. It states its order. */
export const RecordsPageSchema = GraphQueryResultSchema.extend({ order: z.array(OrderKeySchema) });
export type TRecordsPage = z.infer<typeof RecordsPageSchema>;

/** One edge of an individual: what it is, which way it points, and the record it names. */
/** The directions of an edge from a record: to the record it reaches, or from the record that reaches it. */
const EdgeDirectionSchema = z.enum(["out", "in"]);
export const EDGE_DIRECTION = EdgeDirectionSchema.enum;
export const QuadEdgeSchema = z.object({ type: z.string(), direction: EdgeDirectionSchema, target: z.record(z.string(), z.unknown()) });
export type TQuadEdge = z.infer<typeof QuadEdgeSchema>;

/** The edges that point at one individual and how many there are. Each edge carries the record at its other end. */
export const IncomingEdgesSchema = z.object({ edges: z.array(QuadEdgeSchema), ...CountedFields });
export type TIncomingEdges = z.infer<typeof IncomingEdgesSchema>;

export interface TQuad {
	subject: string;
	predicate: string;
	object: unknown;
	namedGraph: string;
	/** The declared type of an edge's target. A renderer resolves the edge to the node of that type and id, since one id can
	 *  name records of several types, such as a DID that names a Principal and an Issuer. */
	objectType?: string;
	timestamp: number;
	properties?: Record<string, unknown>;
	/** The level the quad was written at. */
	accessLevel: AccessLevel;
}

/** Returns the key of the record a quad describes (`recordKey`). */
export const subjectKey = ({ namedGraph, subject }: Pick<TQuad, "namedGraph" | "subject">): string => recordKey({ label: namedGraph, id: subject });

/** A quad before a store states the level it holds it at, which the store reads from the quad, the record it is written into, or the
 *  writer's bound. */
export type TUnleveledQuad = Omit<TQuad, "timestamp" | "accessLevel"> & { accessLevel?: AccessLevel };

/** Returns `quad` with its level, or throws the refusal of a quad that doesn't state one: every quad states the level it is written at, so a
 *  store never reads an absent level as confidential or as unrestricted. */
export function leveledQuad<Q extends TUnleveledQuad>(quad: Q): Omit<Q, "accessLevel"> & { accessLevel: AccessLevel } {
	const parsed = AccessLevelSchema.safeParse(quad.accessLevel);
	if (parsed.success) return { ...quad, accessLevel: parsed.data };
	const field = LinkRelations.ACCESS_LEVEL.rel;
	const issue = itemAt(parsed.error.issues, 0).code;
	throw new RefusalError(
		{ cause: REFUSAL_CAUSE.invalid, field, issue },
		{ do: REMEDY.edit, field },
		`${quad.namedGraph} ${quad.subject} doesn't state its ${field}, and every quad and record states the level it is written at`,
	);
}

/** Returns the level a record states in its `accessLevel` field, or undefined where it states none, which `leveledQuad` refuses. */
export const recordLevel = (record: Readonly<Record<string, unknown>>): AccessLevel | undefined => AccessLevelSchema.optional().parse(record[LinkRelations.ACCESS_LEVEL.rel]);

/** A quad as a page carries it or a site sends it. */
export const QuadSchema = z
	.object({
		subject: z.string(),
		predicate: z.string(),
		object: z.unknown(),
		namedGraph: z.string(),
		objectType: z.string().optional(),
		timestamp: z.number(),
		properties: z.record(z.string(), z.unknown()).optional(),
		accessLevel: AccessLevelSchema,
	})
	.strict() satisfies z.ZodType<TQuad>;

export interface TQuadPattern {
	subject?: string;
	predicate?: string;
	object?: unknown;
	namedGraph?: string;
}

/** Whether a pattern matches a quad: each field the pattern names equals the quad's, and an object is compared as a value,
 *  so an array or an object a quad holds compares equal wherever it is read. Every store of quads matches a pattern
 *  through this one rule. */
export function matchesQuadPattern(q: TQuad, p: TQuadPattern): boolean {
	const objectEquals = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);
	return (
		(p.subject === undefined || q.subject === p.subject) &&
		(p.predicate === undefined || q.predicate === p.predicate) &&
		(p.namedGraph === undefined || q.namedGraph === p.namedGraph) &&
		(p.object === undefined || objectEquals(q.object, p.object))
	);
}

/** What a clustered read states of each sampled record. `"drawn"` states the fields a graph view draws of the record, beside every
 *  edge it states and its link: a view draws those fields, and the record's other fields reach the reader through the link the read
 *  states. `"whole"` states every field the record holds, which is what a reader that holds the graph and opens records from its own
 *  copy reads, since no site is there to serve a field to it. A store applies the declaration of what a view draws, so `"drawn"` refuses a type whose
 *  declaration draws more fields than `GRAPH_SNAPSHOT_FIELD_MAX`. */
export const SAMPLED_RECORDS = ["drawn", "whole"] as const;
export type TSampledRecords = (typeof SAMPLED_RECORDS)[number];

/**
 * The options of the clustered read. `accessLevel` states the level whose records it samples and counts, as it does in every read of
 * records. `records` states which of each sampled record the response states. `scope` states whether
 * federated peers join the merge. `"federated"`, or an unstated scope, reads an instance's own view: its own layer, its backing
 * stores and every federated peer. `"own"` reads what it serves to a peer: its own layer and its backing stores. A federated read
 * states `"own"`, since a peer is authoritative for what it hosts, and a view of views would recurse on a federation cycle.
 */
export type TClusteredQuadsOpts = {
	perTypeLimit: number;
	/** The count of records of each type, in sample order, that the parts read before this one hold. A read that doesn't state it reads the first part. */
	offset?: number;
	types?: string[];
	accessLevel: AccessQueryLevel;
	records: TSampledRecords;
	scope?: "own" | "federated";
	only?: TOnlyRecords;
	/** The window of time that narrows the sample and each type's count to the records it holds. */
	window?: TTimeWindow;
};

/** The records a clustered read samples of each type it names: the class expression that selects them, and the ids it selected in the store that
 *  is read. A type named here samples those records alone, and its cluster still counts every record the type holds. A type it doesn't name
 *  samples as it does without it. A store samples by the ids, and a federated peer selects its own records by the expression. */
export type TOnlyRecords = Readonly<Record<string, { readonly expression: string; readonly ids: readonly string[] }>>;

/** The field of a clustered read that states each type's query, which a refusal of a query names. */
export const QUERIES_FIELD = "queries";

/** A type's part of a clustered read: how many individuals it holds, which the sample includes, and how each is titled and served. */
const ClusterSchema = z.object({
	/** Persisted label this cluster represents. */
	type: z.string(),
	/** Total individuals of this type in the store. */
	totalCount: z.number().int().nonnegative(),
	/** Individuals included in `quads` (≤ perTypeLimit). */
	sampledCount: z.number().int().nonnegative(),
	/** Individuals not represented in `quads` (totalCount − sampledCount). */
	omittedCount: z.number().int().nonnegative(),
	/** True where the store's count stopped at its ceiling. The type then holds at least `totalCount` individuals. */
	saturated: z.boolean().optional(),
	/** Subjects for which quads are present, in sample order. */
	sampledSubjects: z.array(z.string()),
	/** The count of the individuals the sample leaves out under each sampled subject that contains them, by that subject.
	 *  The sample doesn't hold a subject that contains the rest of `omittedCount`. */
	omittedUnder: z.record(z.string(), z.number().int().nonnegative()).optional(),
	/** The count of the edges that `quads` leaves out of each sampled subject with more than `OUTGOING_EDGE_LIMIT`, by that subject. It
	 *  counts edges to records the caller reads alone. */
	omittedEdges: z.record(z.string(), z.number().int().nonnegative()).optional(),
	/** Display label for every sampled subject: the single source of a node's title. Each producer fills one entry per
	 *  `sampledSubjects` through the shared `composeDisplayLabel`, so views render straight from it. */
	displayLabels: z.record(z.string(), z.string()),
	/** Site principal (did:site DID) per sampled subject that a federated peer served. A read-time store fact, never persisted
	 *  on the data. A subject served by the responding site itself doesn't have an entry: the response-level `site` is its principal. */
	sites: z.record(z.string(), z.string()).optional(),
});
export type TCluster = z.infer<typeof ClusterSchema>;

/** A clustered read: the sampled quads, each type's cluster, and the site principal of the responding instance, which serves
 *  every sampled subject that `TCluster.sites` doesn't name. */
export const ClusteredQuadsSchema = z.object({ quads: z.array(QuadSchema), clusters: z.array(ClusterSchema), site: z.string().optional() });
export type TClusteredQuads = z.infer<typeof ClusteredQuadsSchema>;

/** The upper link relations whose fields a graph view draws of a record it samples: the spans and forecasts that size a
 *  node, the status that marks it, when it ends and when it was revoked, and the access level it falls back to when its type declares no category. A view reads
 *  each through `isSubPropertyOf`, so a concrete rel of any vocabulary (`prov:startedAtTime`, `schema:startTime`) is drawn
 *  as its parent is. The title, the time a read orders the type by, and the categories a type is counted by come from the
 *  type's own declaration, which `graphSnapshotFields` reads; every other field the record states reaches the reader
 *  through the record's link, which the snapshot carries beside these fields. */
export const GRAPH_SNAPSHOT_RELS = [
	LinkRelations.ACCESS_LEVEL.rel,
	LinkRelations.START_TIME.rel,
	LinkRelations.END_TIME.rel,
	LinkRelations.DURATION.rel,
	LinkRelations.ESTIMATED_DURATION.rel,
	LinkRelations.FORECAST_START.rel,
	LinkRelations.FORECAST_END.rel,
	LinkRelations.FORECAST_UNPLACED.rel,
	LinkRelations.ACTION_STATUS.rel,
	LinkRelations.EXPIRES.rel,
	LinkRelations.REVOKED.rel,
	LinkRelations.INVOCATION_TARGET.rel,
	LinkRelations.LATITUDE.rel,
	LinkRelations.LONGITUDE.rel,
	LinkRelations.AS_WKT.rel,
	LinkRelations.BOX.rel,
] as const;

/** The most fields a snapshot states of one record. A type whose declaration draws more is refused: a snapshot states every
 *  field a type declared the view draws, and silently dropping the rest would send a reader a record the view can't draw. */
export const GRAPH_SNAPSHOT_FIELD_MAX = 12;

/** The most of a string value a quad observation carries. Events carry references and previews, never payloads:
 *  an emitted body would otherwise ride into every event buffer and SSE frame (a first-time index of a large
 *  mailbox measured in gigabytes). The store keeps the full value; a consumer that needs it dereferences. */
export const OBSERVATION_VALUE_MAX = 512;

/** A quad an observation carries: a string value bounded to OBSERVATION_VALUE_MAX and marked `preview: true` (the store holds the
 *  payload: a consumer that needs it dereferences deliberately, and a merge can prefer a full value over a preview). An
 *  untruncated quad passes by reference: the write path doesn't clone per emission. */
function observedQuad(quad: TQuad): TQuad {
	if (typeof quad.object !== "string" || quad.object.length <= OBSERVATION_VALUE_MAX) return quad;
	return { ...quad, object: ellipsize(quad.object, OBSERVATION_VALUE_MAX), properties: { ...quad.properties, preview: true } };
}

/** What the events announce of the records of a type: each change and each removal of one, or the declaration of a type or a set, which alone changes the records derived from the declarations. */
export const CHANGES_ANNOUNCED = { each: "each", declaring: "declaring" } as const;
export type TChangesAnnounced = (typeof CHANGES_ANNOUNCED)[keyof typeof CHANGES_ANNOUNCED];

/** The quadObservation event of `quads` a unit a store committed changed, the canonical envelope for all quad emissions, at the time of the
 *  commit. It is at the level whose readers read every quad it holds, so a follower isn't sent a quad above its read level. */
export function quadObservation(id: string, timestamp: number, quads: readonly TQuad[]): TJsonArtifact {
	return {
		id,
		timestamp,
		source: "haibun",
		level: "debug",
		accessLevel: broadestOf(quads.map(({ accessLevel }) => accessLevel)),
		kind: "artifact",
		artifactType: "json",
		mimetype: MEDIA_TYPE.json,
		json: { quadObservation: { timestamp, quads: quads.map(observedQuad) } },
	};
}

/** The quadObservation events of one unit a store committed: one of the quads of each access level the unit changed, so a follower receives
 *  every change its read level allows. */
export const quadObservations = (id: string, timestamp: number, quads: readonly TQuad[]): TJsonArtifact[] =>
	[...Map.groupBy(quads, ({ accessLevel }) => accessLevel)].map(([accessLevel, changed]) => quadObservation(`${id}-${accessLevel}`, timestamp, changed));

const RemovedNameSchema = z.object({ label: z.string().min(1), id: z.string().min(1) }).strict();
/** What a removal took from a store: a record by its type and its id, or the edge that the record had to another. */
const RemovedSchema = RemovedNameSchema.extend({ edge: RemovedNameSchema.extend({ rel: z.string().min(1) }).optional() });
export type TRemoved = z.infer<typeof RemovedSchema>;
/** What a removal event states: each record and each edge that left the store. */
export const RemovalObservationFieldsSchema = z.object({ removed: z.array(RemovedSchema).min(1) }).strict();

/** The event of a removal a store committed. */
// C-DECISION: it is at confidential whatever levels the records had, since a removal doesn't read them, so a follower that reads less isn't told that a record it couldn't read existed.
export const removalObservation = (id: string, timestamp: number, removed: readonly TRemoved[]): TJsonArtifact => ({
	id,
	timestamp,
	source: "haibun",
	level: "debug",
	accessLevel: Access.confidential,
	kind: "artifact",
	artifactType: "json",
	mimetype: MEDIA_TYPE.json,
	json: { removalObservation: { removed } },
});

/** Compares two held values. Numbers compare as numbers where both are numbers, and other values compare as text, which
 *  orders an ISO instant by time. A value a record doesn't hold sorts before one it holds. */
export function compareHeld(a: unknown, b: unknown): number {
	if (a === undefined || a === null) return b === undefined || b === null ? 0 : -1;
	if (b === undefined || b === null) return 1;
	if (typeof a === "number" && typeof b === "number") return a < b ? -1 : a > b ? 1 : 0;
	const [x, y] = [String(a), String(b)];
	return x < y ? -1 : x > y ? 1 : 0;
}

/** Returns the values an equality or multi-prefix condition names: each value of an `in` or `startsWith` that states a list, and otherwise its one value. */
export const valuesNamed = ({ operator, value, values }: Pick<TSearchCondition, "operator" | "value" | "values">): string[] =>
	(operator === "in" || operator === "startsWith") && values !== undefined ? values : [value];

/** Returns true where a held value satisfies one condition. Numbers compare as numbers where both sides are numbers, and other
 *  values compare as text, which orders an ISO instant by time. A value the record doesn't hold doesn't satisfy a condition. */
export function satisfies(held: unknown, condition: TSearchCondition): boolean {
	if (held === undefined || held === null) return false;
	const order = (against: string): number => {
		const a = typeof held === "number" ? held : Number(held);
		const b = Number(against);
		if (!Number.isNaN(a) && !Number.isNaN(b) && typeof held !== "string") return a < b ? -1 : a > b ? 1 : 0;
		const text = String(held);
		return text < against ? -1 : text > against ? 1 : 0;
	};
	switch (condition.operator) {
		case "eq":
			return String(held) === condition.value;
		case "in":
			return valuesNamed(condition).includes(String(held));
		case "contains":
			return String(held).includes(condition.value);
		case "startsWith":
			return valuesNamed(condition).some((prefix) => String(held).startsWith(prefix));
		case "gt":
			return order(condition.value) > 0;
		case "gte":
			return order(condition.value) >= 0;
		case "lt":
			return order(condition.value) < 0;
		case "lte":
			return order(condition.value) <= 0;
		case "between":
			if (condition.value2 === undefined) throw new Error(`a "between" condition on ${condition.predicate} names only one bound`);
			return order(condition.value) >= 0 && order(condition.value2) <= 0;
		case "outside":
			if (condition.value2 === undefined) throw new Error(`an "outside" condition on ${condition.predicate} names only one bound`);
			return order(condition.value) <= 0 || order(condition.value2) >= 0;
		default:
			throw new Error(`a store of quads doesn't compare by the "${String(condition.operator)}" condition on ${condition.predicate}`);
	}
}

/** Returns a comparison of two items by `keys`, each compared by `compareHeld` in its key's direction. `keyValue` returns an
 *  item's value of one key. */
export function compareByOrder<T>(keys: readonly TOrderKey[], keyValue: (key: string, item: T) => unknown): (a: T, b: T) => number {
	return (a, b) => {
		for (const { key, order } of keys) {
			const compared = compareHeld(keyValue(key, a), keyValue(key, b));
			if (compared !== 0) return order === "asc" ? compared : -compared;
		}
		return 0;
	};
}

/** The fields of a read that select its records and state their order, so such a read states no sort (`selfOrderedBy`). */
const SELF_ORDERED = ["textQuery", "idPrefix", "references", "referencedBy", "reachedFrom"] as const;
export type TSelfOrdered = (typeof SELF_ORDERED)[number];

/** Returns the field of `query` that states the order of the records it selects, or undefined where the read's sort orders them. */
export const selfOrderedBy = (query: Partial<Readonly<Record<TSelfOrdered, unknown>>>): TSelfOrdered | undefined => SELF_ORDERED.find((field) => query[field] !== undefined);

/** The sort a list's order states, as a graph query states it. */
export const listOrder = (order: TListQuery["order"]): Pick<TGraphQuery, "sortBy" | "sortOrder"> =>
	order === undefined ? {} : { sortBy: order.field, sortOrder: order.descending ? SortOrderSchema.enum.desc : SortOrderSchema.enum.asc };

/** Which bound a query states where a list query applies to it: `stated`, the reader's own page, within which a list's offset and limit
 *  read and which a list's filters don't narrow at the store, or `ceiling`, the most records a step reads, below which a list's limit
 *  reads fewer. */
export const QUERY_BOUND = { stated: "stated", ceiling: "ceiling" } as const;
export type TQueryBound = (typeof QUERY_BOUND)[keyof typeof QUERY_BOUND];

/** The refusal of a typed read whose schema isn't the one the store's declaration of the type registers. */
export const typedReadSchemaRefusal = (label: string): string =>
	`a typed read of ${label} parses with the schema ${label}'s domain registers, and this read names another schema; name the domain's schema`;
/** Refuses a typed read whose schema isn't the one the store's declaration of the type registers: the read parses with the label's
 *  domain schema alone. */
export function assertRegisteredSchema(declarations: { of(label: string): { schema?: z.ZodType } | undefined } | undefined, { label, schema }: TRecordType<z.ZodType>): void {
	if (declarations?.of(label)?.schema !== schema) throw new Error(typedReadSchemaRefusal(label));
}

/** The refusal of a typed read of the record `name` names, whose required field `field` names a record its caller doesn't read. */
export function unreadReferenceRefused({ label, id }: TRecordName, field: string): RefusalError {
	const { refused, remedy } = widening(readAction(Access.confidential));
	return new RefusalError(
		refused,
		remedy,
		`${curieOf({ label, id })} names a record in ${field}, which its type requires, and this call doesn't read that record, so it isn't returned as a whole ${label}. Make the call with an action that reads the record that ${field} names`,
	);
}

/** Reads one record of `type` by its id through `read`, which doesn't parse it, and returns what the type's schema parses of it:
 *  the one parse of a typed read, of the record's fields without its projection keys. `references` names the fields the schema requires that name records, which a
 *  read leaves out where its caller doesn't read the record they name, and the typed read then refuses. Returns undefined where the read doesn't return the record. */
export async function typedRecord<S extends z.ZodType>(
	type: TRecordType<S>,
	id: string,
	accessLevel: AccessQueryLevel,
	references: readonly string[],
	read: (query: TGraphQuery) => Promise<TRecordsPage>,
): Promise<z.output<S> | undefined> {
	const [record] = (await read(GraphQuerySchema.parse({ label: type.label, named: [id], bound: pageBound(1), skipCount: true, accessLevel }))).vertices;
	if (record === undefined) return undefined;
	const unread = references.find((field) => record[field] === undefined);
	if (unread !== undefined) throw unreadReferenceRefused({ label: type.label, id }, unread);
	return parsedRecord(type.schema, type.label, fieldsOfNode(record, type.schema), false);
}
