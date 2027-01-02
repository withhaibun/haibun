/**
 * Derives a unit's parts from the node a caller states and the declarations of its types. Each record the node embeds under an
 * edge its type declares `owns` is a part, transitively, and the node's record is the last part, so a store writes what a record
 * owns before the record and its edges to them. A reference names its target by its typed CURIE, and an embedded record states its
 * type. A target whose type isn't one the edge reaches is refused, whichever way the node states it (`reaches`). Each part's edges take their targets from the declaration (`edgeWriteOf`): an edge the type
 * declares `reference` reaches a record the store may not hold yet, another a record the store holds or the unit writes, an edge it
 * declares `functional` replaces the record's edge to any other, and an edge to an owned part reaches the part the unit writes. A node that embeds a record under an edge its type
 * doesn't declare `owns` is refused.
 */
import { isVocabularyEdge } from "../../domains/hypermedia.js";
import { hasRecordAddress, recordOfIri } from "./record-iri.js";
import type { z } from "zod";
import { holdsList, unwrapToObject } from "../../domains/zod-unwrap.js";
import type { TReadDeclaration, TReadDeclarations } from "./read-records.js";
import type { TQuad } from "../../steps/domains/quad-types.js";
import { EDGE_TARGET, edgeWriteOf, reaches, type TEdgeDeclaration, type TEdgeWrite, type TPartDeclaration } from "./edge-declarations.js";
import type { TPartChanges } from "./contract-writes.js";
import {
	NODE_KEY,
	isReference,
	recordOfCurie,
	referenceSaid,
	referenceTo,
	statedVersion,
	WRITE_VERB,
	KeptLevelSchema,
	type TKeptLevel,
	type TMergeNode,
	type TNode,
	type TLeveledFields,
	type TReadVersion,
	type TRecordName,
	type TReference,
	type TWriteVerb,
} from "../domains/unit.js";
import { derivingForms, fieldsOfForm, identitySaid, ITSELF, type TRecordIdentity } from "../../domains/record-identity.js";
import { derivedIdMismatchRefusal, givenId, identifiedBy, identityMissingWriteRefusal, madeId, statedValueOf } from "./record-id.js";
import { isRecord } from "../../domains/json-text.js";
import { REFUSAL_CAUSE } from "../../domains/refusal.js";
import { refusalError, CausedRefusal, REMEDY } from "../../transport/domains/rpc-wire.js";
import { IndividualAddressSchema, typeCollectionRemedy } from "../../domains/references.js";
import { fieldRefusal } from "../../domains/refusal-terms.js";
import { textDigestOf } from "../../domains/body-digest.js";
import { SPATIAL_CELL_FIELD } from "../../domains/query-surface.js";
import { normalizeGeoFields, validateCoordinates } from "./spatial-cell.js";
import { AccessLevelSchema, LinkRelations, placesInCollection, SEQ_PATH_LABEL, textName, type AccessLevel } from "../../domains/resources.js";
import { ACCESS_BROADEST_FIRST, statedLevel } from "../../domains/access-levels.js";

/** The field that names a record, which a type that names its records from a text states from it. */
const NAME = LinkRelations.NAME.rel;

/** The field that states the level a record is written at. */
const LEVEL = LinkRelations.ACCESS_LEVEL.rel;

/** The refusal of a node that doesn't state the level its record is written at. */
export const unleveledRefusal = (label: string, id: string, stated: unknown): CausedRefusal =>
	refusalError(
		fieldRefusal(LEVEL, "invalid_type"),
		`${label} ${id} states ${LEVEL} ${JSON.stringify(stated)}, and every write states the level its record is written at, one of ${ACCESS_BROADEST_FIRST.join(", ")}. State ${LEVEL} on the record`,
	);

/** Returns the level a node states. Throws `unleveledRefusal` where it doesn't state a level. */
function levelOf(node: Readonly<Record<string, unknown>>, label: string, id: string): AccessLevel {
	const stated = AccessLevelSchema.safeParse(node[LEVEL]);
	if (!stated.success) throw unleveledRefusal(label, id, node[LEVEL]);
	return stated.data;
}

/** Returns the level a node's part states: the level the node states, or, where a merge keeps a held level, the record whose level it keeps. A record that states no level for
 *  where it isn't held, and that its owner embeds in a merge that keeps the owner's level, is at that level, `ofOwner`. */
function partLevelOf(node: Readonly<Record<string, unknown>>, label: string, id: string, verb: TWriteVerb, ofOwner?: AccessLevel | TKeptLevelOf): AccessLevel | TKeptLevelOf {
	const kept = verb === WRITE_VERB.merge ? KeptLevelSchema.safeParse(node[LEVEL]) : undefined;
	if (kept?.success !== true) return levelOf(node, label, id);
	return typeof ofOwner === "object" && kept.data.unheld === undefined ? ofOwner : { ...kept.data, of: { label, id } };
}

/** Returns a node a caller holds as data, such as a step's products or a node of a document, as a write states it. Throws
 *  `unleveledRefusal` where the node doesn't state its level. */
export function leveledNode(node: Readonly<Record<string, unknown>> & { readonly [NODE_KEY.type]: string }): TNode {
	const named = node[NODE_KEY.id];
	return { ...node, [LEVEL]: levelOf(node, node[NODE_KEY.type], typeof named === "string" ? named : "a record") };
}

/** An edge a part writes from its record: the relation, the type and the id of the record it reaches, whether that record is held
 *  or a reference, and whether the edge replaces the record's earlier edges of the relation. */
export type TUnitEdge = TEdgeWrite & { readonly rel: string; readonly label: string; readonly id: string };

/** An edge of a record: its relation, and the type and the id of the record it reaches. */
export type TEdgeName = Pick<TUnitEdge, "rel" | "label" | "id">;

/** One record a unit writes: its type, its id, the fields the node states with its level, and its edges. A part whose node names its
 *  record by `@id` and its level alone writes its edges, and a store that doesn't hold the record holds a reference in its place
 *  until a write of the record replaces it. `iri` is the `@id` the node states, which a page holds with the record it served. */
