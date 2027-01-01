/**
 * The identity of a graph resource: its id and type, the namespace its IRIs take, and the base schema every persisted type extends.
 */
import * as z from "zod";
import { stripTrailingSlash } from "./local-origin.js";
import { unwrapToShape } from "./zod-unwrap.js";
import { AccessLevelSchema, type AccessLevel } from "./access-levels.js";

/**
 * The shape of every identifiable, typed record.
 * `id` is the identifier, emitted as the IRI in JSON-LD. `type` is the RDF class, typically a compact IRI such as
 * "as:Document", which the JSON-LD context maps to `@type`.
 *
 * Field names follow W3C JSON-LD-based data models, with unquoted `id` and `type` as in ActivityStreams 2.0. The context
 * produces the `@id` and `@type` JSON-LD keywords at serialization time.
 */
export const ResourceSchema = z.object({ id: z.string(), type: z.string() });
/** The root node label. It stands for any resource. Use it as an edge range when the target is polymorphic. */
export const RESOURCE_LABEL = "Resource";

/** haibun's canonical vocabulary namespace. It is the base where a request doesn't supply a serving host, and a consumer
 *  publishes a sub-vocabulary under it. A served @context binds `hbn` under the request host instead. */
export const HAIBUN_NS = "https://withhaibun.github.io/ns/";
export const HAIBUN_NS_PATH = "/ns/";
/** The @context prefix bound to the haibun namespace. Any other prefix names a separate vocabulary, not haibun's. */
export const HAIBUN_PREFIX = "hbn";
export const HAIBUN_PREFIXES = [HAIBUN_PREFIX] as const;

/** The prefix of a record's `@id`, which every instance states: `record:note/n1`. */
export const RECORD_PREFIX = "record";
/** The path an instance serves its records under. A type's name follows it, so no type can take the address of another route. */
export const RECORDS_PATH = "/records/";
/** The route of a record's address. An instance serves the record there, and its calls below it (`/rpc`, the MCP endpoint), which a capability whose target is that address reaches. */
export const RECORD_ROUTE = `${RECORDS_PATH}:type/:id`;
/** The route of the list of a type's records, and that of the types an instance lists. */
export const RECORD_LIST_ROUTE = `${RECORDS_PATH}:type`;
export const RECORD_TYPES_ROUTE = RECORDS_PATH.slice(0, -1);

/** The namespace the records' prefix stands for in a served context and in RDF: `<origin>/records/`, where the instance serves each record. */
export type TRecordNamespace = { readonly prefix: typeof RECORD_PREFIX; readonly namespace: string };
/** Returns the namespace of the records of the instance served at `origin`. */
export const recordsAt = (origin: string): TRecordNamespace => ({ prefix: RECORD_PREFIX, namespace: `${stripTrailingSlash(origin)}${RECORDS_PATH}` });
/** The namespace of the records of a process that serves no origin, such as a unit test. Its domain is reserved and never resolves
 *  (RFC 2606 §2), so an address under it can't be mistaken for one that serves the record. */
export const UNSERVED_RECORDS: TRecordNamespace = recordsAt("https://instance.invalid");

/** Returns the haibun namespace under a request origin (`https://192.0.2.9:8223` → `…/ns/`), or the canonical stem
 *  without an origin. Pass the result to getJsonLdContext's `haibunNs`. */
export function haibunNsForHost(baseOrigin?: string): string {
	return baseOrigin ? `${stripTrailingSlash(baseOrigin)}${HAIBUN_NS_PATH}` : HAIBUN_NS;
}

/** Where the site serves haibun's JSON-LD `@context` document: its well-known address, and its alias under the haibun
 *  namespace. The document served here is the one source of every term a record's field resolves to, so a record states this
 *  address as its `@context` and doesn't carry a copy of the document. */
export const CONTEXT_DOCUMENT = { wellKnown: "/.well-known/haibun-context.jsonld", namespace: "/ns/context.jsonld" } as const;

/** Returns the address the context document is read at by a reader whose host serves the haibun namespace `haibunNs`: the
 *  namespace's own route with the document's file name, so the address a record states is the address that host serves. Pass
 *  the `haibunNs` of `haibunNsForHost`. */
export const contextDocumentAddress = (haibunNs: string): string => new URL(CONTEXT_DOCUMENT.namespace.slice(CONTEXT_DOCUMENT.namespace.lastIndexOf("/") + 1), haibunNs).href;

/** IRIs that identify the same resource as a record, such as the IRI another instance names it by. Every store refuses a write of the
 *  address of a local file (`refuseLocalFileIdentity`). */
export const SameAsSchema = z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]);

/**
 * The base schema that every type persisted as a vertex in a quad store extends. Every persisted type states
 * `accessLevel` in its schema and its topology, so every row has a level at read time. A store writes a record that doesn't
 * state a level at the level `leveledParts` returns once as the store receives the record. A store's registration refuses a type
 * whose schema doesn't derive from this base (`derivesFromPersistedVertex`).
 */
export const PersistedVertexSchema = z.object({
	accessLevel: AccessLevelSchema.describe("How widely the record is shared. A store writes each record at the level its writer states, one its type declares."),
});

/** The part a type composes where its records have identities outside the store: the address it is served at elsewhere, an activity's id another server sent.
 *  A type without outside identities doesn't state `sameAs`, so a write that states it is refused, and an identity value is read by value
 *  from the types that state it. */
export const OutsideIdentityPart = z.object({
	sameAs: SameAsSchema.optional().describe("IRIs that identify the same resource, each one that any reader can use, so not the address of a local file."),
});
/** Whether a type's schema derives from `PersistedVertexSchema`: its `accessLevel` is the base's required field, by its description,
 *  which a module loaded from source and from its build holds alike. A store's registration refuses a persisted type that doesn't. */
export const derivesFromPersistedVertex = (schema: z.ZodType): boolean => {
	const level = unwrapToShape(schema)?.accessLevel;
	return level !== undefined && !level.safeParse(undefined).success && level.description === PersistedVertexSchema.shape.accessLevel.description;
};

/** A persisted record as a writer states it, before a store levels it: a record that doesn't state its level is written at the level
 *  the store holds it at, the level the call writes at, or its type's level (`leveledParts`). */
export type TUnleveledRecord<T extends { accessLevel: AccessLevel }> = Omit<T, "accessLevel"> & { accessLevel?: AccessLevel };

/** Returns a type's stored schema and the fields every record of the type has, from the schema its declaration states and those
 *  fields' keys: the stored schema doesn't require them, so the topology's `required` and the schema's optionality are one list. */
export function openWorld<Shape extends z.ZodRawShape, K extends keyof Shape & string>(schema: z.ZodObject<Shape>, required: readonly K[]) {
	const optional = Object.fromEntries(required.map((key) => [key, z.optional(schema.shape[key] as Shape[K])])) as { [P in K]: z.ZodOptional<Shape[P]> };
	return { schema: schema.extend(optional), required };
}
