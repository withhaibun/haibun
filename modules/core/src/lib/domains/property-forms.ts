/**
 * The form of each field a stored type declares: whether its value is an address, a file's source, a term of a vocabulary, a link to a record or a text.
 * A reader opens a value by its form, so a declaration that leaves the form unstated, or states one its schema contradicts, is refused where the type
 * is registered, and each repository's `stored-types.json` states every field's form for a reviewer.
 */
import type { ZodType } from "zod";
import * as z from "zod";
import {
	contentFieldsOf,
	edgeRanges,
	isOpenRange,
	isPersisted,
	propertyVocabOf,
	PROPERTY_HOLDS,
	relOfProperty,
	topologyEdges,
	type THypermediaTopology,
	type TPropertyDef,
} from "./domain-topology.js";
import { fieldsOfForm, identitySaid, ITSELF } from "./record-identity.js";
import { getRelRange, isHostOnly, LinkRelations, REL_RANGE, servedUnder } from "./link-relations.js";
import { PROV_ACTIVITY } from "./vocabularies.js";
import type { TRegisteredDomain } from "./domain-definition.js";
import { unwrap, unwrapToShape } from "./zod-unwrap.js";

/** The forms a field takes. An edge states the types it reaches after its form. */
export const FIELD_FORM = {
	id: "id",
	edge: "edge",
	address: "address",
	source: "source",
	hostOnly: "host only",
	term: "term",
	column: "filter column",
	content: "content",
	unlinkedId: "unlinked id",
	name: "name",
	text: "text",
} as const;

/** A type's declaration as its form is read: its topology and its schema. */
type TDeclared = { topology: THypermediaTopology; schema: ZodType };

/** A term a vocabulary names, by its prefix or in full. */
const NAMED_TERM = /^[A-Za-z][\w+.-]*:\S+$/;

/** The values under a field's wrappers and list. */
const memberOf = (field: ZodType): ZodType => {
	const { inner } = unwrap(field);
	return inner instanceof z.ZodArray ? memberOf(inner.element as ZodType) : inner;
};

/** Whether a field's schema lists its values, each a term a vocabulary names. */
const listsTerms = (field: ZodType | undefined): boolean => {
	const member = field === undefined ? undefined : memberOf(field);
	const values = member instanceof z.ZodEnum ? member.options : member instanceof z.ZodLiteral ? [...member.values] : [];
	return values.length > 0 && values.every((value) => typeof value === "string" && NAMED_TERM.test(value));
};

/** Whether a field's schema takes URLs alone. */
const takesUrlsAlone = (field: ZodType | undefined): boolean => field !== undefined && memberOf(field) instanceof z.ZodURL;

/** What a property states that it holds, where it does. */
const heldIn = (def: TPropertyDef): (typeof PROPERTY_HOLDS)[keyof typeof PROPERTY_HOLDS] | undefined => (typeof def === "object" && "holds" in def ? def.holds : undefined);

/** Whether an identifier property names its record by a term of its own, such as an actor's `as:preferredUsername`. */
const isNamedIdentifier = (def: TPropertyDef): boolean => typeof def === "object" && "iri" in def && def.iri !== undefined;

/** The fields that identify a type's records, with its id field. */
const identifying = ({ id, identity }: THypermediaTopology): ReadonlySet<string> => new Set([id, ...identity.flatMap(fieldsOfForm)]);

/** What the form of the id of an activity that actuality alone records states, since a store holds no other instance's activity as one. */
const OWN_ACTIVITY = "an activity of this instance";

/** Returns the form of a type's id. An id made from another record, or from a source and a name, says so, since a reader finds the record by making that id again: a store whose records are named in
 *  another way has another shape. */