export type TPart = TRecordName & {
	readonly fields: TLeveledFields;
	readonly edges: readonly TUnitEdge[];
	/** Each relation the part removes every edge of, since the node states its edge field as null or as an empty list. */
	readonly removes?: readonly string[];
	/** Each held edge the part removes alone, as a removal of one edge states it. */
	readonly drops?: readonly TEdgeName[];
	readonly iri?: string;
	/** The record and the content fields a Body holds, for a Body the unit writes from a record's content fields. */
	readonly contentOf?: TPartChanges;
	/** What gives the id of a record that a merge names by its fields, which a record held under that id states too. */
	readonly givenBy?: TGivenBy;
	/** Set where the store made the record's id, which nothing the node states gives. */
	readonly made?: true;
};
/** The fields and edges that give a record its id, with the edge to the activity in progress where that is one of them, which the store states. */
export type TGivenBy = { readonly fields: readonly string[]; readonly generated?: TEdgeName };

/** The level of a part a merge keeps: the level the store holds the record `of` at, which a Body derived from that record, and a record it embeds that keeps its level, take as well. */
export type TKeptLevelOf = TKeptLevel & { readonly of: TRecordName };
/** A part as its node states it, before its store reads the level a merge keeps (`leveledUnit`). */
export type TStatedPart = Omit<TPart, "fields"> & { readonly fields: Readonly<Record<string, unknown>> & { readonly accessLevel: AccessLevel | TKeptLevelOf } };
/** A unit as its node states it, before its store reads the level a merge keeps. */
export type TStatedUnit = Omit<TUnitParts, "parts"> & { readonly parts: readonly TStatedPart[] };

/** A unit as a store writes it: the verb, the version of its record the verb states (null for a record the store doesn't hold,
 *  undefined where the verb doesn't depend on a read), its record, and its parts in the order a store writes them, the record's
 *  own part last. */
export type TUnitParts = { readonly verb: TWriteVerb; readonly version: TReadVersion | undefined; readonly record: TRecordName; readonly parts: readonly TPart[] };

/** The field that identifies a record of a type the declarations don't name. */
export const UNDECLARED_ID_FIELD = "id";

/** The declaration of a vocabulary edge, which any type holds where a node states its targets as references: it reaches a record of
 *  the type each reference names, which the store may not hold. */
const VOCABULARY_EDGE: TEdgeDeclaration = {
	ranges: [],
	owns: false,
	reference: true,
	functional: false,
	boundsLevel: false,
	maker: undefined,
	removedByMaker: false,
	dependent: false,
	observesActuality: false,
	composed: false,
};

/** The declaration of an edge that places a record in a collection, which any type holds: it reaches a held record of a type that is a collection. */
const COLLECTION_EDGE: TEdgeDeclaration = { ...VOCABULARY_EDGE, reference: false };

/** Returns the id an `@id` names: the id of the record IRI it states, or the id it states where it isn't a record IRI. */
const namedId = (iri: unknown): unknown => recordOfIri(iri)?.id ?? iri;

/** Returns the id a node states in its type's id field, or as its `@id`, which a write of its edges alone states, or undefined
 *  where it doesn't state one. Throws where it states two that differ, or an id that isn't a text or a number. */
/** The refusal of a record whose id field and @id are both stated but disagree, or are empty, or are neither text nor a number, naming them. */
export const statedIdsRefusal = (label: string, idField: string, field: unknown, keyword: unknown): string =>
	`a ${label} record's id comes from its "${idField}" field or its "${NODE_KEY.id}". In this record the two are empty, are neither text nor a number, or differ from each other: ${JSON.stringify([field, keyword])}`;
function statedIdOf(node: Readonly<Record<string, unknown>>, label: string, idField: string): string | undefined {
	const [field, keyword] = [node[idField], namedId(node[NODE_KEY.id])];
	const id = field === undefined ? keyword : field;
	if (id === undefined) return undefined;
	if ((typeof id !== "string" && typeof id !== "number") || String(id).trim() === "" || (keyword !== undefined && String(keyword) !== String(id)))
		throw new Error(statedIdsRefusal(label, idField, field, keyword));
	return String(id);
}

/** Returns the record name of the activity in progress, or is undefined where the store holds copies of records and states no provenance. */
export type TActivityInFlight = (() => string) | undefined;

/** How a store states what wrote each record: the activity in progress, whether a write leaves out what its node states as its writer, which throws where the write may not
 *  state one, whether the write writes records as another store holds them, and whether that store is one of this instance's (`provenanceBy`). Undefined where the store holds copies of records, whose writers the store that serves them states. */
export type TStatesProvenance =
	| {
			readonly activity: () => string;
			readonly leavesWriterOut: (label: string, key: string) => boolean;
			readonly keepsRecords: () => boolean;
			readonly copiesRecords: () => boolean;
	  }
	| undefined;

/** Returns the activity that writes a `label` record, as a store's provenance states it: the one in progress, apart from an activity's own record, which states who performed it. */
export const generatingStep = (label: string, activity: TActivityInFlight): string | undefined => (label === SEQ_PATH_LABEL ? undefined : activity?.());

/** Returns a node as its keys read it on a create or a merge: with the activity in progress as its `prov:wasGeneratedBy`, which a store
 *  states on the record's first write, or the one a document's record keeps. An update doesn't write that edge, so its keys
 *  read the node as stated. */
export function asGenerated(node: Readonly<Record<string, unknown>>, label: string, activity: TActivityInFlight): Readonly<Record<string, unknown>> {
	const generating = generatingStep(label, activity);
	const rel = LinkRelations.WAS_GENERATED_BY.rel;
	return generating === undefined || node[rel] !== undefined ? node : { ...node, [rel]: referenceTo(SEQ_PATH_LABEL, generating) };
}

/** The refusal of a record whose id no field or @id the type reads states, naming the field the type reads it from. */
export const idSourceMissingRefusal = (label: string, idField: string): string =>
	`a ${label} record's id comes from its "${idField}" field or its "${NODE_KEY.id}", and this record has neither`;
