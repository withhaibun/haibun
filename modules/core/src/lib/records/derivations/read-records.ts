/**
 * Derives a read of records from the declarations of their types: the page's bound, the count's ceiling, the refusal of a
 * read the store doesn't reach, the page's order and the page of a set of held records. Every store reads by these rules,
 * so a page holds the same records in the same order whichever store returns it.
 */
import type { z } from "zod";
import { comparedRelations, filterTargets, relationsBeneath } from "./filter-targets.js";
import { statedBound } from "../../steps/domains/query-bound.js";
import {
	COUNT_CEILING,
	REACHED_BY,
	countedTo,
	pointsThrough,
	querySurface,
	reachedBy,
	sortableFields,
	THREAD_ORDER,
	threadEdgesOf,
	titledByOf,
	uniqueFieldsOf,
	validTimeFieldOf,
	type TCardConcern,
	type TConcernCatalog,
	type TCounted,
	type TQuerySurface,
	type TTitledBy,
} from "../../domains/hypermedia.js";
import {
	FROM_FIELD,
	MAX_REACHED_EDGES,
	MAX_REACHING_RECORDS,
	OUTGOING_EDGE_LIMIT,
	MAX_ID_PREFIX_ROWS,
	ID_PREFIX_REACH,
	idLength,
	ORDER_KEY,
	VIA_FIELD,
	compareByOrder,
	SortOrderSchema,
	compareHeld,
	satisfies,
	selfOrderedBy,
	statedQuery,
	type TDistinctValues,
	type TGraphQuery,
	type TOrderKey,
	type TQuad,
	type TReachingEdge,
	type TReachingRecords,
	type TRecordsPage,
	type TGraphQueryFields,
	type TPageBound,
	BOUND_PER,
	type TSearchCondition,
	valuesNamed,
	subjectKey,
	type TStatedQuery,
	type TSelfOrdered,
} from "../../steps/domains/quad-types.js";
import {
	isReadable,
	readableBy,
	contentFieldsOf,
	engineFieldsOf,
	signerFieldsOf,
	levelBoundOf,
	hostOnlyFieldsOf,
	edgeRanges,
	LinkRelations,
	PROVENANCE_RELS,
	isPersisted,
	sortFieldOf,
	topologyEdges,
	type THeldBy,
	type TContentField,
	type TOfferedCall,
	type TWaypointOffer,
	waypointInputOf,
	isWaypointOffer,
	type TRecordIdentity,
	type TRegisteredDomain,
	declaredEdgeRel,
} from "../../domains/resources.js";
import { idNamesNode, recordWriterOf, type THypermediaTopology, type TSignsAs, type TWrittenByEngine } from "../../domains/domain-topology.js";
import { classFieldOf, jsonFieldsOf, type TClassField } from "../../domains/context-terms.js";
import { jsonSchemaFor } from "../../domains/json-schema-of.js";
import { persistedDomainOf, registrationOf } from "../../domains/domains.js";
import { readIdOf, recordIri } from "./record-iri.js";
import { WAYPOINT_ENSURE_METHOD, waypointParams } from "../../steps/domains/waypoint-call.js";
import { MAX_CARD_PAGE_ROWS, READ_PRESENTATION } from "../../steps/domains/card-projection.js";
import { edgeDeclarationsOf, isCollection, removedByOf, type TEdgeDeclaration } from "./edge-declarations.js";
import { threadOrdered } from "./thread-order.js";
import { itemAt } from "../../domains/item-at.js";
import { recordNode } from "./unit-parts.js";
import { referencedNames, type TRecordName } from "../domains/unit.js";
import { firstEdges } from "./stated-edges.js";
import { inWindow, standing, type TAccessed } from "./time-window.js";
import { coordinateFieldsOf, SPATIAL_CELL_FIELD } from "../../domains/query-surface.js";
import { positionFromFields } from "./spatial-cell.js";
import { relOf } from "../../domains/type-fields.js";

import type { TFilterable } from "./compiled-expression.js";
import type { TTimeWindow } from "../domains/time-window.js";

/** The name a refusal and a rejected bound state for the read function. */
export const READ_RECORDS = "readRecords";
/** The refusal of a card page that projects fields, since a card reads each record whole. */
export const CARD_FIELDS_REFUSAL = `${READ_RECORDS} presents cards of whole records, and fields projects some of their fields: leave fields out of a card page`;
/** The refusal of a read that embeds the records named records own without naming the records. */
export const OWNED_WITHOUT_NAMED_REFUSAL = `${READ_RECORDS} embeds the records that named records own: name the records in named`;

/** What a read of one type reads from its declaration: the field that holds a record's id, the fields and relations a read
 *  reaches, the field a page orders by where the read doesn't name a sort, where core holds the type's records, and the
 *  property or edge that titles a record. A store's write reads the sets of properties that two of its records don't share. */
export type TReadDeclaration = {
	id: string;
	surface: TQuerySurface;
	defaultSort: string;
	/** The fields a read may order the type's records by (`sortableFields`). */
	sortable: readonly string[];
	/** The field that holds the time each record of the type was generated (`createdField`), which a graph snapshot states to place
	 *  the record's node, and which places the record in a window of time. */
	created?: string;
	/** The field that holds when what a record records happened (`validTimeFieldOf`), which places it in a window by that basis. */
	validTimeField?: string;
	/** The field that holds when a record stopped holding (`invalidatedAtTime`), as a recalled tagging states it, where the type declares one. */
	recalled?: string;
	/** The fields a store counts the type's records by (`countedBy`): the state and the level of a record, which a graph snapshot
	 *  states as the marks it draws. Absent where the declarations come from a concern catalog, which states no categories. */
	countedBy?: readonly string[];
	heldBy?: THeldBy;
	title?: TTitledBy;
	rels?: Readonly<Record<string, string>>;
	schema?: z.ZodType;
	unique?: readonly (readonly string[])[];
	/** Each edge the type declares, as a write reads it. */
	edges: Readonly<Record<string, TEdgeDeclaration>>;
	/** What a card of the type reads of its concern. A page in `THREAD_ORDER` follows the edges it threads by (`threadEdgesOf`). */
	concern: TCardConcern;
	/** Each text field the type indexes by its digest, with the field that holds the digest. */
	digests?: Readonly<Record<string, string>>;
	/** What identifies a record of the type. */
	identity: TRecordIdentity;
	/** The fields and edges that state the claim a record of the type makes, where the type declares one. */
	claim?: { readonly key: readonly string[] };
	/** The content fields the type declares, where it declares one. */
	contents?: readonly TContentField[];
	/** The fields that have a meaning only on the computer that holds the store (`hostOnlyFieldsOf`), where the type declares one. */
	hostOnly?: readonly string[];
	/** The calls each record of the type offers, by the rel that names each, where the type declares one. */
	links?: Readonly<Record<string, TOfferedCall>>;
	/** Set where the type's records record what actuality did, which a step's contract doesn't list. */
	observesActuality?: true;
	/** Who alone writes the type's records, where the type states it. */
	writtenByEngine?: TWrittenByEngine;
	/** Who alone writes each property or edge that the type marks (`engineFieldsOf`), where it marks one. */
	engineFields?: Readonly<Record<string, TWrittenByEngine>>;
	/** The step that removes a record of the type (`removedByOf`), where the type's records offer their removal. */
	removedBy?: string;
	/** The properties and edges that name the party a later signature is made as (`signerFieldsOf`), where it marks one. */
	signerFields?: Readonly<Record<string, TSignsAs>>;
	/** The property that states the widest level a record was prepared for (`levelBoundOf`), where it marks one. */
	levelBound?: string;
	/** Set where an edit of a record is stamped, and keeps the record's earlier state. */
	keepsRevisions?: true;
	/** Set where a record isn't changed once it is written. */
	writtenOnce?: true;
	/** Set where a record of the type is a collection (`isCollection`). */
	collection?: true;
	/** The content field whose text names each record, where the type states it. */
	nameFrom?: string;
	/** Set where a published context names the record by the type's id field (`idNamesNode`). */
	idNamesNode?: true;
	/** The field that states the classes of a record beside the type's own, where the type declares one. */
	classes?: TClassField;
	/** The properties that each hold a JSON literal (`jsonFieldsOf`). */
	json?: ReadonlySet<string>;
};