function idFormOf({ identity, observesActuality, subClassOf }: THypermediaTopology): string {
	if (observesActuality === true && [subClassOf].flat().includes(PROV_ACTIVITY)) return `${FIELD_FORM.id}: ${OWN_ACTIVITY}`;
	const found = identity.filter((form) => "part" in form || ("named" in form && form.by !== ITSELF));
	return found.length === 0 ? FIELD_FORM.id : `${FIELD_FORM.id}: ${identitySaid(found)}`;
}

/** Returns the form of the property `field`, declared as `def`, or undefined where its relation reaches a resource and the declaration doesn't state
 *  which form its values take. */
function propertyFormOf({ topology, schema }: TDeclared, field: string, def: TPropertyDef): string | undefined {
	const [rel, stated] = [relOfProperty(def), unwrapToShape(schema)?.[field]];
	if (field === topology.id) return idFormOf(topology);
	if (isHostOnly(rel)) return FIELD_FORM.hostOnly;
	if (servedUnder(rel) !== undefined) return FIELD_FORM.source;
	if (contentFieldsOf({ [field]: def }).length > 0) return FIELD_FORM.content;
	if (propertyVocabOf(def) !== undefined || listsTerms(stated)) return FIELD_FORM.term;
	if (heldIn(def) === PROPERTY_HOLDS.unlinkedId) return FIELD_FORM.unlinkedId;
	// Another identity of the record is an address by its relation.
	if (heldIn(def) === PROPERTY_HOLDS.address || rel === LinkRelations.SAME_AS.rel || getRelRange(rel) === REL_RANGE.address) return FIELD_FORM.address;
	if (getRelRange(rel) === REL_RANGE.iri) return undefined;
	if (rel === LinkRelations.IDENTIFIER.rel) return FIELD_FORM.name;
	return rel === LinkRelations.CONTEXT.rel ? FIELD_FORM.column : FIELD_FORM.text;
}

/** Returns the form of each field and edge a type declares, by its key. Throws where the declaration doesn't state a field's form. */
export function fieldFormsOf(declared: TDeclared): Record<string, string> {
	const { topology } = declared;
	const formOf = (field: string, def: TPropertyDef): string => {
		const form = propertyFormOf(declared, field, def);
		if (form === undefined) throw new Error(undecidedFormRefusal(topology.persistedAs, [field]));
		return form;
	};
	return Object.fromEntries([
		...Object.entries(topology.properties).map(([field, def]) => [field, formOf(field, def)] as const),
		...Object.entries(topologyEdges(topology)).map(([key, edge]) => [key, `${FIELD_FORM.edge}: ${edgeRanges(edge).join(", ")}`] as const),
	]);
}

/** The refusal of properties under a relation that reaches a resource, whose declaration doesn't state what their values are. */
export const undecidedFormRefusal = (persistedAs: string, fields: readonly string[]): string =>
	`the type ${persistedAs} declares ${fields.join(", ")} by a relation that reaches a resource, and doesn't state what each value is. Declare a link to a record as an edge, an address outside the store with holds: "${PROPERTY_HOLDS.address}", an id that has no record, or a record of a type you can't name, with holds: "${PROPERTY_HOLDS.unlinkedId}", a file by sourcePath, and a vocabulary's term with its vocab or by listing the terms in the schema. A type declared by an @context states a link to a record with its range, and an address with "@type": "@id". A type declared in a feature's words states an address with "with ${fields[0]} as address". Neither can state an id without a record, so give such a field a relation that holds text, such as ${LinkRelations.NAME.rel}`;

/** The refusal of properties declared as identifiers that identify nothing: neither the type's id, a field that identifies its records, nor a name by a term of its own. */
export const strayIdentifierRefusal = (persistedAs: string, fields: readonly string[]): string =>
	`the type ${persistedAs} declares ${fields.join(", ")} as an identifier, and each is neither its id nor a field that identifies its records. Declare a link to a record as an edge, a value that queries filter by with the relation ${LinkRelations.CONTEXT.rel}, and a name with the vocabulary's term for it`;