/** Why a write that states a target of a type its edge doesn't reach is refused. */
export const EDGE_RANGE_ISSUE = "edge-range";
/** The refusal of a record embedded under an edge that doesn't reach its type. */
export const embeddedTypeRefusal = (label: string, rel: string, ranges: readonly string[], toLabel: string): string =>
	`${label}'s edge ${rel} must point to ${ranges.join(" or ")}, but the record embedded under it is a ${toLabel}. Embed a record of a type the edge reaches.`;
/** The refusal of a target that names its record in another form than a reference, or whose reference isn't a typed CURIE of a type the edge reaches. */
export const referenceNotTypedRefusal = (label: string, rel: string, ranges: readonly string[], stated: unknown): string =>
	`${label}'s edge ${rel} must point to ${ranges.length === 0 ? "a record" : ranges.join(" or ")}, and it states ${JSON.stringify(stated)}. State the target as ${referenceSaid(ranges, stated)}`;
/** The refusal of an edge that places a record in a record that isn't a collection. */
export const notACollectionRefusal = (label: string, rel: string, target: TRecordName): string =>
	`${label}'s edge ${rel} must point to a collection, and ${target.label} "${target.id}" isn't one. Name the collection the record is in.`;
/** The refusal of a field that must name the one record of its edge's single target type, with the value it holds. */
export const namedByFieldRefusal = (label: string, field: string, ranges: readonly string[], literal: unknown): string =>
	`${label}'s field "${field}" must be the id, as non-empty text, of a record of its edge's single target type. The edge's target types are (${ranges.join(", ")}) and the field's value is ${JSON.stringify(literal)}.`;
/** The refusal of a text under an edge that no field of the type's schema holds, which would be stored as a field and link nothing. */
export const edgeNamedAsTextRefusal = (label: string, key: string, ranges: readonly string[], value: unknown): string =>
	`${label}'s edge ${key} names its target as ${JSON.stringify(value)}, and the type's schema has no field ${key}. State the target as ${referenceSaid(ranges, value)}`;
/** The refusal of a record that is a reference under an edge the type doesn't declare. */
export const undeclaredEdgeRefusal = (label: string, key: string): string =>
	`the type ${label} declares no edge named ${key}, and this record has a reference under ${key}. Declare the edge in the type's topology, or use an edge the type declares.`;
/** The refusal of a key that the type `label` declares neither as a field nor as an edge, with the type to read as its remedy. */
export const undeclaredKeyRefusal = (label: string, key: string): CausedRefusal =>
	refusalError({ ...fieldRefusal(key, `a ${label} record doesn't hold it, since the type ${label} declares no field or edge named ${key}`), remedy: typeCollectionRemedy(label) });
/** The refusal of a record embedded under an edge the type doesn't declare owns its targets. */
export const unownedEmbeddingRefusal = (toLabel: string, label: string, key: string): string =>
	`a ${toLabel} record is embedded under ${label}'s edge ${key}, but the type ${label} doesn't declare that this edge owns its targets, so the embedded record can't be written through it. Write the ${toLabel} on its own, and reference it with referenceTo.`;
/** The refusal of a key that states plain values beside records, where the schema holds no field the values can be written to. */
export const literalsWithRecordsRefusal = (label: string, key: string, count: number): string =>
	`${label}'s edge ${key} was given ${count === 1 ? "a plain value" : `${count} plain values`} as well as records, and the type's schema has no field ${key} that accepts them. The schema must declare ${key} as a list, or as a single value when there is only one.`;

/** Why a write of a record whose id has no address is refused. */
export const UNADDRESSED_ID_ISSUE = "unaddressed-id";
/** The refusal of a record whose id has no address, which a store would hold and no reader could open. */
const unaddressedIdRefusal = (label: string, idField: string, id: string): CausedRefusal =>
	refusalError(
		fieldRefusal(idField, UNADDRESSED_ID_ISSUE),
		`a ${label} record can't have the id ${JSON.stringify(id)}, because a URL parser removes a path segment of dots and the record would have no address. Give it another id`,
	);

/** The identity of a type that the reader of a node doesn't hold the declaration of: its node states its id. */
const UNDECLARED_IDENTITY: TRecordIdentity = [{ named: UNDECLARED_ID_FIELD, by: ITSELF }];

/** Whether a node of a type that keeps its records' revisions states the time of an edit, so its fields may no longer be those its id was made of. */
export const isEditedCopy = (declaration: { readonly keepsRevisions?: boolean } | undefined, node: Readonly<Record<string, unknown>>): boolean =>
	declaration?.keepsRevisions === true && node[LinkRelations.UPDATED.rel] !== undefined;

/**
 * Returns the id of a node's record, as its type's identity makes it (`identifiedBy`). A node that states the fields of a form is written under the id they give, and one that states another id is
 * refused. A node that doesn't state them names a record by its id, as an update, a write of edges alone and a reference at its level do; a write of an edge the type doesn't declare is refused
 * for that edge. A create that copies a record that was edited keeps the id it states. A type whose ids this instance makes takes the id its engine states, and a create that states none is
 * given a new one. A merge states with the id what gave it (`TGivenBy`). The id of a part is made from its owner (`idFromRecord`), so its node states it. Throws where nothing the node states identifies the record.
 */