/** Returns the params of a call a record of type `label`, id `id` and fields `record` offers: the record by its id under the call's
 *  `param`; under each of its `params` the record's field of that name, beside the values the call fixes; or a waypoint's call with the
 *  record's type and id, and those of the records its edges reach, under the outcome's placeholders that take them. Returns undefined where the record
 *  doesn't hold one of the fields or the edges. */
function offeredParams(call: TOfferedCall, label: string, id: unknown, record: Readonly<Record<string, unknown>>): Record<string, unknown> | undefined {
	if ("param" in call) return { [call.param]: { id } };
	if (isWaypointOffer(call)) {
		const taking = (slots: TWaypointOffer["record"], name: TRecordName) => [
			...(slots?.label === undefined ? [] : [[slots.label, name.label]]),
			...(slots?.id === undefined ? [] : [[slots.id, name.id]]),
		];
		const reached = Object.entries(call.reached === undefined ? {} : call.reached).map(([edge, slots]) => ({ slots, name: referencedNames(record[edge])[0] }));
		const named = [...taking(call.record, { label, id: String(id) }), ...reached.flatMap(({ slots, name }) => (name === undefined ? [] : taking(slots, name)))];
		if (reached.some(({ name }) => name === undefined)) return undefined;
		return waypointParams(call.waypoint, Object.fromEntries(named));
	}
	const held = call.params.flatMap((param) => (record[param] === undefined ? [] : [[param, record[param]] as const]));
	return held.length === call.params.length ? { ...call.values, ...Object.fromEntries(held) } : undefined;
}

/** Whether a record offers `call`: it holds the field the call is offered by (`holding`), and not the one that ends the offer (`lacking`), where the call names them. */
const offers = ({ holding, lacking }: TOfferedCall, record: Readonly<Record<string, unknown>>): boolean =>
	(holding === undefined || record[holding] !== undefined) && (lacking === undefined || record[lacking] === undefined);

/** Returns what a link to `call` states beside its step and params: how a page runs it, whether a card shows it first, and the
 *  placeholders of a waypoint's call that a page fills, a reader's selection among them. */
function presentedOf(call: TOfferedCall): Record<string, unknown> {
	const input = isWaypointOffer(call) ? waypointInputOf(call) : undefined;
	const fills = isWaypointOffer(call)
		? {
				...(input === undefined ? {} : { input }),
				...(call.inputType === undefined ? {} : { inputType: call.inputType }),
				...(call.selection === undefined ? {} : { selection: call.selection }),
			}
		: undefined;
	return {
		...(call.invoke === undefined ? {} : { invoke: call.invoke }),
		...(call.primary === undefined ? {} : { primary: call.primary }),
		...(fills === undefined ? {} : { waypointFills: fills }),
	};
}

/** Returns the links of the calls a record of type `label` offers: under each call's rel, its step's method, the `ensure` step's for a
 *  waypoint's call, its params as `offeredParams` reads them from the record, and what the call does. A record that doesn't hold a
 *  call's params, or that the call's own fields leave out (`offers`), doesn't offer it. A store that writes records attaches them to each record it reads, and a page's store holds them as
 *  the instance served them. */
export const offeredLinksOf = (calls: Readonly<Record<string, TOfferedCall>>, label: string, id: unknown, record: Readonly<Record<string, unknown>>): Record<string, unknown> =>
	Object.fromEntries(
		Object.entries(calls).flatMap(([rel, call]) => {
			const params = offers(call, record) ? offeredParams(call, label, id, record) : undefined;
			const method = isWaypointOffer(call) ? WAYPOINT_ENSURE_METHOD : call.method;
			return params === undefined ? [] : [[rel, { method, params, summary: call.summary, ...presentedOf(call) }]];
		}),
	);

/** What a store reads by: the types and relations it holds, each type's declaration, and the `@id` a read states for each record
 *  it holds. An instance states the record IRI it derives from the type's label and the record's id; a page states the `@id`
 *  the instance served, which it holds with the record. */
export type TReadDeclarations = { types: readonly string[]; relations: readonly string[]; idOf: (record: THeldRecord) => string; of(label: string): TReadDeclaration | undefined };

/** What a store reads: whether it searches text, the types it holds and the relations it holds. */
type TReadReach = { search: boolean; types: readonly string[]; relations: readonly string[] };

/** A page of the records from an offset, or the first records of each type. */
export type TReadPage = { per: typeof BOUND_PER.page; limit: number; offset: number } | { per: typeof BOUND_PER.type; limit: number };

const unique = (values: Iterable<string>): string[] => [...new Set(values)].sort();

/** Adds the explicit display label relation when the type's properties don't declare a label or map another field to it. */
function withUniversalLabel(rels: Record<string, string>): Record<string, string> {
	if (rels.label === undefined && !Object.values(rels).includes(LinkRelations.LABEL.rel)) rels.label = LinkRelations.LABEL.rel;
	return rels;
}

/** The field that `rels` states holds the time a record was generated. */
const fieldIn = (rels: Readonly<Record<string, string>>, named: string): string | undefined => Object.entries(rels).find(([, rel]) => rel === named)?.[0];

/** Returns what reads and writes of a persisted type's records need of its domain, which each store derives here. */
export function readDeclarationOf(domain: Pick<TRegisteredDomain, "schema"> & { topology: THypermediaTopology }): TReadDeclaration {
	const label = domain.topology.persistedAs;
	const { id, heldBy, digests, identity, claim, links, observesActuality, keepsRevisions, writtenOnce, nameFrom } = domain.topology;
	const writer = recordWriterOf(domain.topology);
	const title = titledByOf(domain.topology);
	const unique = uniqueFieldsOf(label, domain.topology);
	const classes = classFieldOf(domain.topology);
	const contents = contentFieldsOf(domain.topology.properties);
	const hostOnly = hostOnlyFieldsOf(domain.topology.properties);
	const engineFields = engineFieldsOf(domain.topology);
	const removedBy = removedByOf(domain.topology);
	const signerFields = signerFieldsOf(domain.topology);
	const levelBound = levelBoundOf(domain.topology);
	const rels = withUniversalLabel(Object.fromEntries(Object.entries(domain.topology.properties).map(([field, def]) => [field, relOf(def)])));
	return {
		id,
		surface: querySurface(domain),
		defaultSort: sortFieldOf(domain.topology),
		sortable: sortableFields(domain),
		created: fieldIn(rels, LinkRelations.GENERATED_AT_TIME.rel),
		recalled: fieldIn(rels, LinkRelations.INVALIDATED_AT_TIME.rel),
		validTimeField: validTimeFieldOf(domain.topology),
		countedBy: domain.topology.countedBy ?? [],
		schema: domain.schema,
		edges: edgeDeclarationsOf(topologyEdges(domain.topology)),
		concern: {
			label,
			index: domain.topology.index,
			...(domain.topology.displayLabel === undefined ? {} : { displayLabel: domain.topology.displayLabel }),
			incomingTallies: domain.topology.incomingTallies ?? [],
			properties: domain.topology.properties,
			edges: Object.fromEntries(
				Object.entries(topologyEdges(domain.topology)).map(([field, edge]) => [field, { rel: declaredEdgeRel(label, field, edge), targets: edgeRanges(edge) }]),
			),
		},
		...(heldBy ? { heldBy } : {}),
		...(title ? { title } : {}),
		rels,
		...(unique.length > 0 ? { unique } : {}),
		...(digests === undefined ? {} : { digests }),
		identity,
		...(claim === undefined ? {} : { claim }),
		...(contents.length === 0 ? {} : { contents }),
		...(hostOnly.length === 0 ? {} : { hostOnly }),
		...(links === undefined || Object.keys(links).length === 0 ? {} : { links }),
		...(observesActuality === undefined ? {} : { observesActuality }),
		...(writer === undefined ? {} : { writtenByEngine: writer }),
		...(engineFields === undefined ? {} : { engineFields }),
		...(removedBy === undefined ? {} : { removedBy }),
		...(signerFields === undefined ? {} : { signerFields }),
		...(levelBound === undefined ? {} : { levelBound }),
		...(keepsRevisions === undefined ? {} : { keepsRevisions }),
		...(writtenOnce === undefined ? {} : { writtenOnce }),
		...(isCollection(domain.topology) ? { collection: true as const } : {}),
		...(nameFrom === undefined ? {} : { nameFrom }),
		...(idNamesNode(domain.topology) ? { idNamesNode: true as const } : {}),
		...(classes === undefined ? {} : { classes }),
		json: jsonFieldsOf(domain.topology.properties, jsonSchemaFor(`type ${label}`, domain.schema, "output")),
	};
}

