/**
 * A record as plain HTML, which the server writes into the page it serves at the record's address: the record's fields, its edges as links
 * to the addresses of the records they reach, and links to its other formats. A reader without access to the page's calls, or without
 * scripts, reads the record from it. Each value is escaped, and each address is relative to the record's own, so it carries whatever prefix
 * serves the page.
 */
import { esc } from "@haibun/core/lib/domains/document-content.js";
import { RECORD_REL, type TCallLinks } from "@haibun/core/lib/domains/call-links.js";
import { HYPERMEDIA } from "@haibun/core/lib/domains/protocol.js";
import { webOriginOf } from "@haibun/core/lib/domains/web-address.js";
import { RECORD_PREFIX, type TRecordNamespace } from "@haibun/core/lib/domains/resource-identity.js";
import { contentAddressOf, hasRecordAddress, readIdOf, recordAddress, recordListAddress } from "@haibun/core/lib/records/derivations/record-iri.js";
import type { TIndividualWithEdges } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { PHRASE } from "../domains/guide.js";
import { listOfSaid } from "./record-list.js";
import { PAIR_READS_SAID, SERVED_RECORD_ID } from "../domains/elements.js";

/** The namespace of the records beside a record, relative to its address, `/records/<type>/<id>`. */
const BESIDE: TRecordNamespace = { prefix: RECORD_PREFIX, namespace: "../" };
/** The keys of a read record that aren't fields it states: its links, its context, its identity and its type, which the heading states. */
const NOT_FIELDS: readonly string[] = [HYPERMEDIA.LINKS, "@context", "@id", "@type"];

/** The text of the link to the file a record holds. */
export const FILE_SAID = "Open the file this record holds";

/** Returns a link to `href`, an address this module derives or one of the web. */
const link = (href: string, text: string, attributes = ""): string => `<a href="${esc(href)}"${attributes}>${esc(text)}</a>`;

/** Returns a value a record states: an address of the web as a link, another text as itself, a list as a list and any other value as JSON. */
function valueHtml(value: unknown): string {
	if (Array.isArray(value)) return `<ul>${value.map((one) => `<li>${valueHtml(one)}</li>`).join("")}</ul>`;
	if (typeof value !== "string") return esc(JSON.stringify(value));
	return webOriginOf(value) === undefined ? esc(value) : link(value, value, ' rel="nofollow noreferrer"');
}

/** Returns a link to the record `named`, or its type and id alone where its id has no address. */
const recordLinkHtml = ({ label, id }: TRecordName): string => (hasRecordAddress(id) ? link(recordAddress(BESIDE, label, id), `${label} ${id}`) : esc(`${label} ${id}`));

/** Returns the call that reads the file a record holds, as its links state it, or undefined for a record that holds none. */
export const contentCallOf = ({ vertex }: Pick<TIndividualWithEdges, "vertex">) => (vertex[HYPERMEDIA.LINKS] as TCallLinks | undefined)?.[RECORD_REL.content];

/** Returns the record `named` a read returned, under its `title`, with its links to `formats`, each a media type its address serves, to the file it holds, and to the list of its type where the instance has `listed` it to every reader. */
export function recordHtml(
	{ label, id }: TRecordName,
	{ vertex, edges }: Pick<TIndividualWithEdges, "vertex" | "edges">,
	{ title, type, formats, listed }: { title: string; type: string; formats: readonly string[]; listed: boolean },
): string {
	const fields = Object.entries(vertex).filter(([key, value]) => !NOT_FIELDS.includes(key) && value !== undefined && value !== null);
	const reached = edges.flatMap(({ type: rel, direction, target }) => {
		const targetLabel = target["@type"];
		return typeof targetLabel !== "string" || targetLabel === "" ? [] : [{ rel: direction === "in" ? `is ${rel} of` : rel, record: { label: targetLabel, id: readIdOf(target) } }];
	});
	const stated = [
		...fields.map(([field, value]) => `<dt>${esc(field)}</dt><dd>${valueHtml(value)}</dd>`),
		...reached.map(({ rel, record }) => `<dt>${esc(rel)}</dt><dd>${recordLinkHtml(record)}</dd>`),
	];
	const alternates = formats.map((mediaType) => link("", mediaType, ` rel="alternate" type="${esc(mediaType)}"`));
	const file = contentCallOf({ vertex }) === undefined ? "" : `\n<p>${link(contentAddressOf(recordAddress(BESIDE, label, id)), FILE_SAID, ' rel="enclosure"')}</p>`;
	const list = listed ? `\n<p>${link(recordListAddress(BESIDE, label), listOfSaid(label), ' rel="collection"')}</p>` : "";
	return `<article id="${SERVED_RECORD_ID}">
<h1>${esc(title)}</h1>
<p>A record of the type ${link(type, label, ' rel="type"')}. This address also serves it as ${alternates.join(", ")}, by the request's Accept header.</p>${file}${list}
<dl>${stated.join("\n")}</dl>
</article>`;
}

/** Returns the statement of an address no record is served at to its reader, with a link to the page that pairs the reader's browser where
 *  the deployment names one. */
export const noRecordHtml = (said: string, pairing: string | undefined): string =>
	`<p>${esc(said)}${pairing === undefined ? "" : ` ${link(pairing, PHRASE.signIn.said)} ${PAIR_READS_SAID}`}</p>`;
