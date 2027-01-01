/** The terms of other vocabularies that haibun names, and the names that a published vocabulary's document defines, which a test compares. */
import { Parser } from "n3";
import * as z from "zod";
import { MEDIA_TYPE } from "../domains/media-types.js";
import * as VOCABULARY from "../domains/vocabularies.js";

const PrefixSchema = z.custom<keyof typeof VOCABULARY.NAMESPACE>((prefix) => typeof prefix === "string" && prefix in VOCABULARY.NAMESPACE, "a prefix that NAMESPACE binds");
/** The names under each vocabulary's namespace that the document published at `source` defines. */
export const PublishedTermsSchema = z.array(z.strictObject({ prefix: PrefixSchema, source: z.url(), terms: z.array(z.string()) }));
export type TPublishedTerms = z.infer<typeof PublishedTermsSchema>;

const NAME = /^[\w-]+$/;
/** The vocabularies haibun publishes itself, whose terms its own declarations define. */
const OWN: readonly string[] = [VOCABULARY.SHU_VOCABULARY.prefix];
const OTHERS = Object.entries(VOCABULARY.NAMESPACE).filter(([prefix]) => !OWN.includes(prefix));

const textsOf = (value: unknown): string[] => (typeof value === "string" ? [value] : value !== null && typeof value === "object" ? Object.values(value).flatMap(textsOf) : []);

/** Returns the IRI of each term that an N3 document's rules and statements name. A rule that names a term no vocabulary defines matches nothing, and its reader isn't told. */
export const n3Iris = (text: string): string[] =>
	new Parser({ format: MEDIA_TYPE.n3 }).parse(text).flatMap(({ subject, predicate, object }) => [subject.value, predicate.value, object.value]);

/** Returns each term of another vocabulary among `iris` and the exports of `vocabularies.ts`, which state one by its whole IRI or its compact one. */
export function statedTerms(iris: readonly string[] = []): string[] {
	const stated = new Set([...textsOf({ ...VOCABULARY }).map((text) => VOCABULARY.expandedIri(text) ?? text), ...iris]);
	return [...stated].filter((iri) => OTHERS.some(([, namespace]) => iri.startsWith(namespace) && NAME.test(iri.slice(namespace.length))));
}

/** Returns the names under `prefix` that a published document defines: the subjects of a Turtle, N3 or N-Quads document, the `@id` of each term of a JSON-LD document, the first value of each row of a CSV
 *  registry, and in RDF/XML, HTML or plain text each name that an element is identified by or that the text states by its whole IRI. */
export function definedTerms(text: string, mediaType: string, prefix: TPublishedTerms[number]["prefix"]): string[] {
	const namespace = VOCABULARY.NAMESPACE[prefix];
	const named = (iris: readonly (string | undefined)[]) =>
		iris.flatMap((iri = "") => (iri.startsWith(namespace) ? [iri.slice(namespace.length)] : iri.startsWith(`${prefix}:`) ? [iri.slice(prefix.length + 1)] : []));
	const defined = (): (string | undefined)[] => {
		if (/turtle|n3|n-quads/.test(mediaType))
			return named(
				new Parser({ format: mediaType.includes(MEDIA_TYPE.nQuads) ? MEDIA_TYPE.nQuads : MEDIA_TYPE.n3, baseIRI: namespace }).parse(text).map(({ subject }) => subject.value),
			);
		if (mediaType.includes("json")) return named([...text.matchAll(/"@id"\s*:\s*"([^"]+)"|"[\w-]+"\s*:\s*"([^"]+)"/g)].map(([, id, short]) => id ?? short));
		if (mediaType.includes("csv")) return [...text.matchAll(/^([\w-]+),/gm)].map(([, name]) => name);
		const identified = [...text.matchAll(/\b(?:rdf:about|rdf:ID|id)=["'](?:[^"'#]*#|&\w+;)?(?:rf-|\w+:)?([\w-]+)["']/g)].map(([, name]) => name);
		return [...identified, ...named([...text.matchAll(/https?:\/\/[^\s"'<>&]+/g)].map(([iri]) => iri))];
	};
	return [...new Set(defined())].filter((name): name is string => name !== undefined && NAME.test(name)).sort();
}