/** The read declarations derived from a set of domains, and the count of registrations into the domains when they were derived. */
const declarationsFor = new WeakMap<Record<string, TRegisteredDomain>, { registration: number; declarations: TReadDeclarations }>();

/** Returns the read declarations of the persisted types among `domains`. A type's declaration is derived once, where a read
 *  first names it, and the declarations are derived again where a domain was registered since. */
export function readDeclarationsOf(domains: Record<string, TRegisteredDomain>): TReadDeclarations {
	const registration = registrationOf(domains);
	const held = declarationsFor.get(domains);
	if (held?.registration === registration) return held.declarations;
	const persisted = Object.values(domains).flatMap(({ schema, topology }) => (isPersisted(topology) ? [{ schema, topology }] : []));
	const derived = new Map<string, TReadDeclaration | undefined>();
	const declarations: TReadDeclarations = {
		types: unique(persisted.map(({ topology }) => topology.persistedAs)),
		relations: unique([...PROVENANCE_RELS, LinkRelations.CONTEXT.rel, ...persisted.flatMap(({ topology }) => (topology.edges === undefined ? [] : Object.keys(topology.edges)))]),
		idOf: ({ label, id }) => recordIri(label, id),
		of(label) {
			if (!derived.has(label)) {
				const domain = persistedDomainOf(domains, label);
				derived.set(label, domain === undefined ? undefined : readDeclarationOf(domain));
			}
			return derived.get(label);
		},
	};
	declarationsFor.set(domains, { registration, declarations });
	return declarations;
}

/** The `@id` a page states for a record it holds: the `@id` the instance served, held with the record, else the record's id
 *  where the instance didn't serve it. */
export const servedIdOf = ({ id, fields }: THeldRecord): string => (typeof fields["@id"] === "string" ? fields["@id"] : id);

/** Returns the read declarations of the types a concern catalog lists. The catalog doesn't list the fields a search reads, and
 *  a store that reads by these declarations doesn't search. A page reads by them: it holds each record with the `@id` the
 *  instance served, and a read states that `@id`, or the record's id where the page holds a record the instance didn't serve. */
export function readDeclarationsOfCatalog(catalog: TConcernCatalog): TReadDeclarations {
	const concerns = Object.values(catalog.persisted);
	const derived = new Map<string, TReadDeclaration | undefined>();
	const declarationOf = (label: string): TReadDeclaration | undefined => {
		const concern = catalog.persisted[label];
		if (!concern) return undefined;
		const properties = Object.fromEntries(concern.queryable.map((field) => [field, [REACHED_BY.filter]]));
		const references = Object.fromEntries(Object.entries(concern.edges).map(([relation, edge]) => [relation, edge.targets]));
		const classified = Object.fromEntries(Object.entries(concern.edges).map(([relation, edge]) => [relation, edge.rel]));
		const edges = edgeDeclarationsOf(
			Object.fromEntries(Object.entries(concern.edges).map(([relation, { targets, owns, reference, functional }]) => [relation, { range: targets, owns, reference, functional }])),
		);
		const title = titledByOf(concern);
		const rels = withUniversalLabel(Object.fromEntries(Object.entries(concern.properties).map(([field, prop]) => [field, prop.rel])));
		return {
			id: concern.idField,
			identity: concern.identity,
			surface: { label, properties, references, rels: classified },
			defaultSort: concern.defaultOrder.field,
			created: fieldIn(rels, LinkRelations.GENERATED_AT_TIME.rel),
			recalled: fieldIn(rels, LinkRelations.INVALIDATED_AT_TIME.rel),
			validTimeField: concern.validTimeField,
			sortable: concern.sortable,
			...(title ? { title } : {}),
			rels,
			edges,
			concern,
			...(isCollection({ type: concern.asType, subClassOf: concern.subClassOf }) ? { collection: true as const } : {}),
		};
	};
	return {
		types: unique(concerns.map(({ label }) => label)),
		relations: unique([...PROVENANCE_RELS, LinkRelations.CONTEXT.rel, ...concerns.flatMap(({ edges }) => Object.keys(edges))]),
		idOf: servedIdOf,
		of(label) {
			if (!derived.has(label)) derived.set(label, declarationOf(label));
			return derived.get(label);
		},
	};
}

/** Returns whether a read returns the field `field` of a record of the type `label`: a field that has a meaning only on the computer that holds
 *  the store is returned where the read states `hostFields` alone, as a backup kept there does (`readsHostFields`). */
export function returnedFields(declarations: Pick<TReadDeclarations, "of"> | undefined, hostFields: boolean): (label: string, field: string) => boolean {
	if (declarations === undefined || hostFields) return () => true;
	return (label, field) => declarations.of(label)?.hostOnly?.includes(field) !== true;
}

/** The fields of a read's bound: the most records it reads, and whether it reads them of a page or of each type. */
export const BOUND_LIMIT_FIELD = "bound.limit";
export const BOUND_PER_FIELD = "bound.per";

/** Returns the page a read states. Throws the refusal of a bound outside 1 to `MAX_PAGE_ROWS`. */
export function readPage({ bound, offset }: Pick<TStatedQuery, "bound" | "offset">): TReadPage {
	const limit = statedBound(BOUND_LIMIT_FIELD, bound.limit);
	return bound.per === BOUND_PER.type ? { per: BOUND_PER.type, limit } : { per: BOUND_PER.page, limit, offset };
}

/** The refusal of a read whose `countTo` is outside 1 to `COUNT_CEILING`. */
export const countToRefusal = (countTo: number): string => `${READ_RECORDS} can't count up to ${countTo}: countTo must be a whole number from 1 to ${COUNT_CEILING}`;

/** Returns the ceiling of a read's count. Throws where `countTo` is outside 1 to `COUNT_CEILING`. */
export function countCeiling({ countTo }: Pick<TGraphQuery, "countTo">): number {
	if (countTo === undefined) return COUNT_CEILING;
	if (!Number.isInteger(countTo) || countTo < 1 || countTo > COUNT_CEILING) throw new Error(countToRefusal(countTo));
	return countTo;
}

/** Returns the count of `matched` records against the read's ceiling. */
export const heldCount = (matched: number, ceiling: number): TCounted => countedTo(Math.min(matched, ceiling), ceiling);

/** Returns the distinct values of `values` in order, the first `COUNT_CEILING` of them, with their count to the ceiling. */
export function distinctOf(values: Iterable<string>): TDistinctValues {
	const distinct = [...new Set(values)].sort().slice(0, COUNT_CEILING);
	return { values: distinct, ...countedTo(distinct.length, COUNT_CEILING) };
}

/** Returns the count of a read with `skipCount`: the records a page returned, against the page's size. */
export const skippedCount = (returned: number, page: Pick<TReadPage, "limit">): TCounted => countedTo(returned, page.limit);

