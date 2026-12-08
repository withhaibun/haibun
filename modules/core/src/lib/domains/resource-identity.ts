/**
 * The identity of a graph resource: its id and type, the namespace its IRIs take, and the base schema every persisted type extends.
 */
import * as z from "zod";
import { stripTrailingSlash } from "./local-origin.js";
import { AccessLevelSchema } from "./access-levels.js";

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

/** The namespace of the records' IRIs: the @context prefix a record's `@id` states, and the namespace the prefix stands for in
 *  the served context. An application serves its records under its own prefix and namespace, which its context states, and haibun serves
 *  its records under haibun's namespace. */
const RecordNamespaceSchema = z.object({ prefix: z.string().min(1), namespace: z.string().min(1) });
export type TRecordNamespace = z.infer<typeof RecordNamespaceSchema>;
/** The namespace of haibun's records, which an application's runtime replaces with the application's namespace. */
export const HAIBUN_RECORD_NAMESPACE: TRecordNamespace = { prefix: HAIBUN_PREFIX, namespace: HAIBUN_NS };

/** Returns the haibun namespace under a request origin (`https://192.0.2.9:8223` → `…/ns/`), or the canonical stem
 *  without an origin. Pass the result to getJsonLdContext's `haibunNs`. */
export function haibunNsForHost(baseOrigin?: string): string {
	return baseOrigin ? `${stripTrailingSlash(baseOrigin)}${HAIBUN_NS_PATH}` : HAIBUN_NS;
}

/**
 * The base schema that every type persisted as a vertex in a quad store extends. Every persisted type states
 * `accessLevel` in its schema and its topology, so every row has a level at read time. A record that doesn't state a
 * level takes a level its type declares at write time, by the rule of `writtenAt`. A type that
 * doesn't declare the property can't classify its records. A store's registration guard enforces the declaration, and
 * this base schema supplies it.
 */
export const SameAsSchema = z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]);

export const PersistedVertexSchema = z.object({
	accessLevel: AccessLevelSchema.optional().describe("How widely the record is shared. A record that doesn't state a level is classified by its type at write time."),
	sameAs: SameAsSchema.optional().describe("IRIs that identify the same resource, such as a file:// address of its JSON-LD document."),
});
/** Returns a type's stored schema and the fields every record of the type has, from the schema its declaration states and those
 *  fields' keys: the stored schema doesn't require them, so the topology's `required` and the schema's optionality are one list. */
export function openWorld<Shape extends z.ZodRawShape, K extends keyof Shape & string>(schema: z.ZodObject<Shape>, required: readonly K[]) {
	const optional = Object.fromEntries(required.map((key) => [key, z.optional(schema.shape[key] as Shape[K])])) as { [P in K]: z.ZodOptional<Shape[P]> };
	return { schema: schema.extend(optional), required };
}