function idOf(
	node: Readonly<Record<string, unknown>>,
	label: string,
	declaration: TPartDeclaration | undefined,
	verb: TWriteVerb,
	provenance: TStatesProvenance,
): Pick<TPart, "id" | "givenBy" | "made"> {
	const idField = declaration === undefined ? UNDECLARED_ID_FIELD : declaration.id;
	const identity = declaration === undefined ? UNDECLARED_IDENTITY : declaration.identity;
	const stated = statedIdOf(node, label, idField);
	// C-DECISION: an edit changes the fields that identify a record and leaves the record's id, so a create that writes an edited record as another store holds it, as an import does, keeps
	// the id it states. Any other create that states the time of an edit is written under the id its fields give, since a caller who chose the id could take the one that another
	// writer's record has before that record is written. A merge writes over the record the store holds, so it can't state one, unless it copies a record of another store of this instance.
	const ownCopy = provenance?.copiesRecords() === true;
	const copied = ownCopy || (verb === WRITE_VERB.create && provenance?.keepsRecords() !== false);
	if (copied && isEditedCopy(declaration, node) && stated !== undefined) return { id: stated };
	const forms = derivingForms(identity);
	const read = verb === WRITE_VERB.update ? node : asGenerated(node, label, provenance?.activity);
	const given = givenId(label, identity, { ...read, ...(stated === undefined ? {} : { [idField]: stated }) });
	const derived = given?.id;
	// C-DECISION: an import names an activity of its document by another id than the document does (`OutsideActivity`), so an id made of the activity that generated the record is the document's,
	// which the import checks against what the document states.
	const byGeneration =
		copied &&
		identifiedBy(
			label,
			identity.filter((form) => !fieldsOfForm(form).includes(LinkRelations.WAS_GENERATED_BY.rel)),
			node,
		) === undefined;
	if (byGeneration && derived !== undefined && stated !== undefined) return { id: stated };
	if (derived !== undefined && stated !== undefined && stated !== derived)
		throw new CausedRefusal(
			{ cause: REFUSAL_CAUSE.mismatch, field: idField, expected: derived, stated },
			{ do: REMEDY.edit, field: idField },
			derivedIdMismatchRefusal(label, identitySaid(forms), derived, stated),
		);
	if (given !== undefined) {
		// An update names a record its caller read, whose fields it changes. A copy is of the record that another store holds under the id. A record that its id field alone names is named by its id.
		if (verb !== WRITE_VERB.merge || provenance?.keepsRecords() !== false || given.fields.every((field) => field === idField)) return { id: given.id };
		const rel = LinkRelations.WAS_GENERATED_BY.rel;
		const activity = given.fields.includes(rel) && node[rel] === undefined ? generatingStep(label, provenance.activity) : undefined;
		return { id: given.id, givenBy: { fields: given.fields, ...(activity === undefined ? {} : { generated: { rel, label: SEQ_PATH_LABEL, id: activity } }) } };
	}
	if (forms.length < identity.length && stated !== undefined) return { id: stated };
	if (verb === WRITE_VERB.create && identity.some((form) => "made" in form)) return { id: madeId(), made: true };
	const namesHeld =
		verb === WRITE_VERB.update ||
		Object.entries(node).every(
			([field, value]) =>
				field === NODE_KEY.type ||
				field === NODE_KEY.id ||
				field === idField ||
				field === LEVEL ||
				edgeOf(declaration, field, value) !== undefined ||
				[value].flat().every(isReference),
		);
	// C-DECISION: a read states a text as the Body that holds it, so the fields of a record whose text identifies it don't give its id again. The store of this instance that a copy comes from made
	// that id, so the copy keeps it. An id that the fields contradict is refused above, whatever store states it.
	if (stated !== undefined && (namesHeld || ownCopy)) return { id: stated };
	throw new Error(
		forms.every((form) => fieldsOfForm(form).join() === idField) ? idSourceMissingRefusal(label, idField) : identityMissingWriteRefusal(label, identitySaid(forms), verb),
	);
}

/** Returns the edge the type itself declares under `key`. A key such as `constructor`, which every object inherits, names none. */
const ownEdge = <E>(declaration: { readonly edges: Readonly<Record<string, E>> } | undefined, key: string): E | undefined =>
	declaration !== undefined && Object.hasOwn(declaration.edges, key) ? declaration.edges[key] : undefined;

/** Returns the edge a node's key states: the edge the type declares under it, or a vocabulary edge where the vocabulary holds the key
 *  and each of its values is a reference, else undefined for a field. */
function edgeOf(declaration: TPartDeclaration | undefined, key: string, value: unknown): TEdgeDeclaration | undefined {
	const own = ownEdge(declaration, key);
	if (own !== undefined || !isVocabularyEdge(key) || ![value].flat().every(isReference)) return own;
	return placesInCollection(key) ? COLLECTION_EDGE : VOCABULARY_EDGE;
}

/** Returns the record a reference under `label`'s edge `rel` names. Throws where its `@id` isn't a typed CURIE of a type the edge
 *  reaches. */
function referencedBy(label: string, rel: string, declared: TEdgeDeclaration, reference: TReference): TRecordName {
	const named = recordOfCurie(reference[NODE_KEY.id]);
	if (named !== undefined && reaches(declared, named.label)) return named;
	throw refusalError(fieldRefusal(rel, EDGE_RANGE_ISSUE), referenceNotTypedRefusal(label, rel, declared.ranges, reference[NODE_KEY.id]));
}

/** What finds a type's edge fields: its schema's fields, and its edges with the types each reaches. */
export type TEdgeFields<E extends Pick<TEdgeDeclaration, "ranges">> = { readonly fields: ReadonlySet<string> | undefined; readonly edges: Readonly<Record<string, E>> };

/** Returns the edge of a type's edge field: a key that names both a field of the type's schema and an edge that reaches declared
 *  types, so each literal it holds is the id of a record of the edge's range (`namedByField`). Returns undefined for a key that is a
 *  field alone or an edge alone. */
// X-DECISION: a literal under a declared field of an open-range edge (no single target type) is an IRI the field keeps as its value, a
// string or a list as the schema declares it, and isn't the id of a record. Only a closed edge resolves each literal to its range's record.
export function edgeFieldOf<E extends Pick<TEdgeDeclaration, "ranges">>(declaration: TEdgeFields<E> | undefined, key: string): E | undefined {
	const declared = ownEdge(declaration, key);
	return declared !== undefined && declared.ranges.length > 0 && declaration?.fields?.has(key) === true ? declared : undefined;
}

/** Returns the record an edge field's literal names: the record of the edge's one range whose id the literal states. Throws where
 *  the literal isn't an id, or the edge reaches several types, so the literal doesn't name its target's type. */