/** The start of the refusal of a read `read` of the type `label` that compares a field the type doesn't declare. */
export const undeclaredComparePrefix = (read: string, label: string): string => `${read}(${label}) doesn't compare`;

/** Returns the text that refuses a filter or a sort on fields a type doesn't compare. It names the compared fields, and the
 *  named fields a search reads. */
export function undeclaredRefusal(read: string, label: string, undeclared: readonly string[], compared: readonly string[], searched: readonly string[]): string {
	return `${undeclaredComparePrefix(read, label)} ${undeclared.join(", ")}. It compares ${compared.join(", ")}.${searchNoteOf(undeclared, searched)}`;
}

/** The note of a refusal whose fields a text search reads, which names the search as the route that reaches them. */
function searchNoteOf(fields: readonly string[], searched: readonly string[]): string {
	const bySearch = fields.filter((field) => searched.includes(field));
	return bySearch.length > 0 ? ` ${bySearch.join(", ")} ${bySearch.length === 1 ? "is" : "are"} indexed for text search: use a textQuery with the words to find.` : "";
}

/** Why a read is refused for ordering by a field outside its type's sortable fields, naming the fields that order its records. */
export const unsortedRefusal = (label: string, sortBy: string, sortable: readonly string[], searched: readonly string[]): string =>
	`${READ_RECORDS}(${label}) doesn't order by ${sortBy}, which isn't one of its type's sort fields. It orders by ${sortable.join(", ")}.${searchNoteOf([sortBy], searched)}`;

/** Returns the routes that reach a type's records without a search: its compared fields, its relations and its id field. */
function routesOf(surface: TQuerySurface, id: string): string {
	const compared = reachedBy(surface, REACHED_BY.filter);
	const pointing = pointsThrough(surface);
	return `${compared.length > 0 ? `Compared by a filter: ${compared.join(", ")}.` : "A filter doesn't compare a field of it."} ${pointing.length > 0 ? `A filter names by its id the record at the other end of: ${pointing.join(", ")}.` : "A filter doesn't name a record at the other end of it by id."} ${addressedBySaid(id)}`;
}

/** The statement of the id field that addresses a record of a type, which the routes of a refused search name. */
export const addressedBySaid = (id: string): string => `Addressed by: ${id}.`;

/** Returns the text that refuses a term on a type whose fields a search doesn't read, with the routes that reach the type. */
export function unsearchedRefusal(read: string, label: string, surface: TQuerySurface, id: string): string {
	return `${read}(${label}): a search doesn't read a field of this type. ${routesOf(surface, id)}`;
}

/** The statement that a store doesn't search text, which starts its refusal of a term read of the type `label`, or of every type. */
export const unsearchingSaid = (label: string | undefined): string => `${READ_RECORDS}(${label ?? "every type"}): this store doesn't search text.`;

/** Returns the text that refuses a term in a store that doesn't search text, with the routes that reach the type. */
export function unsearchingRefusal(label: string | undefined, declared: TReadDeclaration | undefined): string {
	const routes =
		label !== undefined && declared ? routesOf(declared.surface, declared.id) : "It reads a type by its filters, named records, and the records that reference a record.";
	return `${unsearchingSaid(label)} ${routes}`;
}

/** The start of the refusal of relations the store doesn't hold, which names each of them. */
export const unheldRelationStart = (unheld: readonly string[]): string =>
	`a relation named ${unheld.map((relation) => `"${relation}"`).join(", ")} doesn't reach a record in this graph.`;

/** Returns the text that refuses relations the store doesn't hold, with the relations it holds. */
export function unheldRelationRefusal(unheld: readonly string[], held: readonly string[]): string {
	const holds = held.length > 0 ? `The relations it holds: ${[...held].sort().join(", ")}` : "It doesn't hold a relation.";
	return `${unheldRelationStart(unheld)} ${holds}`;
}

/** The refusal of a read of a type the store doesn't hold, with the types it holds, in the order they are given. */
export const notHeldTypeRefusal = (label: string, held: readonly string[]): string =>
	`${READ_RECORDS} reads a type this store holds, and ${label} isn't one of them. It holds ${held.join(", ")}`;

/** Returns the types a store holds and, for each, the fields a filter compares, the relations it names and what classifies each relation, from
 *  each type's query surface. */
export const surfaceFilterable = (types: readonly string[], surfaceOf: (label: string) => TQuerySurface | undefined): TFilterable => ({
	types,
	fieldsOf: (label) => {
		const surface = surfaceOf(label);
		return surface === undefined ? [] : [...reachedBy(surface, REACHED_BY.filter), ...Object.keys(surface.references)];
	},
	relsOf: (label) => {
		const surface = surfaceOf(label);
		return surface === undefined ? {} : surface.rels;
	},
});

/** Returns the types the declarations hold and, for each, the fields a filter compares and the relations it names. */
export const filterableOf = (declarations: Pick<TReadDeclarations, "types" | "of">): TFilterable =>
	surfaceFilterable(declarations.types, (label) => declarations.of(label)?.surface);

/** Returns the text that refuses a filter whose `beneath` names a relation that isn't beneath the relation it compares. */
export const notBeneathRefusal = (label: string, relation: string, predicate: string): string =>
	`the filter on ${label}.${predicate} lists ${relation} beneath it, and ${relation} isn't a sub-property of ${predicate} that a ${label} record states. List in beneath only such sub-properties`;

/** Returns the refusal of the first of `filters` that lists beneath its relation one that isn't, or undefined where each lists its relation's own sub-properties. */
export function beneathRefusal({ label, rels }: TQuerySurface, filters: readonly Pick<TSearchCondition, "predicate" | "beneath">[]): string | undefined {
	for (const { predicate, beneath } of filters) {
		if (beneath === undefined) continue;
		const held = relationsBeneath(predicate, rels);
		const other = beneath.find((relation) => !held.includes(relation));
		if (other !== undefined) return notBeneathRefusal(label, other, predicate);
	}
	return undefined;
}

/** Returns the text that refuses a comparison other than `eq` or `in` on a relation. */
export const relationOperatorRefusal = (label: string, relation: string, operator: string): string =>
	`${label}.${relation} is a relation: a filter names the record at its other end with eq or in, not ${operator}`;

/** The refusal of a filter or a sort in a read that names no type. */
export const UNLABELLED_COMPARE_REFUSAL = `${READ_RECORDS} compares a filter and a sort against one type's properties: name the type of the records in label`;

/** The refusal of a read that names no type, term, reference, id prefix or named records. */
export const NOTHING_NAMED = `${READ_RECORDS} reads one type, a term across the types a search reads, the records whose id starts with a prefix, the records that reference a record or that records reference, or named records: name a label, a textQuery, an idPrefix, references, referencedBy, reachedFrom or named`;

/** The text that refuses a `reachedFrom` read whose records hold more than `MAX_REACHED_EDGES` edges through its relations. */
export const REACHED_EDGES_REFUSAL = `${READ_RECORDS} follows at most ${MAX_REACHED_EDGES} edges in one reachedFrom read, and the records named here have more than that through the relations followed. Name fewer records in each read, or list the relations to follow in via.`;

/** The refusal of a read of a whole record, or of a write that reads the edges a record holds, where the record holds more than `MAX_REACHED_EDGES` edges of the relations read. */
export const everyEdgeRefusal = ({ label, id }: { label: string; id: string }, held: number): string =>
	`${label}(${id}) holds ${held} edges of the relations read, and a read of a whole record or a write reads at most ${MAX_REACHED_EDGES} edges of one record. Read the record's edges in pages with referencedBy.`;

/** The refusal of a `reachedFrom` read that names more than `MAX_REACHING_RECORDS` records. */
export const reachingOverLimitRefusal = (named: number): string =>
	`${READ_RECORDS} follows the edges of 1 to ${MAX_REACHING_RECORDS} records in one reachedFrom read, and this read names ${named}. Read the records in several reads of ${MAX_REACHING_RECORDS} records`;

