/**
 * A document of the haibun namespace as a page a person reads: a term's label and description, what the types state of it, with a link to each
 * other term, and the same statements as Turtle. An instance serves the page at the term's address and a generator writes it to a file, so its
 * links are relative, each with the extension that the host's files have. Each value is escaped.
 */
import type { Quad, Term } from "@rdfjs/types";
import { esc } from "../../domains/document-content.js";
import { MEDIA_TYPE } from "../../domains/media-types.js";
import { HAIBUN_NS } from "../../domains/resource-identity.js";
import { RDFS } from "../../domains/vocabularies.js";
import { webOriginOf } from "../../domains/web-address.js";
import type { TNamespaceDocuments } from "../domains/namespace.js";
import { rdfText } from "./rdf-text.js";

/** The heading of the index of a namespace's terms. */
export const NAMESPACE_INDEX_TITLE = "Terms of the haibun namespace";

/** How a host names its pages: the extension a link to a term's page has, and the address of the Turtle of a page. */
export type TPageNames = { extension: string; turtle: string };
/** The pages an instance serves: a term's page and its Turtle are both at the term's address, by the request's Accept header. */
export const SERVED_PAGES: TPageNames = { extension: "", turtle: "" };

const page = (title: string, turtle: string, body: string): string => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>${esc(title)}</title>
<link rel="alternate" type="${MEDIA_TYPE.turtle}" href="${esc(turtle)}">
</head>
<body>
${body}
</body>
</html>
`;

const link = (href: string, text: string): string => `<a href="${esc(href)}">${esc(text)}</a>`;

/** Returns the compact form of an IRI, by the longest namespace of `prefixes` it is under, or the IRI itself. */
function compact(iri: string, prefixes: Readonly<Record<string, string>>): string {
	const [prefix, namespace] = Object.entries(prefixes)
		.filter(([, bound]) => iri.startsWith(bound))
		.sort(([, a], [, b]) => b.length - a.length)[0] ?? ["", ""];
	return namespace === "" ? iri : `${prefix}:${iri.slice(namespace.length)}`;
}

/** Returns a term of a statement: a link where it has a page of the namespace or an address of the web, and a literal as its text. */
function termHtml({ termType, value }: Pick<Term, "termType" | "value">, { namespace, prefixes, names }: TNamespaceDocuments, { extension }: TPageNames): string {
	if (termType !== "NamedNode") return esc(value);
	const base = [namespace, HAIBUN_NS].find((under) => value.startsWith(under));
	const [name, fragment] = base === undefined ? [undefined, undefined] : value.slice(base.length).split("#");
	const said = compact(value, prefixes);
	if (name !== undefined && names.includes(name)) return link(`${encodeURIComponent(name)}${extension}${fragment === undefined ? "" : `#${encodeURIComponent(fragment)}`}`, said);
	return webOriginOf(value) === undefined ? esc(said) : link(value, said);
}

/** Returns the page of the document `name`, whose statements are `stated`. */
export function namespaceTermHtml(documents: TNamespaceDocuments, name: string, stated: readonly Quad[], names: TPageNames): string {
	const iri = `${documents.namespace}${name}`;
	const stating = (predicate: string) => stated.find((each) => each.subject.value === iri && each.predicate.value === predicate)?.object.value;
	const [label = name, comment] = [stating(RDFS.label), stating(RDFS.comment)];
	const subjects = Map.groupBy(
		stated.filter(({ subject, object }) => subject.termType === "NamedNode" && object.termType !== "BlankNode"),
		({ subject }) => subject.value,
	);
	const sections = [...subjects].map(([subject, quads]) => {
		const [, fragment] = subject.split("#");
		const rows = quads.map(({ predicate, object }) => `<dt>${termHtml(predicate, documents, names)}</dt><dd>${termHtml(object, documents, names)}</dd>`);
		return `<section${fragment === undefined ? "" : ` id="${esc(fragment)}"`}>
<h2>${termHtml({ termType: "NamedNode", value: subject }, documents, names)}</h2>
<dl>
${rows.join("\n")}
</dl>
</section>`;
	});
	return page(
		label,
		names.turtle,
		`<h1>${esc(label)}</h1>
<p><code>${esc(iri)}</code></p>
${comment === undefined ? "" : `<p>${esc(comment)}</p>\n`}${sections.join("\n")}
<h2>Turtle</h2>
<pre>${esc(rdfText(stated, MEDIA_TYPE.turtle, documents.prefixes))}</pre>`,
	);
}

/** Returns the page that links each document of the namespace, `listed` where the page lists some of them. */
export const namespaceIndexHtml = (documents: TNamespaceDocuments, names: TPageNames, listed: readonly string[] = documents.names): string =>
	page(
		NAMESPACE_INDEX_TITLE,
		names.turtle,
		`<h1>${NAMESPACE_INDEX_TITLE}</h1>
<p><code>${esc(documents.namespace)}</code>, also as ${link(names.turtle, "one Turtle document")}.</p>
<ul>
${listed.map((name) => `<li>${link(`${encodeURIComponent(name)}${names.extension}`, name)}</li>`).join("\n")}
</ul>`,
	);