export function namedByField(label: string, field: string, { ranges }: Pick<TEdgeDeclaration, "ranges">, literal: unknown): TRecordName {
	const [range, ...others] = ranges;
	if (typeof literal === "string" && literal.trim() !== "" && range !== undefined && others.length === 0) return { label: range, id: literal };
	throw new Error(namedByFieldRefusal(label, field, ranges, literal));
}

/** Adds an edge to a part, where the part doesn't already write an edge of the relation to the same record. A field and a
 *  reference that name one target then write one edge. */
function addEdge(part: { edges: TUnitEdge[] }, edge: TUnitEdge): void {
	if (!part.edges.some(({ rel, label, id }) => rel === edge.rel && label === edge.label && id === edge.id)) part.edges.push(edge);
}

/** Why a write that states an edge a read composes is refused. */
export const COMPOSED_EDGE_ISSUE = "composed";

/** The refusal of a write of a `label` record that states `rel`, an edge a read composes and no write states. */
const composedEdgeRefusal = (label: string, rel: string): CausedRefusal =>
	refusalError(fieldRefusal(rel, COMPOSED_EDGE_ISSUE), `a ${label} states ${rel}, which a read composes and no write states. Leave ${rel} out`);

/** The refusal of a text-named record whose stated name differs from the name its text gives it, naming the field the text is read from. */
export const nameMismatchRefusal = (label: string, nameFrom: string): string =>
	`a ${label}'s ${NAME} is taken from its ${nameFrom}, and this record gives a different ${NAME}. Leave ${NAME} out of the record.`;

/** The keys of a node that name its record and its level, which every type's records have. */
const NODE_KEYS: ReadonlySet<string> = new Set([NODE_KEY.type, NODE_KEY.id, LEVEL]);

/** Returns the type of the record `target` embedded under the edge `declared`: the one it states, or the edge's one range. */
function embeddedLabel({ ranges }: TEdgeDeclaration, target: Readonly<Record<string, unknown>>): string | undefined {
	const stated = target[NODE_KEY.type];
	return typeof stated === "string" ? stated : ranges.length === 1 ? ranges[0] : undefined;
}

/** A node that a write states a record by, with its type and what the type declares. */
type TStatedNode = { readonly node: Readonly<Record<string, unknown>>; readonly label: string; readonly declaration: TPartDeclaration | undefined };
type TDeclarationOf = (label: string) => TPartDeclaration | undefined;

/** Returns `node` and each node embedded in it under an edge, transitively. */
function statedNodes(node: Readonly<Record<string, unknown>>, label: string, declarationOf: TDeclarationOf): TStatedNode[] {
	const declaration = declarationOf(label);
	const embedded = Object.entries(node).flatMap(([key, value]) => {
		const declared = edgeOf(declaration, key, value);
		if (declared === undefined) return [];
		return [value].flat().flatMap((target) => {
			if (!isRecord(target) || isReference(target)) return [];
			const toLabel = embeddedLabel(declared, target);
			return toLabel === undefined ? [] : statedNodes(target, toLabel, declarationOf);
		});
	});
	return [{ node, label, declaration }, ...embedded];
}

/** Throws where a node states a key that no write states of its type: one the store derives or a read composes, one that names what wrote the record, or one the type declares neither as a field nor as an edge. */
function refuseKeys({ node, label, declaration }: TStatedNode, provenance: TStatesProvenance): void {
	for (const [key, value] of Object.entries(normalizeGeoFields(node, declaration?.rels))) {
		if (NODE_KEYS.has(key) || value === undefined) continue;
		if (key === SPATIAL_CELL_FIELD)
			throw refusalError(
				fieldRefusal(SPATIAL_CELL_FIELD, "derived"),
				`a ${label} states ${SPATIAL_CELL_FIELD}, which is derived as an index key from latitude and longitude. Leave ${SPATIAL_CELL_FIELD} out`,
			);
		if (provenance?.leavesWriterOut(label, key) === true) continue;
		const [targets, declared] = [[value].flat(), edgeOf(declaration, key, value)];
		if (declared?.composed === true && value !== null) throw composedEdgeRefusal(label, key);
		const address = declared === undefined ? undefined : targets.find((target) => IndividualAddressSchema.strict().safeParse(target).success);
		if (declared !== undefined && address !== undefined) throw refusalError(fieldRefusal(key, EDGE_RANGE_ISSUE), referenceNotTypedRefusal(label, key, declared.ranges, address));
		if (declared !== undefined && (targets.some(isRecord) || (targets.length === 0 && declaration?.lists.has(key) !== true))) continue;
		if (declaration?.json?.has(key) !== true && targets.some(isReference)) throw new Error(undeclaredEdgeRefusal(label, key));
		if (declaration?.fields?.has(key) !== false) continue;
		if (declared === undefined) throw undeclaredKeyRefusal(label, key);
		// The type has the edge alone, so a target named by text would be stored as a field no reader follows.
		if (value !== null) throw new Error(edgeNamedAsTextRefusal(label, key, declared.ranges, value));
	}
}

/** Returns the type of a node to write. Throws where it states none. */
function typeOf(node: Readonly<Record<string, unknown>>): string {
	const label = node[NODE_KEY.type];
	if (typeof label === "string" && label.length > 0) return label;
	throw new Error(`a node to write must give its record's type in "${NODE_KEY.type}", and this node has none: ${JSON.stringify(node)}`);
}

/** Judges what a caller states before a store reads any of it: `refuseUnwritable` throws where the caller may not write a type, and is asked of every node before any node's keys are
 *  judged. A unit's parts are judged by their identity and then by their level (`unitParts`), so each refusal follows the ones that say less of the record. */
export function refuseStated(
	node: TMergeNode,
	declarationOf: TDeclarationOf,
	provenance: TStatesProvenance,
	refuseUnwritable: (name: { label: string; id?: string }) => void,
): void {
	const nodes = statedNodes(node, typeOf(node), declarationOf);
	for (const { node: each, label, declaration } of nodes) {
		const id = each[declaration === undefined ? UNDECLARED_ID_FIELD : declaration.id] ?? namedId(each[NODE_KEY.id]);
		refuseUnwritable({ label, ...(typeof id === "string" ? { id } : {}) });
	}
	for (const each of nodes) refuseKeys(each, provenance);
}

