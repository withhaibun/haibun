/**
 * The SHACL shape of each persisted type, generated from the declaration: the type's class as the shape's target, each field and
 * edge as a property shape by the IRI the processed served context gives it, and the constraints its JSON Schema states. A shape
 * is the weaker public contract and the type's Zod schema the stronger one: a refinement, a transform and the authority to write
 * aren't stated, so every record the schema accepts conforms to its shape and a record that conforms may still be refused.
 */
import { DataFactory } from "n3";
import type { Quad, Quad_Object, Quad_Subject } from "@rdfjs/types";
import { buildConcernCatalog, iriIn, isVocabularyEdge, type TConcernCatalog } from "../../domains/hypermedia.js";
import { hypermediaDomainMap } from "../../domains/domains.js";
import { contentFieldsOf } from "../../domains/domain-topology.js";
import { HAIBUN_PREFIX, LinkRelations, type THypermediaTopology, type TRegisteredDomain } from "../../domains/resources.js";
import { OWL, RDF, SCHEMA, SH, XSD } from "../../domains/vocabularies.js";
import { linksContent } from "./record-iri.js";
import { statedDefinition, TERM_KIND, type TTermDefinition, type TTermDefinitions } from "./term-definitions.js";

const { namedNode, literal, quad } = DataFactory;
/** A blank node labelled by `label` with each character a Turtle label can't hold replaced, so a writer states it as the label states it. */
const blankNode = (label: string) => DataFactory.blankNode(label.replace(/[^\w-]/g, "_"));
/** A JSON Schema as a field states it. */
type TJsonSchema = Record<string, unknown>;

/** The relations a store states for each record, which a write doesn't state: a record without one conforms. */
const SERVER_MANAGED_RELS: readonly string[] = [LinkRelations.GENERATED_AT_TIME.rel, LinkRelations.ACCESS_LEVEL.rel];

/** What any record may state that its type doesn't declare, apart from an edge of the vocabulary: its class, and `owl:sameAs`, by which RDF states that a record is
 *  the resource its own id addresses. */
const STATED_OF_ANY_RECORD: readonly string[] = [RDF.type, OWL.sameAs];
/** What a record of a type that links a file may state besides: `schema:contentUrl`, by which RDF states where the file is served. */
const STATED_OF_A_FILE: readonly string[] = [SCHEMA.contentUrl];

/** The suffix of the name of a type's shape, which follows the type's label in the served namespace. */
export const SHAPE_SUFFIX = "Shape";

/** Returns the namespace of haibun's own terms that the served context binds, under which a type's shape is named. */
function shapeNamespace(context: Record<string, unknown>): string {
	const namespace = context[HAIBUN_PREFIX];
	if (typeof namespace !== "string")
		throw new Error(`the JSON-LD context doesn't define the prefix ${HAIBUN_PREFIX}, so a type's shape can't be named. Pass the context that getJsonLdContext returns.`);
	return namespace;
}

const isSchema = (value: unknown): value is TJsonSchema => typeof value === "object" && value !== null && !Array.isArray(value);
/** Returns a field's schema without the null alternative a nullable field states. */
function unnullable(field: TJsonSchema): TJsonSchema {
	const held = Array.isArray(field.anyOf) ? field.anyOf.filter((entry) => !(isSchema(entry) && entry.type === "null")) : [];
	const single = held.length === 1 ? held[0] : undefined;
	return Array.isArray(field.anyOf) && isSchema(single) ? unnullable(single) : field;
}

/** How many values a field states: one, or a list of them, which may be empty where the schema states no least length. */
type TValueCount = { list: boolean; mayBeEmpty: boolean };
const ONE_VALUE: TValueCount = { list: false, mayBeEmpty: false };
/** The kind of value a field's JSON Schema states: the datatype of a scalar, and how many of them the field holds. */
type TValueKind = TValueCount & { datatype?: string; schema: TJsonSchema };
const DATATYPE_OF_TYPE: Readonly<Record<string, string>> = /* @__PURE__ */ (() => ({ string: XSD.string, integer: XSD.integer, boolean: XSD.boolean }))();