/** The refusal of a `reachedFrom` read that states a selection, a narrowing or an order. */
export const reachingStatedRefusal = (stated: readonly string[]): string =>
	`${READ_RECORDS} reads every record that the records of reachedFrom reach, in the order of their types and ids, and this read states ${stated.join(", ")}. Leave them out of a reachedFrom read`;

/** Returns the text that refuses a `reachedFrom` read, or undefined where the read is read. The read names at most
 *  `MAX_REACHING_RECORDS` records, reads every record they reach in the order of their types and ids, and doesn't state another
 *  selection, a narrowing or an order. */
function reachingRefusal(query: TStatedQuery): string | undefined {
	const { reachedFrom } = query;
	if (!reachedFrom) return undefined;
	if (reachedFrom.records.length > MAX_REACHING_RECORDS) return reachingOverLimitRefusal(reachedFrom.records.length);
	const { label, filters, window, withoutRecalled, textQuery, sortBy, named, references, referencedBy } = query;
	const perType = query.bound.per === BOUND_PER.type ? query.bound : undefined;
	const stated = Object.entries({
		label,
		window,
		withoutRecalled,
		textQuery,
		sortBy,
		[BOUND_PER_FIELD]: perType,
		named,
		references,
		referencedBy,
		...(filters.length > 0 ? { filters } : {}),
	}).flatMap(([field, value]) => (value === undefined ? [] : [field]));
	return stated.length === 0 ? undefined : reachingStatedRefusal(stated);
}

/** The refusal of an `idPrefix` read that names no type in `types`. */
export const ID_PREFIX_TYPES_REFUSAL = `${READ_RECORDS} reads the records whose id starts with idPrefix across the types it names: name them in types`;

/** The refusal of an `idPrefix` read that states a selection, a narrowing, an order or a paging field that the read leaves out. */
export const idPrefixStatedRefusal = (stated: readonly string[]): string =>
	`${READ_RECORDS} reads one page of the records whose id starts with idPrefix, shortest id first, and this read states ${stated.join(", ")}. Leave them out of an idPrefix read`;

/** The refusal of an `idPrefix` read whose limit is outside 1 to `MAX_ID_PREFIX_ROWS`. */
export const idPrefixLimitRefusal = (limit: number): string =>
	`${READ_RECORDS} reads 1 to ${MAX_ID_PREFIX_ROWS} records whose id starts with idPrefix, and this read states a limit of ${limit}. State a smaller limit, or a longer idPrefix`;

/** The refusal of an `idPrefix` read of types the store doesn't hold, with the types it holds, in the order they are given. */
export const unheldTypesRefusal = (unheld: readonly string[], held: readonly string[]): string =>
	`${READ_RECORDS} reads types this store holds, and it doesn't hold ${unheld.join(", ")}. It holds ${held.join(", ")}`;

/** Returns the text that refuses an `idPrefix` read, or undefined where the store reads it. The read names its types in `types`, each a
 *  type the store holds, reads one page of 1 to `MAX_ID_PREFIX_ROWS` records from its first, ordered by the length of the id, and doesn't
 *  state another selection, a narrowing or an order. */
function idPrefixRefusal(query: TStatedQuery, reach: TReadReach): string | undefined {
	const { idPrefix, types, label, filters, textQuery, sortBy, named, references, referencedBy, reachedFrom, after, offset, bound } = query;
	if (idPrefix === undefined) return undefined;
	if (types === undefined || types.length === 0) return ID_PREFIX_TYPES_REFUSAL;
	const perType = bound.per === BOUND_PER.type ? bound : undefined;
	const others = { label, textQuery, sortBy, named, references, referencedBy, reachedFrom, after, [BOUND_PER_FIELD]: perType, ...(offset > 0 ? { offset } : {}) };
	const stated = Object.entries({ ...others, ...(filters.length > 0 ? { filters } : {}) }).flatMap(([field, value]) => (value === undefined ? [] : [field]));
	if (stated.length > 0) return idPrefixStatedRefusal(stated);
	if (bound.limit > MAX_ID_PREFIX_ROWS) return idPrefixLimitRefusal(bound.limit);
	const unheld = types.filter((type) => !reach.types.includes(type));
	return unheld.length === 0 ? undefined : unheldTypesRefusal(unheld, [...reach.types].sort());
}

/** Returns the text that refuses a page of `label` in `THREAD_ORDER`, where the type doesn't thread its records. */
export const unthreadedRefusal = (label: string): string =>
	`${label} doesn't declare an edge that threads its records under each other, so its page isn't ordered by thread (${THREAD_ORDER})`;

/** Returns the text that refuses a sort by `sortBy` of the records that the field `selection` of a read selects. */
export const selfOrderedRefusal = (selection: TSelfOrdered, sortBy: string): string =>
	`${READ_RECORDS} states the order of the records that ${selection} selects, and this read states sortBy ${sortBy}. Leave sortBy out`;

/**
 * Returns the text of the refusal of a read the store doesn't reach, or undefined where the store reaches it. A store
 * rejects such a read with this text, so a reader is refused alike by every store, and the text names the routes that do
 * reach the records.
 */
export function readRefusal(query: TGraphQuery, declarations: Pick<TReadDeclarations, "of">, reach: TReadReach): string | undefined {
	const stated = statedQuery(query);
	const { label, textQuery, references, referencedBy, reachedFrom, named, owned, filters, sortBy } = stated;
	const keyset = keysetRefusal(query);
	if (keyset !== undefined) return keyset;
	const cards = cardPageRefusal(query);
	if (cards !== undefined) return cards;
	const reaching = reachingRefusal(stated) ?? idPrefixRefusal(stated, reach);
	if (reaching !== undefined) return reaching;
	const placing = placingRefusal(query);
	if (placing !== undefined) return placing;
	const selfOrdered = selfOrderedBy(stated);
	if (selfOrdered !== undefined && sortBy !== undefined) return selfOrderedRefusal(selfOrdered, sortBy);
	if (label === undefined && textQuery === undefined && stated.idPrefix === undefined && !references && !referencedBy && !reachedFrom && !named) return NOTHING_NAMED;
	if (named && label === undefined) return `${READ_RECORDS} reads the named records of one type: name their type in label`;
	if (owned && !named) return OWNED_WITHOUT_NAMED_REFUSAL;
	const unheld = [references, referencedBy, reachedFrom].flatMap((read) => (read?.via === undefined ? [] : read.via)).filter((relation) => !reach.relations.includes(relation));
	if (unheld.length > 0) return unheldRelationRefusal(unheld, reach.relations);
	if (label === undefined) {
		if (filters.length > 0 || sortBy !== undefined) return UNLABELLED_COMPARE_REFUSAL;
		return textQuery !== undefined && !reach.search ? unsearchingRefusal(undefined, undefined) : undefined;
	}
	const notHeld = notHeldTypeRefusal(label, [...reach.types].sort());
	if (!reach.types.includes(label)) return notHeld;
	const declared = declarations.of(label);
	if (!declared) return notHeld;
	const { surface } = declared;
	const compared = reachedBy(surface, REACHED_BY.filter);
	const relations = Object.keys(surface.references);
	const searched = reach.search ? reachedBy(surface, REACHED_BY.search) : [];
	const filterable = [...compared, ...relations];
	const undeclared = unique(filters.map(({ predicate }) => predicate).filter((field) => !filterable.includes(field)));
	if (undeclared.length > 0) return undeclaredRefusal(READ_RECORDS, label, undeclared, filterable, searched);
	if (sortBy === THREAD_ORDER) {
		if (threadEdgesOf(declared.concern).length === 0) return unthreadedRefusal(label);
	} else if (sortBy !== undefined && !declared.sortable.includes(sortBy)) return unsortedRefusal(label, sortBy, declared.sortable, searched);
	const notBeneath = beneathRefusal(surface, filters);
	if (notBeneath) return notBeneath;
	const comparedRelation = filters.find(({ predicate, operator }) => relations.includes(predicate) && operator !== "eq" && operator !== "in");
	if (comparedRelation) return relationOperatorRefusal(label, comparedRelation.predicate, comparedRelation.operator);
	if (textQuery === undefined) return undefined;
	if (!reach.search) return unsearchingRefusal(label, declared);
	return reachedBy(surface, REACHED_BY.search).length > 0 ? undefined : unsearchedRefusal(READ_RECORDS, label, surface, declared.id);
}