/**
 * Derives a node's own part and the parts of the records it owns, transitively. A key is an edge where the type declares it, or
 * the vocabulary holds it and each value is a reference, and it holds a record; else it is a field. A key that names both a field
 * of the type's schema and an edge is an edge field: each literal it holds is the id of a record of the edge's range, and the part
 * writes the field and an edge to that record, so every store holds the same edges for the same node. The field holds one value, so
 * those edges replace the record's earlier edges of the relation, and a null or an empty list removes them. The field holds its
 * literals beside the edge's records, as a JSON-LD property holds literals and nodes: as a list where the schema's field is a
 * list, and its one literal otherwise. An empty list under an edge that isn't a list field of the schema doesn't state a target,
 * so it doesn't write a field or an edge. A key the type declares neither as a field of its schema nor as an edge is refused, in
 * every verb.
 */
function partsOf(
	node: Readonly<Record<string, unknown>>,
	label: string,
	declarationOf: (label: string) => TPartDeclaration | undefined,
	verb: TWriteVerb,
	provenance: TStatesProvenance,
	ofOwner?: AccessLevel | TKeptLevelOf,
): { part: TStatedPart; owned: TStatedPart[] } {
	const declaration = declarationOf(label);
	const normalizedNode = normalizeGeoFields(node, declaration?.rels);
	validateCoordinates(normalizedNode, declaration?.rels, label);
	const { id, ...given } = idOf(normalizedNode, label, declaration, verb, provenance);
	if (!hasRecordAddress(id)) throw unaddressedIdRefusal(label, declaration === undefined ? UNDECLARED_ID_FIELD : declaration.id, id);
	const iri = normalizedNode[NODE_KEY.id];
	const part = {
		label,
		id,
		fields: { [LEVEL]: partLevelOf(normalizedNode, label, id, verb, ofOwner) } as Record<string, unknown> & TStatedPart["fields"],
		edges: [] as TUnitEdge[],
		...(typeof iri === "string" ? { iri } : {}),
		...given,
	};
	const removes: string[] = [];
	const owned: TStatedPart[] = [];
	for (const [key, value] of Object.entries(normalizedNode)) {
		if (NODE_KEYS.has(key) || value === undefined || provenance?.leavesWriterOut(label, key) === true) continue;
		const targets = [value].flat();
		const declared = edgeOf(declaration, key, value);
		const records = targets.filter(isRecord);
		if (declared !== undefined && targets.length === 0 && declaration?.lists.has(key) !== true) continue;
		const fieldEdge = edgeFieldOf(declaration, key);
		const named = fieldEdge === undefined ? [] : targets.filter((target) => target !== null && !isRecord(target));
		if (fieldEdge !== undefined)
			for (const id of named) addEdge(part, { rel: key, ...namedByField(label, key, fieldEdge, id), ...edgeWriteOf({ ...fieldEdge, functional: true }) });
		if (fieldEdge !== undefined && named.length === 0 && records.length === 0) removes.push(key);
		// The references a field states beside its ids are of the one value it holds, so each of its edges replaces the relation's earlier ones.
		const functional = declared?.functional === true || named.length > 0;
		if (declared === undefined || records.length === 0) {
			part.fields[key] = value;
			continue;
		}
		const literals = targets.filter((target) => !isRecord(target));
		if (literals.length > 0) part.fields[key] = literalsOf(label, key, literals, declaration);
		for (const target of records) {
			if (isReference(target)) {
				const to = referencedBy(label, key, declared, target);
				if (placesInCollection(key) && declarationOf(to.label)?.collection !== true) throw refusalError(fieldRefusal(key, EDGE_RANGE_ISSUE), notACollectionRefusal(label, key, to));
				addEdge(part, { rel: key, ...to, ...edgeWriteOf({ ...declared, functional }) });
				continue;
			}
			const { ranges } = declared;
			const toLabel = embeddedLabel(declared, target);
			if (toLabel === undefined) throw new Error(`${label}'s edge ${key} can point to several types, so each record embedded under it must give its type in "${NODE_KEY.type}"`);
			if (!declared.owns) throw new Error(unownedEmbeddingRefusal(toLabel, label, key));
			if (!reaches(declared, toLabel)) throw refusalError(fieldRefusal(key, EDGE_RANGE_ISSUE), embeddedTypeRefusal(label, key, ranges, toLabel));
			const embedded = partsOf(target, toLabel, declarationOf, verb, provenance, part.fields[LEVEL]);
			owned.push(...embedded.owned, embedded.part);
			addEdge(part, { rel: key, label: toLabel, id: embedded.part.id, ...edgeWriteOf({ reference: false, functional, owns: true }) });
		}
	}
	// A text the type indexes by its digest is written with its digest.
	for (const [field, digest] of Object.entries(declaration?.digests === undefined ? {} : declaration.digests)) {
		const text = part.fields[field];
		if (typeof text === "string") part.fields[digest] = textDigestOf(text);
	}
	const named = declaration?.nameFrom === undefined ? undefined : normalizedNode[declaration.nameFrom];
	if (typeof named === "string") {
		const name = textName(named);
		// An export states the name a record's text gave it, so an import that restates it is admitted, and another name is refused.
		if (part.fields[NAME] !== undefined && part.fields[NAME] !== name) throw new Error(nameMismatchRefusal(label, String(declaration?.nameFrom)));
		part.fields[NAME] = name;
	}
	return { part: removes.length === 0 ? part : { ...part, removes }, owned };
}

/** Returns the field a key holds beside its edge's records: its literals as a list where the type's schema holds the field as a
 *  list, and its one literal where the schema holds one value. Throws where the schema doesn't hold the field, or holds one value and the key states several. */