function valueKindOf(field: TJsonSchema): TValueKind {
	const schema = unnullable(field);
	if (schema.type === "array" && isSchema(schema.items)) return { ...valueKindOf(schema.items), list: true, mayBeEmpty: !(Number(schema.minItems) > 0) };
	return { ...ONE_VALUE, schema, ...(typeof schema.type === "string" && DATATYPE_OF_TYPE[schema.type] !== undefined ? { datatype: DATATYPE_OF_TYPE[schema.type] } : {}) };
}

/** An RDF list of terms, as its quads and its head. */
function listOf(label: string, items: readonly Quad_Object[]): { head: Quad_Subject; quads: Quad[] } {
	const nodes = items.map((_, at) => blankNode(`${label}-${at}`));
	const quads = items.flatMap((item, at) => [
		quad(nodes[at] as Quad_Subject, namedNode(RDF.first), item),
		quad(nodes[at] as Quad_Subject, namedNode(RDF.rest), at + 1 < nodes.length ? (nodes[at + 1] as Quad_Object) : namedNode(RDF.nil)),
	]);
	return { head: items.length === 0 ? namedNode(RDF.nil) : (nodes[0] as Quad_Subject), quads };
}

const integer = (value: number) => literal(String(value), namedNode(XSD.integer));

/** Returns the quad of a property shape that states `name` with `object`. */
const statement = (shape: Quad_Subject, name: string, object: Quad_Object): Quad => quad(shape, namedNode(name), object);

/** The constraints a text field's schema states of its values: a pattern, a length and the values it enumerates. */
function textConstraints(shape: Quad_Subject, schema: TJsonSchema): Quad[] {
	const values = Array.isArray(schema.enum) ? schema.enum : [];
	const enumerated =
		values.length > 0 && values.every((value) => typeof value === "string")
			? listOf(
					`${shape.value}-in`,
					values.map((value) => literal(String(value))),
				)
			: undefined;
	return [
		...(typeof schema.pattern === "string" ? [statement(shape, SH.pattern, literal(schema.pattern))] : []),
		...(typeof schema.minLength === "number" ? [statement(shape, SH.minLength, integer(schema.minLength))] : []),
		...(typeof schema.maxLength === "number" ? [statement(shape, SH.maxLength, integer(schema.maxLength))] : []),
		...(enumerated === undefined ? [] : [statement(shape, SH.in, enumerated.head), ...enumerated.quads]),
	];
}

/** The constraints a property shape states of a field's values, from the field's definition and JSON Schema. A value of an IRI field is
 *  a named node where it expands to an absolute IRI, and a literal otherwise. A value without a datatype is a literal. */
function constraintsOf(shape: Quad_Subject, definition: TTermDefinition, { datatype: declared, schema }: TValueKind): Quad[] {
	if (definition.kind === TERM_KIND.iri || definition.kind === TERM_KIND.vocabulary) return [statement(shape, SH.nodeKind, namedNode(SH.IRIOrLiteral))];
	if (definition.kind === TERM_KIND.json) return [statement(shape, SH.datatype, namedNode(RDF.JSON))];
	const datatype = definition.datatype ?? declared;
	if (datatype === undefined) return [statement(shape, SH.nodeKind, namedNode(SH.Literal))];
	return [statement(shape, SH.datatype, namedNode(datatype)), ...(datatype === XSD.string ? textConstraints(shape, schema) : [])];
}

/** Returns the property shape of a field or an edge, by the path it states. */
function propertyShape(typeShape: Quad_Subject, field: string, path: string, constraints: (shape: Quad_Subject) => Quad[], counts: { required: boolean; list: boolean }): Quad[] {
	const shape = blankNode(`${typeShape.value}-${field}`);
	return [
		quad(typeShape, namedNode(SH.property), shape),
		quad(shape, namedNode(RDF.type), namedNode(SH.PropertyShape)),
		quad(shape, namedNode(SH.path), namedNode(path)),
		...(counts.required ? [quad(shape, namedNode(SH.minCount), integer(1))] : []),
		...(counts.list ? [] : [quad(shape, namedNode(SH.maxCount), integer(1))]),
		...constraints(shape),
	];
}

/** Returns the relation, by its IRI, of each term the served context names as an edge that any type may hold, as `wasGeneratedBy` is. */
export const vocabularyEdgesOf = (context: Record<string, unknown>): Map<string, string> =>
	new Map(
		Object.entries(context).flatMap(([term, entry]) =>
			isVocabularyEdge(term) && typeof entry === "object" && entry !== null && "@id" in entry ? [[iriIn(context, String(entry["@id"])), term] as const] : [],
		),
	);