/** Returns the text that refuses a card page beyond `MAX_CARD_PAGE_ROWS` records, a card page of each type's first records, or a card
 *  page that projects fields, since a card reads its record's edges and bodies whatever fields a page projects. */
export function cardPageRefusal({ present, bound, fields }: TGraphQuery): string | undefined {
	if (present !== READ_PRESENTATION.card) return undefined;
	if (fields !== undefined) return CARD_FIELDS_REFUSAL;
	if (bound.per === BOUND_PER.type) return `${READ_RECORDS} presents cards for one page, and a bound per type reads a page of each type: state a bound per page`;
	const { limit } = bound;
	if (limit > MAX_CARD_PAGE_ROWS)
		return `${READ_RECORDS} presents a page of 1 to ${MAX_CARD_PAGE_ROWS} records as cards, and this read states a limit of ${limit}. Read the records as several pages.`;
	return undefined;
}

/** The part of a refusal that states a read which doesn't name its type. */
export const WITHOUT_LABEL_STATED = "a read without a label";

/** The message for a read that states the position of a record and each of `states`, by which it isn't a read of one type in the order of a sort or of its names. */
export const placingStatedRefusal = (states: readonly string[]): string =>
	`${READ_RECORDS} states the position of the record that placing names among the records of one type, and this read states ${states.join(", ")}. Name the type in label, and leave out the rest`;

/** Returns why a read that states `placing` isn't read, or undefined where it is. */
function placingRefusal({ placing, label, bound, textQuery, references, referencedBy, reachedFrom, idPrefix, after }: TGraphQuery): string | undefined {
	if (placing === undefined) return undefined;
	const others = { textQuery, references, referencedBy, reachedFrom, idPrefix, after, [BOUND_PER_FIELD]: bound.per === BOUND_PER.type ? bound : undefined };
	const stated = [...(label === undefined ? [WITHOUT_LABEL_STATED] : []), ...Object.entries(others).flatMap(([field, value]) => (value === undefined ? [] : [field]))];
	return stated.length === 0 ? undefined : placingStatedRefusal(stated);
}

/** The part of a keyset refusal that states a read which doesn't sort its page ascending. */
export const NOT_ASCENDING_STATED = "a sort that isn't ascending";

/** The part of a keyset refusal that states an offset, which a page after an id doesn't take. */
export const offsetStated = (offset: number): string => `an offset of ${offset}`;

/** The message for a read after an id that states each of `states`, the parts of the read that order or window its page another way. */
export const keysetStatedRefusal = (states: readonly string[]): string =>
	`${READ_RECORDS} reads the page after an id of one type, in the order of its ids, ascending, and this read states ${states.join(", ")}. Name the type in label, state sortOrder asc, and leave out the rest`;

/** Returns why a read that states `after` isn't read, or undefined where it is. A page after an id is a page of one type in the order
 *  of its ids, ascending, so a read that orders or windows its page another way doesn't state it. */
export function keysetRefusal({
	after,
	label,
	sortBy,
	sortOrder,
	offset,
	bound,
	named,
	textQuery,
	references,
	referencedBy,
	reachedFrom,
}: TGraphQueryFields & { bound?: TPageBound }): string | undefined {
	if (after === undefined) return undefined;
	// A read after an id orders and windows its page by the id alone, so each of these, which order or window a page, is refused.
	const perType = bound?.per === BOUND_PER.type ? bound : undefined;
	const ordering = { sortBy, [BOUND_PER_FIELD]: perType, named, textQuery, references, referencedBy, reachedFrom };
	const other = [
		...(label === undefined ? [WITHOUT_LABEL_STATED] : []),
		...(sortOrder === SortOrderSchema.enum.asc ? [] : [NOT_ASCENDING_STATED]),
		...(offset === undefined || offset === 0 ? [] : [offsetStated(offset)]),
		...Object.entries(ordering).flatMap(([field, stated]) => (stated === undefined ? [] : [field])),
	];
	return other.length === 0 ? undefined : keysetStatedRefusal(other);
}

const ID_ASCENDING: TOrderKey = { key: ORDER_KEY.id, order: "asc" };
const TYPE_ASCENDING: TOrderKey = { key: ORDER_KEY.type, order: "asc" };
const SCORE_ASCENDING: TOrderKey = { key: ORDER_KEY.score, order: "asc" };

/**
 * Returns the keys that order a read's page. The last key is the record's `@id`, so each record holds one position, or for an
 * `idPrefix` read its type, which orders by the length of the id, then the id. A named read that states no sort orders by the order of `named`. A term orders by type and score, and a reference read by type, and then by score
 * where a term narrows it. A page of one type orders by its sort field, or by `defaultSort`, with ties in the same direction.
 */
export function readOrder(
	query: Pick<TStatedQuery, "named" | "references" | "referencedBy" | "reachedFrom" | "textQuery" | "sortBy" | "sortOrder" | "after" | "idPrefix">,
	defaultSort: string | undefined,
): TOrderKey[] {
	if (query.after !== undefined) return [ID_ASCENDING];
	if (query.idPrefix !== undefined) return [{ key: ORDER_KEY.idLength, order: "asc" }, ID_ASCENDING, TYPE_ASCENDING];
	if (query.named && query.sortBy === undefined) return [{ key: ORDER_KEY.named, order: "asc" }, ID_ASCENDING];
	if (query.textQuery !== undefined) return [TYPE_ASCENDING, SCORE_ASCENDING, ID_ASCENDING];
	if (query.references || query.referencedBy || query.reachedFrom) return [TYPE_ASCENDING, ID_ASCENDING];
	if (query.sortBy === THREAD_ORDER) return [{ key: THREAD_ORDER, order: "desc" }, ID_ASCENDING];
	const key = query.sortBy ?? defaultSort;
	if (key === undefined)
		throw new Error(`${READ_RECORDS} needs a field to sort a page of one type by, and this read sets no sortBy and its type declares no default sort. Set sortBy.`);
	return [
		{ key, order: query.sortOrder },
		{ key: ORDER_KEY.id, order: query.sortOrder },
	];
}

/** One edge of a held record: its relation, and the type and id of the record at its other end. */
type THeldEdge = { rel: string; label: string; id: string };

/** A record as a store of quads holds it: its id, its type, its fields, its edges and its level. */
export type THeldRecord = { id: string; label: string; fields: Record<string, unknown>; edges: THeldEdge[]; level: unknown };

/** Returns the records a set of quads describes, in the order their subjects first appear. A quad that states the type of its
 *  object is an edge. A record's level is its `accessLevel` field, or else the level of its quads. */
export function recordsOfQuads(quads: readonly TQuad[]): THeldRecord[] {
	const held = new Map<string, THeldRecord>();
	for (const quad of quads) {
		const key = subjectKey(quad);
		let record = held.get(key);
		if (!record) {
			record = { id: quad.subject, label: quad.namedGraph, fields: {}, edges: [], level: quad.accessLevel };
			held.set(key, record);
		}
		if (quad.objectType) record.edges.push({ rel: quad.predicate, label: quad.objectType, id: String(quad.object) });
		else record.fields[quad.predicate] = quad.object;
	}
	return [...held.values()].map((record) => ({ ...record, level: record.fields[LinkRelations.ACCESS_LEVEL.rel] ?? record.level }));
}