function literalsOf(label: string, key: string, literals: readonly unknown[], declaration: TPartDeclaration | undefined): unknown {
	if (declaration?.lists.has(key)) return literals;
	if (declaration?.fields?.has(key) !== true || literals.length > 1) throw new Error(literalsWithRecordsRefusal(label, key, literals.length));
	return literals[0];
}

/** Returns the parts of the unit a verb writes from a node, and the version of its record the verb states. `provenance` returns the record
 *  name of the activity in progress, which a key reads as a record's `prov:wasGeneratedBy`. */
export function unitParts(
	verb: TWriteVerb,
	node: TMergeNode,
	version: TReadVersion | undefined,
	declarationOf: (label: string) => TPartDeclaration | undefined,
	provenance: TStatesProvenance,
): TStatedUnit {
	const label = typeOf(node);
	for (const each of statedNodes(node, label, declarationOf)) refuseKeys(each, provenance);
	const { part, owned } = partsOf(node, label, declarationOf, verb, provenance);
	return { verb, version: statedVersion(verb, version), record: { label, id: part.id }, parts: [...owned, part] };
}

/** Returns a unit as the store that takes a copy of another store's record writes it: each edge to a record the unit doesn't write is a reference. The store the record comes from
 *  admitted its edges, and the store that takes the copy may not hold the records they reach. */
export const copiedUnit = ({ parts, ...unit }: TStatedUnit): TStatedUnit => ({
	...unit,
	parts: parts.map((part) => ({
		...part,
		edges: part.edges.map((edge) => (parts.some(({ label, id }) => label === edge.label && id === edge.id) ? edge : { ...edge, target: EDGE_TARGET.reference })),
	})),
});

/** Whether a stated value changes the value a store holds of a field: a null changes a field the store holds, and any other value
 *  changes it where it differs from the held value, each read as the id of a record reads it, so a list of one value is that value. Each store's merge of a record compares its fields through it. */
export const fieldChanged = (stated: unknown, held: unknown): boolean =>
	stated === null ? held !== undefined && held !== null : JSON.stringify(statedValueOf(stated)) !== JSON.stringify(statedValueOf(held));

/** Returns the fields of a part that change what the store holds: each field whose value differs from the held value, apart from
 *  the field that identifies the record. A field the node restates as the store holds it isn't a change. */
export function changedFields({ fields }: TPart, held: Readonly<Record<string, unknown>> | undefined, idField: string): string[] {
	return Object.entries(fields)
		.filter(([field, value]) => field !== idField && fieldChanged(value, held?.[field]))
		.map(([field]) => field);
}

/** Whether a part writes the edge a held quad states. A write that replaces a relation's edges keeps those it states itself. */
export const statesEdge = ({ edges }: { readonly edges: readonly TEdgeName[] }, { predicate, objectType, object }: Pick<TQuad, "predicate" | "objectType" | "object">): boolean =>
	edges.some(({ rel, label, id }) => rel === predicate && label === objectType && id === object);

/** What a store holds of a part's record, as a write of the part compares it: its fields, its level, whether it holds an edge, and whether it holds an edge of a relation that
 *  the part doesn't state. */
export type THeldContent = {
	readonly fields: Readonly<Record<string, unknown>>;
	readonly level: AccessLevel;
	readonly holds: (edge: TEdgeName) => boolean;
	readonly holdsOther: (rel: string) => boolean;
};

/** Returns the fields of a part whose value differs from what a store holds of its record, the level included. */
export const changedFieldsIn = (part: TPart, held: Pick<THeldContent, "fields" | "level"> | undefined, idField: string): string[] =>
	changedFields(part, held === undefined ? undefined : { ...held.fields, [LEVEL]: held.level }, idField);

/** Returns the fields and the relations of its record that a write of a part changes: each field whose value differs, and each relation of which the part states an edge the store doesn't
 *  hold, or removes one it holds. A write that restates what the store holds changes none, so the store writes nothing for it and leaves its record's version. Every comparison of a write
 *  with what a store holds is this one. */
export function changedKeys(part: TPart, held: THeldContent | undefined, idField: string): string[] {
	const others = (rel: string): boolean => held?.holdsOther(rel) === true;
	const stated = part.edges.filter((edge) => held?.holds(edge) !== true || (edge.replaces && others(edge.rel))).map(({ rel }) => rel);
	const dropped = (part.drops ?? []).map(({ rel }) => rel);
	return [...new Set([...changedFieldsIn(part, held, idField), ...stated, ...dropped, ...(part.removes ?? []).filter(others)])];
}

/** Returns the fields and the relations a part states, other than its id and its level: what a write of it may change, whatever the store holds. */
export const statedKeys = ({ fields, edges, drops = [], removes = [] }: TPart, idField: string): string[] => {
	const stated = Object.entries(fields).flatMap(([field, value]) => (value === undefined || field === idField || field === LEVEL ? [] : [field]));
	return [...new Set([...stated, ...[...edges, ...drops].map(({ rel }) => rel), ...removes])];
};

/** Returns what the quads `held` state of a part's record, or undefined where there are none. */
export function heldContentOf(part: TPart, held: readonly TQuad[]): THeldContent | undefined {
	const [first] = held;
	if (first === undefined) return undefined;
	const edges = held.filter((q) => q.objectType !== undefined);
	return {
		fields: Object.fromEntries(held.filter((q) => q.objectType === undefined).map((q) => [q.predicate, q.object])),
		level: statedLevel(first.accessLevel),
		holds: ({ rel, label, id }) => edges.some((q) => q.predicate === rel && q.objectType === label && q.object === id),
		holdsOther: (rel) => edges.some((q) => q.predicate === rel && !statesEdge(part, q)),
	};
}

/** Whether a part changes nothing of its record, as the quads `held` are what the store holds of it. */
export function restatesHeld(part: TPart, held: readonly TQuad[], idField: string): boolean {
	const content = heldContentOf(part, held);
	return content !== undefined && changedKeys(part, content, idField).length === 0;
}

/** Returns the node of a record a store holds: its type and its fields, as a write of it states them. */
export const nodeOf = (label: string, fields: TLeveledFields): TNode => ({ ...fields, [NODE_KEY.type]: label });