/** Returns the quads of one type's shape. */
function typeShapeQuads(
	label: string,
	topology: THypermediaTopology,
	catalog: TConcernCatalog,
	context: Record<string, unknown>,
	fields: ReadonlyMap<string, TTermDefinition>,
): Quad[] {
	const concern = catalog.persisted[label];
	if (concern === undefined) throw new Error(`${label} isn't a persisted type, so it has no shape. Name a persisted type that the steppers declare.`);
	const shape = namedNode(`${shapeNamespace(context)}${label}${SHAPE_SUFFIX}`);
	const stored = (concern.jsonSchema.properties ?? {}) as Record<string, unknown>;
	const required = new Set(Array.isArray(concern.jsonSchema.required) ? concern.jsonSchema.required : []);
	const content = new Set(contentFieldsOf(topology.properties).map(({ field }) => field));
	const states = (field: string) => isSchema(stored[field]) && !content.has(field);
	const counts = (field: string, rel: string, { list, mayBeEmpty }: TValueCount) => ({ required: required.has(field) && !mayBeEmpty && !SERVER_MANAGED_RELS.includes(rel), list });
	const properties = Object.entries(concern.properties).flatMap(([field, { rel }]) => {
		const definition = statedDefinition(concern, fields, field);
		// A closed shape admits the classes a record states (`STATED_OF_ANY_RECORD`), and a record's own IRI states its id.
		if (definition === undefined || "classes" in definition || !states(field)) return [];
		const kind = valueKindOf(stored[field] as TJsonSchema);
		const count = counts(field, rel, definition.kind === TERM_KIND.json ? ONE_VALUE : kind);
		return propertyShape(shape, field, definition.iri, (property) => constraintsOf(property, definition, kind), count);
	});
	const edges = Object.entries(concern.edges).flatMap(([edge, { rel }]) => {
		const definition = statedDefinition(concern, fields, edge);
		if (definition === undefined) return [];
		const count = counts(edge, rel, isSchema(stored[edge]) ? valueKindOf(stored[edge]) : { list: true, mayBeEmpty: true });
		return propertyShape(shape, edge, definition.iri, (property) => [quad(property, namedNode(SH.nodeKind), namedNode(SH.IRI))], count);
	});
	const ignored = listOf(
		`${shape.value}-ignored`,
		[...STATED_OF_ANY_RECORD, ...(linksContent(topology) ? STATED_OF_A_FILE : []), ...vocabularyEdgesOf(context).keys()].map((iri) => namedNode(iri)),
	);
	return [
		quad(shape, namedNode(RDF.type), namedNode(SH.NodeShape)),
		quad(shape, namedNode(SH.targetClass), namedNode(iriIn(context, label))),
		quad(shape, namedNode(SH.closed), literal("true", namedNode(XSD.boolean))),
		quad(shape, namedNode(SH.ignoredProperties), ignored.head),
		...ignored.quads,
		...properties,
		...edges,
	];
}

/**
 * Returns the shape of each persisted type of `domains` as quads: a NodeShape named `<hbn><Label>Shape` that targets the type's class
 * and is closed over the type's fields and edges, with a property shape for each stored field and each edge. A field's datatype
 * is the processed context's, or else the one its JSON Schema states; a field whose values are IRIs states an IRI or a literal.
 * Fields a Body holds, the fields a store states of each record, and a list that may be empty aren't required. `definitions` are the served context's
 * processed term definitions of the types.
 */
export function projectShapeQuads(domains: Readonly<Record<string, TRegisteredDomain>>, context: Record<string, unknown>, definitions: TTermDefinitions): Quad[] {
	const catalog = buildConcernCatalog({ ...domains }, []);
	const byLabel = hypermediaDomainMap({ ...domains });
	return Object.keys(catalog.persisted).flatMap((label) => {
		const [domain, fields] = [byLabel.get(label), definitions.get(label)];
		if (domain === undefined || fields === undefined)
			throw new Error(
				`the term definitions don't include the type ${label}, so its shape can't be built. Pass the definitions that resolveTermDefinitions returns for the same domains.`,
			);
		return typeShapeQuads(label, domain.topology, catalog, context, fields);
	});
}