/** The refusal of fields whose schema takes URLs alone under a relation whose values are text. */
export const unlinkedUrlRefusal = (persistedAs: string, fields: readonly string[]): string =>
	`the type ${persistedAs} declares ${fields.join(", ")} as text, and its schema takes URLs alone there, so a reader couldn't open one. Declare each by a relation that holds an address, such as ${LinkRelations.URL.rel}`;

/** The refusal of properties that the type's schema has no field for, so no record could hold a value of one. */
export const unheldPropertyRefusal = (persistedAs: string, fields: readonly string[]): string =>
	`the type ${persistedAs} declares ${fields.join(", ")} as a property, and its schema has no field of that name, so no record holds it. Add the field to the schema, or remove the property`;

/** The refusal of a call a type offers that names fields the type doesn't declare, so no record would offer it. */
export const offeredCallFieldRefusal = (persistedAs: string, call: string, fields: readonly string[]): string =>
	`the type ${persistedAs} offers the call ${call} by the fields ${fields.join(", ")}, which it doesn't declare, so no record of it would offer the call. Name fields the type declares`;

// C-DECISION: an edge that names an undeclared type is found by a repository's rules over every type it declares, and not at registration, since an
// instance loads some of a repository's steppers and its types may reach a type of one it doesn't load.
/** Returns why a type's declaration doesn't state the form of its fields, or undefined where it does. */
export function declaredFormsError(declared: TDeclared): string | undefined {
	const { topology, schema } = declared;
	const { persistedAs, properties, links } = topology;
	const [shape, identifies] = [unwrapToShape(schema), identifying(topology)];
	const fieldsWhere = (test: (field: string, def: TPropertyDef) => boolean): string[] => Object.entries(properties).flatMap(([field, def]) => (test(field, def) ? [field] : []));
	const unheld = shape === null ? [] : fieldsWhere((field) => !Object.hasOwn(shape, field));
	if (unheld.length > 0) return unheldPropertyRefusal(persistedAs, unheld);
	const undecided = fieldsWhere((field, def) => propertyFormOf(declared, field, def) === undefined);
	if (undecided.length > 0) return undecidedFormRefusal(persistedAs, undecided);
	const stray = fieldsWhere((field, def) => relOfProperty(def) === LinkRelations.IDENTIFIER.rel && !identifies.has(field) && !isNamedIdentifier(def));
	if (stray.length > 0) return strayIdentifierRefusal(persistedAs, stray);
	const unlinked = fieldsWhere((field, def) => !identifies.has(field) && getRelRange(relOfProperty(def)) === REL_RANGE.literal && takesUrlsAlone(shape?.[field]));
	if (unlinked.length > 0) return unlinkedUrlRefusal(persistedAs, unlinked);
	const held = new Set([...Object.keys(shape ?? {}), ...Object.keys(properties), ...Object.keys(topologyEdges(topology))]);
	for (const [name, call] of Object.entries(links ?? {})) {
		const named = "params" in call ? call.params : "holding" in call && call.holding !== undefined ? [call.holding] : [];
		const absent = named.filter((field) => !held.has(field));
		if (absent.length > 0) return offeredCallFieldRefusal(persistedAs, name, absent);
	}
	return undefined;
}

/** Returns each edge of the stored types of `domains` that reaches a type none of them declares, as `Type.edge → Target`. */
export function undeclaredTargets(domains: readonly Pick<TRegisteredDomain, "topology">[]): string[] {
	const stored = domains.flatMap(({ topology }) => (isPersisted(topology) ? [topology] : []));
	const declared = new Set(stored.map(({ persistedAs }) => persistedAs));
	return stored.flatMap((topology) =>
		Object.entries(topologyEdges(topology)).flatMap(([key, edge]) =>
			edgeRanges(edge)
				.filter((range) => !isOpenRange(range) && !declared.has(range))
				.map((range) => `${topology.persistedAs}.${key} → ${range}`),
		),
	);
}