/** Returns `quads` without those of a record outside `window`. */
export function quadsInWindow(quads: readonly TQuad[], window: TTimeWindow | undefined, declarations: Pick<TReadDeclarations, "of">, accessed?: TAccessed): readonly TQuad[] {
	if (window === undefined) return quads;
	const held = new Set(
		recordsOfQuads(quads)
			.filter(inWindow(window, declarations, accessed))
			.map(({ label, id }) => recordKeyOf(label, id)),
	);
	return quads.filter(({ namedGraph, subject }) => held.has(recordKeyOf(namedGraph, subject)));
}

/** Returns `records` with each record after those among them that its edges reach, as a store that refuses an edge to a record it doesn't hold is given them.
 *  Records whose edges reach each other in a cycle follow the order `records` states them in. */
export function targetsFirst(records: readonly THeldRecord[]): THeldRecord[] {
	const unplaced = new Map(records.map((record) => [recordKeyOf(record.label, record.id), record]));
	const placed = (key: string): THeldRecord[] => {
		const record = unplaced.get(key);
		if (record === undefined) return [];
		unplaced.delete(key);
		return [...record.edges.flatMap(({ label, id }) => placed(recordKeyOf(label, id))), record];
	};
	return [...unplaced.keys()].flatMap(placed);
}

/** A record a read reached, with the relations that reached it on a reference read, or each edge that reached it on a
 *  `reachedFrom` read. */
type TReached = { record: THeldRecord; via?: string[]; from?: TReachingEdge[] };

/** Returns the edges that reach a record of a `reachedFrom` read in the order every store states them: by the type, the id and
 *  the relation of each. */
export const inReachingOrder = (edges: readonly TReachingEdge[]): TReachingEdge[] =>
	[...edges].sort((a, b) => compareHeld(a.label, b.label) || compareHeld(a.id, b.id) || compareHeld(a.rel, b.rel));

/** The key of a record of `label` `id` in a map of records of several types. */
export const recordKeyOf = (label: string, id: string): string => `${label}\u0000${id}`;

/** Returns the relations of `edges` that end at `label` `id`, through the relations `via` names or every relation. */
const relationsTo = (edges: readonly THeldEdge[], label: string, id: string, via: readonly string[] | undefined): string[] =>
	unique(edges.filter((edge) => edge.label === label && edge.id === id && (!via || via.includes(edge.rel))).map(({ rel }) => rel));

/** Returns the edges of `label` whose targets its records own. A type the declarations don't hold doesn't own a record. */
export function ownedEdges(declarations: Pick<TReadDeclarations, "of">, label: string): string[] {
	const declared = declarations.of(label);
	return declared === undefined ? [] : Object.entries(declared.edges).flatMap(([key, { owns }]) => (owns ? [key] : []));
}

/** Returns each record `record` owns that `held` returns, as `nodeOf` renders it, in a list under the key of the edge that owns it. */
function partsOf(
	record: THeldRecord,
	declarations: Pick<TReadDeclarations, "of">,
	held: (label: string, id: string) => THeldRecord | undefined,
	nodeOf: (part: THeldRecord) => Record<string, unknown>,
): Record<string, unknown[]> {
	const parts = ownedEdges(declarations, record.label).map((key) => {
		const owned = record.edges.filter(({ rel }) => rel === key).flatMap(({ label, id }) => [held(label, id)].flatMap((part) => (part ? [nodeOf(part)] : [])));
		return [key, owned] as const;
	});
	return Object.fromEntries(parts.filter(([, owned]) => owned.length > 0));
}

/** Returns the reference a record's edge reaches where the store doesn't hold the target: a record of the target's type and id
 *  without fields, at the level of the record that holds the edge, which a read returns as the target's `@id` and `@type`, as a
 *  store that holds the reference returns it. */
const referenceOf = ({ label, id }: THeldEdge, level: unknown): THeldRecord => ({ id, label, fields: {}, edges: [], level });

/** One edge of a held record that a read follows, and the record at its other end, or its reference where the records don't
 *  hold it. */
type TFollowedEdge = { source: THeldRecord; edge: THeldEdge; target: THeldRecord };

/** Returns the edges of the records `records` names that `byKey` holds, through the relations `via` names or every relation, each
 *  with the record it reaches, grouped by that record. A record named twice is followed once. */
function followedEdges(byKey: ReadonlyMap<string, THeldRecord>, { records, via }: TReachingRecords): TFollowedEdge[][] {
	const followed = unique(records.map(({ label, id }) => recordKeyOf(label, id))).flatMap((key) => {
		const source = byKey.get(key);
		if (!source) return [];
		return source.edges.flatMap((edge) =>
			via && !via.includes(edge.rel) ? [] : [{ source, edge, target: byKey.get(recordKeyOf(edge.label, edge.id)) ?? referenceOf(edge, source.level) }],
		);
	});
	return [...Map.groupBy(followed, ({ edge }) => recordKeyOf(edge.label, edge.id)).values()];
}

/** Returns the records a read names before its narrowing: its named records in order, the records that reference a record or
 *  that records reference, a target the store doesn't hold as its reference, or the records of its type. Throws
 *  `REACHED_EDGES_REFUSAL` where the records of a `reachedFrom` read hold more than `MAX_REACHED_EDGES` edges it follows. */
function reached(records: readonly THeldRecord[], query: TGraphQuery): TReached[] {
	const byKey = new Map(records.map((record) => [recordKeyOf(record.label, record.id), record]));
	const { label, named, references, referencedBy, reachedFrom } = query;
	if (named && label !== undefined) return named.flatMap((id) => [byKey.get(recordKeyOf(label, id))].flatMap((record) => (record ? [{ record }] : [])));
	if (references)
		return records.flatMap((record) => {
			const via = relationsTo(record.edges, references.label, references.id, references.via);
			return via.length > 0 ? [{ record, via }] : [];
		});
	if (referencedBy)
		return followedEdges(byKey, { records: [referencedBy], via: referencedBy.via }).map((held) => ({
			record: itemAt(held, 0).target,
			via: unique(held.map(({ edge }) => edge.rel)),
		}));
	if (reachedFrom) {
		const followed = followedEdges(byKey, reachedFrom);
		if (followed.flat().length > MAX_REACHED_EDGES) throw new Error(REACHED_EDGES_REFUSAL);
		return followed.map((held) => ({
			record: itemAt(held, 0).target,
			from: inReachingOrder(held.map(({ source, edge }) => ({ rel: edge.rel, label: source.label, id: source.id }))),
		}));
	}
	const { idPrefix, types } = query;
	if (idPrefix !== undefined) {
		const prefixed: TSearchCondition = { predicate: ORDER_KEY.id, operator: "startsWith", value: idPrefix };
		return records.filter((record) => types?.includes(record.label) === true && satisfies(record.id, prefixed)).map((record) => ({ record }));
	}
	return records.filter((record) => record.label === label).map((record) => ({ record }));
}

/** Returns whether a record satisfies a filter of a read of `label`, whose relations reach the ranges `references` states among the types `persisted`: a field by its value, and a
 *  relation, with those the filter states beneath it, by the targets the filter names (`filterTargets`). */
function filterOf(
	filter: TSearchCondition,
	label: string,
	references: TQuerySurface["references"],
	persisted: readonly string[],
	rels?: Readonly<Record<string, string>>,
): (record: THeldRecord) => boolean {
	if (filter.predicate === SPATIAL_CELL_FIELD && coordinateFieldsOf(rels) !== undefined) {
		return (record) => satisfies(positionFromFields(record.fields, rels)?.cellKey, filter);
	}
	if (!(filter.predicate in references)) return (record) => satisfies(record.fields[filter.predicate], filter);
	const compared = comparedRelations(references, filter).map(({ relation, ranges }) => ({
		relation,
		targets: filterTargets(label, relation, ranges, persisted, valuesNamed(filter)),
	}));
	return (record) =>
		compared.some(({ relation, targets: { records, ids, open } }) => {
			const reaches = (edge: THeldEdge): boolean => edge.rel === relation && (ids.includes(edge.id) || records.some((named) => named.label === edge.label && named.id === edge.id));
			return record.edges.some(reaches) || (open && [record.fields[relation]].flat().some((one) => typeof one === "string" && ids.includes(one)));
		});
}