/** Returns edges as a node states them: the references to each relation's targets, by relation. */
export const edgesAsNode = (edges: ReadonlyArray<Pick<TUnitEdge, "rel" | "label" | "id">>): Record<string, TReference[]> =>
	Object.fromEntries([...Map.groupBy(edges, ({ rel }) => rel)].map(([rel, held]) => [rel, held.map(({ label, id }) => referenceTo(label, id))]));

/** Returns a record as a read states it, the node its writer states: its fields, and under each relation's key the references to
 *  the relation's targets. A target the key holds embedded, as a read of a unit holds what the record owns, isn't referenced again,
 *  and nor is a target the key names by its id, since a field that names its edge's target writes that edge. */
export function recordNode(fields: Readonly<Record<string, unknown>>, edges: ReadonlyArray<Pick<TUnitEdge, "rel" | "label" | "id">>): Record<string, unknown> {
	const linked = Object.entries(edgesAsNode(edges)).map(([rel, targets]) => {
		const held = fields[rel] === undefined || fields[rel] === null ? [] : [fields[rel]].flat();
		const named = new Set(held.flatMap((value) => (isRecord(value) ? [String(namedId(value[NODE_KEY.id]))] : [String(value)])));
		const unnamed = targets.filter((target) => !named.has(String(recordOfCurie(target[NODE_KEY.id])?.id)));
		return [rel, unnamed.length === 0 ? fields[rel] : [...held, ...unnamed]];
	});
	return { ...fields, ...Object.fromEntries(linked) };
}

/** Returns whether a part's node names its record by `@id` alone, without a field but the level a store writes it at, so it writes
 *  only its edges. */
export const statesOnlyId = ({ fields }: Pick<TPart, "fields">): boolean => Object.keys(fields).every((field) => field === LEVEL);

/** Returns a part's fields as a record written whole states them: with its id in the type's id field. */
export const wholeFields = ({ id, fields }: TPart, idField: string): Readonly<Record<string, unknown>> => ({ ...fields, [idField]: id });

/** Returns what a write reads of the declaration of the type `label` among `declarations`, or undefined for a type they don't hold. */
export function partDeclarationIn(declarations: Pick<TReadDeclarations, "of">, label: string): TPartDeclaration | undefined {
	const declaration = declarations.of(label);
	return declaration === undefined ? undefined : partDeclarationOf(declaration);
}

/** Each schema's field names, the names of its fields that hold a list and of those it requires, read once. */
const schemaFields = new WeakMap<z.ZodType, Pick<TPartDeclaration, "fields" | "lists" | "required" | "checkedTogether">>();

/** Returns what a write reads of a type's read declaration: its id field, its schema's fields, those that hold a list, those it requires, whether it
 *  checks fields together, and its edges. */
export function partDeclarationOf({
	id,
	identity,
	schema,
	edges,
	digests,
	contents,
	observesActuality,
	writtenByEngine,
	engineFields,
	removedBy,
	signerFields,
	levelBound,
	keepsRevisions,
	writtenOnce,
	collection,
	unique,
	nameFrom,
	claim,
	idNamesNode,
	classes,
	json,
	rels,
}: Pick<
	TReadDeclaration,
	| "id"
	| "identity"
	| "schema"
	| "edges"
	| "digests"
	| "contents"
	| "observesActuality"
	| "writtenByEngine"
	| "engineFields"
	| "removedBy"
	| "signerFields"
	| "levelBound"
	| "keepsRevisions"
	| "writtenOnce"
	| "collection"
	| "unique"
	| "nameFrom"
	| "claim"
	| "idNamesNode"
	| "classes"
	| "json"
	| "rels"
>): TPartDeclaration {
	const digested = {
		...(digests === undefined ? {} : { digests }),
		identity,
		...(contents === undefined ? {} : { contents }),
		...(observesActuality === undefined ? {} : { observesActuality }),
		...(writtenByEngine === undefined ? {} : { writtenByEngine }),
		...(engineFields === undefined ? {} : { engineFields }),
		...(removedBy === undefined ? {} : { removedBy }),
		...(signerFields === undefined ? {} : { signerFields }),
		...(levelBound === undefined ? {} : { levelBound }),
		...(keepsRevisions === undefined ? {} : { keepsRevisions }),
		...(writtenOnce === undefined ? {} : { writtenOnce }),
		...(collection === undefined ? {} : { collection }),
		...(unique === undefined ? {} : { unique }),
		...(nameFrom === undefined ? {} : { nameFrom }),
		...(claim === undefined ? {} : { claim }),
		...(idNamesNode === undefined ? {} : { idNamesNode }),
		...(classes === undefined ? {} : { classes }),
		...(json === undefined ? {} : { json }),
		...(rels === undefined ? {} : { rels }),
	};
	if (schema === undefined) return { id, fields: undefined, lists: new Set(), required: new Set(), edges, ...digested };
	let held = schemaFields.get(schema);
	if (held === undefined) {
		const object = unwrapToObject(schema);
		const shape = Object.entries(object?.shape ?? {});
		held = {
			fields: new Set(shape.map(([field]) => field)),
			lists: new Set(shape.flatMap(([field, type]) => (holdsList(type) ? [field] : []))),
			required: new Set(shape.flatMap(([field, type]) => (type.isOptional() ? [] : [field]))),
			...((object?.def.checks ?? []).length === 0 ? {} : { checkedTogether: true as const }),
		};
		schemaFields.set(schema, held);
	}
	return { id, ...held, edges, ...digested };
}

/** Returns the node of a held `label` record from its own fields, its edges and its level, as an update reads it. */
export const heldNodeOf = (
	label: string,
	fields: Readonly<Record<string, unknown>>,
	edges: Parameters<typeof recordNode>[1],
	level: unknown = fields[LinkRelations.ACCESS_LEVEL.rel],
): TNode => nodeOf(label, { ...recordNode(fields, edges), accessLevel: statedLevel(level) });
