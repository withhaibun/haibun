/**
 * The haibun namespace as static files, for a host that can't choose a format by a request: the `@context`, the ontology, the context that signed
 * delegations name, an index, and one page for each term. Each is what an instance serves at the same name, so a published term states what an
 * instance states of it. A package that declares types beside haibun's publishes its own terms alone, in files whose names hold its name, so the two
 * packages' files stand in one directory.
 */
import { CAVEAT_CONTEXT, CAVEAT_CONTEXT_URL } from "../../domains/caveats.js";
import { getJsonLdContext } from "../../domains/hypermedia.js";
import { MEDIA_TYPE } from "../../domains/media-types.js";
import { HAIBUN_NS, RECORD_PREFIX, UNSERVED_RECORDS } from "../../domains/resource-identity.js";
import { namespaceIndexHtml, namespaceTermHtml, type TPageNames } from "../derivations/namespace-html.js";
import { rdfText } from "../derivations/rdf-text.js";
import { ONTOLOGY_NAME, type TNamespaceSource } from "../domains/namespace.js";
import { documentsOf } from "./namespace-documents.js";

/** A package that publishes beside haibun: its name, and the declarations whose terms haibun publishes. */
export type TPublishedBeside = { name: string; haibun: TNamespaceSource };

/** The files haibun publishes that aren't a term's page. */
export const NAMESPACE_FILE = { context: "context.jsonld", ontology: ONTOLOGY_NAME, index: "index.html", caveats: CAVEAT_CONTEXT_URL.slice(HAIBUN_NS.length) } as const;

/** Returns the name of a file for the package `name`: `context.jsonld` becomes `context-<name>.jsonld`. */
const besideName = (file: string, name: string): string => file.replace(".", `-${name}.`);

const json = (value: unknown): string => `${JSON.stringify(value, null, "\t")}\n`;

/** Returns the text of each file, by its path from the namespace's root. `source` holds the declarations of haibun and, where the files are those of a
 *  package `beside` it, that package's too. */
export async function namespaceFiles(source: TNamespaceSource, beside?: TPublishedBeside): Promise<Map<string, string>> {
	const named = (file: string): string => (beside === undefined ? file : besideName(file, beside.name));
	const built = await documentsOf(source, HAIBUN_NS, UNSERVED_RECORDS, named(NAMESPACE_FILE.ontology));
	// A published file names no instance's records, so their prefix isn't bound in it.
	const documents = { ...built, prefixes: Object.fromEntries(Object.entries(built.prefixes).filter(([prefix]) => prefix !== RECORD_PREFIX)) };
	const published = new Set(beside === undefined ? [] : (await documentsOf(beside.haibun, HAIBUN_NS, UNSERVED_RECORDS)).names);
	const listed = documents.names.filter((name) => !published.has(name));
	const own = new Set(listed.map((name) => `${HAIBUN_NS}${name}`));
	const ontology = documents.ontology.filter(({ subject }) => beside === undefined || own.has(subject.value) || own.has(String(subject.value.split("#")[0])));
	const names: TPageNames = { extension: ".html", turtle: named(NAMESPACE_FILE.ontology) };
	return new Map([
		[named(NAMESPACE_FILE.context), json(getJsonLdContext(source.domains, HAIBUN_NS))],
		[named(NAMESPACE_FILE.ontology), rdfText(ontology, MEDIA_TYPE.turtle, documents.prefixes)],
		...(beside === undefined ? [[NAMESPACE_FILE.caveats, json(CAVEAT_CONTEXT)] as const] : []),
		[named(NAMESPACE_FILE.index), namespaceIndexHtml(documents, names, listed)],
		...listed.flatMap((name) => {
			const stated = documents.about(name);
			return stated === undefined ? [] : [[`${name}${names.extension}`, namespaceTermHtml(documents, name, stated, names)] as const];
		}),
	]);
}