/** Returns the reached records of one type in `THREAD_ORDER`, each threaded under the records of its type its thread edges reach. */
function inThreadOrder(reachedRecords: readonly TReached[], { concern, defaultSort }: TReadDeclaration): TReached[] {
	const threads = threadEdgesOf(concern);
	return threadOrdered(
		reachedRecords.map((one) => ({
			id: one.record.id,
			time: one.record.fields[defaultSort],
			parents: one.record.edges.filter((edge) => threads.includes(edge.rel) && edge.label === one.record.label).map((edge) => edge.id),
			one,
		})),
	).map(({ one }) => one);
}

/** Returns a comparison of two reached records by the read's order keys. */
const byOrder = (keys: readonly TOrderKey[]): ((a: TReached, b: TReached) => number) =>
	compareByOrder<TReached>(keys, (key, { record }) =>
		key === ORDER_KEY.id ? record.id : key === ORDER_KEY.idLength ? idLength(record.id) : key === ORDER_KEY.type ? record.label : record.fields[key],
	);

/** Returns the records an `idPrefix` read ranks: each type's first `ID_PREFIX_REACH` reached records in the order of their ids. */
const firstIdsOfEachType = (reachedRecords: readonly TReached[]): TReached[] =>
	[...Map.groupBy(reachedRecords, ({ record }) => record.label).values()].flatMap((ofType) =>
		ofType.sort((a, b) => compareHeld(a.record.id, b.record.id)).slice(0, ID_PREFIX_REACH),
	);

/** Returns the page of an `idPrefix` read from the pages that several stores returned for it, each over the types it holds: their records
 *  in the read's order, the first `bound.limit` of them, and the count of every one, to the read's ceiling. */
export function idPrefixPageOf(pages: readonly TRecordsPage[], read: TGraphQuery): TRecordsPage {
	const query = statedQuery(read);
	const order = readOrder(query, undefined);
	const keyOf = (key: string, vertex: Record<string, unknown>): unknown =>
		key === ORDER_KEY.type ? vertex[ORDER_KEY.type] : key === ORDER_KEY.idLength ? idLength(readIdOf(vertex)) : readIdOf(vertex);
	const vertices = pages
		.flatMap((page) => page.vertices)
		.sort(compareByOrder(order, keyOf))
		.slice(0, query.bound.limit);
	const matched = pages.reduce((sum, page) => sum + page.total, 0);
	return { vertices, ...(query.skipCount ? skippedCount(vertices.length, readPage(query)) : heldCount(matched, countCeiling(query))), order };
}

/**
 * Returns a page of the records a set of held records holds for a read. The in-memory store and the device store read
 * through this derivation, so their pages hold the same records in the same order. Throws the text of `readRefusal` for a
 * read the declarations don't reach, and a store of held records doesn't search text. `accessed` names the records of a window of
 * accesses, where the store records them.
 */
export function readFromRecords(records: readonly THeldRecord[], read: TGraphQuery, declarations: TReadDeclarations, accessed?: TAccessed): TRecordsPage {
	const query = statedQuery(read);
	const refusal = readRefusal(query, declarations, { search: false, types: declarations.types, relations: declarations.relations });
	if (refusal) throw new Error(refusal);
	const page = readPage(query);
	const ceiling = countCeiling(query);
	const declared = query.label === undefined ? undefined : declarations.of(query.label);
	const { label } = query;
	const filters =
		label === undefined || declared === undefined ? [] : query.filters.map((filter) => filterOf(filter, label, declared.surface.references, declarations.types, declared.rels));
	const within = query.window === undefined ? () => true : inWindow(query.window, declarations, accessed);
	const stands = query.withoutRecalled === true ? standing(declarations) : () => true;
	const order = readOrder(query, declared?.defaultSort);
	// The caller's bound already applies to `records`, among them the records the read names or follows, so the level the read states selects its page alone.
	const selected = readableBy<never>({ ceiling: undefined }, query.accessLevel);
	const narrowed = reached(records, query).filter(
		({ record }) =>
			(query.label === undefined || record.label === query.label) &&
			filters.every((holds) => holds(record)) &&
			within(record) &&
			stands(record) &&
			isReadable(selected, { level: record.level, label: record.label }) &&
			(query.after === undefined || compareHeld(record.id, query.after) > 0),
	);
	const ranked = query.idPrefix === undefined ? narrowed : firstIdsOfEachType(narrowed);
	const matched =
		query.named && query.sortBy === undefined ? ranked : query.sortBy === THREAD_ORDER && declared !== undefined ? inThreadOrder(ranked, declared) : ranked.sort(byOrder(order));
	const byKey = new Map(records.map((record) => [recordKeyOf(record.label, record.id), record]));
	// The subject of a record's quads is its id, so each record states its declared id field, also where the quads of a read
	// don't include that field.
	// A page states the first edges of each record, and a read of whole records every edge of each, since its caller writes what it reads.
	const statedEdges = (record: THeldRecord): readonly THeldEdge[] => {
		if (!query.owned) return firstEdges(record.edges, ({ rel }) => rel, declarations.of(record.label)?.surface, OUTGOING_EDGE_LIMIT).first;
		if (record.edges.length > MAX_REACHED_EDGES) throw new Error(everyEdgeRefusal(record, record.edges.length));
		return record.edges;
	};
	const omittedOf = (shown: readonly TReached[]): Pick<TRecordsPage, "omittedEdges"> => {
		const omitted = query.owned
			? []
			: shown.flatMap(({ record }) => (record.edges.length > OUTGOING_EDGE_LIMIT ? [[declarations.idOf(record), record.edges.length - OUTGOING_EDGE_LIMIT] as const] : []));
		return omitted.length === 0 ? {} : { omittedEdges: Object.fromEntries(omitted) };
	};
	const nodeOf = (record: THeldRecord): Record<string, unknown> => {
		const idField = declarations.of(record.label)?.id;
		return {
			...(idField === undefined ? {} : { [idField]: record.id }),
			...recordNode(record.fields, statedEdges(record)),
			...(query.owned ? partsOf(record, declarations, (label, id) => byKey.get(recordKeyOf(label, id)), nodeOf) : {}),
			"@id": declarations.idOf(record),
			"@type": record.label,
		};
	};
	const vertexOf = ({ record, via, from }: TReached): Record<string, unknown> => ({
		...nodeOf(record),
		...(via ? { [VIA_FIELD]: via } : {}),
		...(from ? { [FROM_FIELD]: from } : {}),
	});
	if (page.per === BOUND_PER.type) {
		const byType = Map.groupBy(matched, (one) => one.record.label);
		const kept = [...byType.values()].flatMap((ofType) => ofType.slice(0, page.limit));
		const perType = Object.fromEntries(
			[...byType].map(([type, ofType]) => [type, query.skipCount ? skippedCount(Math.min(ofType.length, page.limit), page) : heldCount(ofType.length, ceiling)]),
		);
		return { vertices: kept.map(vertexOf), ...(query.skipCount ? skippedCount(kept.length, page) : heldCount(narrowed.length, ceiling)), order, perType, ...omittedOf(kept) };
	}
	const shown = matched.slice(page.offset, page.offset + page.limit);
	const vertices = shown.map(vertexOf);
	const placed = query.placing === undefined ? -1 : matched.slice(0, ceiling).findIndex(({ record }) => record.id === query.placing);
	return {
		vertices,
		...(query.skipCount ? skippedCount(vertices.length, page) : heldCount(narrowed.length, ceiling)),
		order,
		...(placed === -1 ? {} : { placed }),
		...omittedOf(shown),
	};
}
