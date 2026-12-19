/**
 * The processed term definitions of the served JSON-LD context: for each persisted type, each field's IRI and the kind of RDF
 * term its value is, as a JSON-LD processor expands a record of the type. The jsonld processor applies the served context,
 * then the type's scoped context with the standard contexts it references, so a term a standard context defines replaces the
 * type's own, and a field's scoped context applies to the field's values. A projection of records to RDF reads this table, so
 * its terms are those the records' JSON-LD states.
 */
import { jsonld as jsonldRaw, documentLoader } from "../../domains/jsonld-loader.js";
import { JSON_LD_KEYWORD } from "../../domains/hypermedia.js";
import { TERM_KIND, type TTermDefinition, type TTermDefinitions, type TTermKind, type TValueScope } from "../derivations/term-definitions.js";

/** A term's definition in a context jsonld has processed. A term a context sets to null holds null. */
type TTermMapping = { "@id"?: string | null; "@type"?: string; "@context"?: unknown; _prefix?: boolean } | null;
/** A context jsonld has processed: each term with its definition, and the vocabulary a bare name expands under. */
export type TActiveContext = { mappings: Map<string, TTermMapping>; "@vocab"?: string | null };
const jsonld: { processContext: (active: TActiveContext | null, local: unknown, options: { documentLoader: typeof documentLoader }) => Promise<TActiveContext> } = jsonldRaw;

/** Returns `local` applied to `active` by the jsonld processor, which resolves each context a URL names from the registered documents. */
export const processContext = (active: TActiveContext, local: unknown): Promise<TActiveContext> => jsonld.processContext(active, local, { documentLoader });
/** Returns the context a JSON-LD processor starts from. */
export const initialContext = (): Promise<TActiveContext> => jsonld.processContext(null, null, { documentLoader });

/** The kinds a term definition states as a keyword in its `@type`. Any other `@type` is the datatype of a literal. */
const KEYWORD_KINDS: ReadonlySet<string> = new Set([TERM_KIND.iri, TERM_KIND.vocabulary, TERM_KIND.json]);

/** Returns what a string value expands through under a processed context: each term's IRI, and each term a compact IRI takes as its prefix. */
function scopeOf(active: TActiveContext): TValueScope {
	const defined = [...active.mappings].flatMap(([term, mapping]): [string, string, boolean][] =>
		typeof mapping?.["@id"] === "string" ? [[term, mapping["@id"], mapping._prefix === true]] : [],
	);
	const vocab = active["@vocab"];
	return {
		terms: new Map(defined.map(([term, iri]) => [term, iri])),
		prefixes: new Map(defined.flatMap(([term, iri, prefix]) => (prefix ? [[term, iri]] : []))),
		...(typeof vocab === "string" ? { vocab } : {}),
	};
}

/** Returns a type's processed definitions from the context that is active for its records. A vocabulary field's scoped context is
 *  applied for the scope of the field's values. */
async function definitionsIn(active: TActiveContext): Promise<Map<string, TTermDefinition>> {
	const scope = scopeOf(active);
	const defined = await Promise.all(
		[...active.mappings].map(async ([term, mapping]): Promise<[string, TTermDefinition][]> => {
			const iri = mapping?.["@id"];
			if (mapping === null || typeof iri !== "string" || term.startsWith(JSON_LD_KEYWORD) || iri.startsWith(JSON_LD_KEYWORD)) return [];
			const type = mapping["@type"];
			const kind = type !== undefined && KEYWORD_KINDS.has(type) ? (type as TTermKind) : TERM_KIND.literal;
			const datatype = type === undefined || type.startsWith(JSON_LD_KEYWORD) ? undefined : type;
			// A field's scoped context is processed only for a vocabulary field, whose bare names expand under it. The scoped context of a
			// term a protected standard context defines redefines protected terms, which the processor's public entry refuses.
			const valueScope = kind !== TERM_KIND.vocabulary || mapping["@context"] === undefined ? scope : scopeOf(await processContext(active, mapping["@context"]));
			return [[term, { iri, kind, ...(datatype === undefined ? {} : { datatype }), scope: valueScope }]];
		}),
	);
	return new Map(defined.flat());
}

/** Returns each type's processed definitions under the served `context`: the terms active for a record whose `@type` is the
 *  type's label, which are the served context's with the type's scoped context applied. Throws where the context doesn't define
 *  a label, or the registered documents don't hold a context it references. */
export async function resolveTermDefinitions(context: Readonly<Record<string, unknown>>, labels: readonly string[]): Promise<TTermDefinitions> {
	const served = await processContext(await initialContext(), context);
	const resolved = await Promise.all(
		labels.map(async (label): Promise<[string, Map<string, TTermDefinition>]> => {
			const scoped = served.mappings.get(label)?.["@context"];
			if (scoped === undefined)
				throw new Error(`the JSON-LD @context doesn't define the type ${label} with a scoped context. Pass the context that getJsonLdContext returns for the type's domains.`);
			return [label, await definitionsIn(await processContext(served, scoped))];
		}),
	);
	return new Map(resolved);
}
