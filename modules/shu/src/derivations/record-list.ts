/**
 * A page of records at its address: as an ActivityStreams collection, whose pages link each other, and as plain HTML, which a reader without
 * scripts follows from the types an instance lists to each record. A list states each record's address, its type and its title, and the
 * record states the rest at its own address.
 */
import { esc } from "@haibun/core/lib/domains/document-content.js";
import { RECORD_PREFIX, type TRecordNamespace } from "@haibun/core/lib/domains/resource-identity.js";
import { AS_CONTEXT_DOCUMENT, AS_TERM } from "@haibun/core/lib/domains/vocabularies.js";
import { pathSegment } from "@haibun/core/lib/domains/web-address.js";
import { hasRecordAddress, recordAddress, recordListAddress } from "@haibun/core/lib/records/derivations/record-iri.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { SERVED_RECORD_ID } from "../domains/elements.js";
import { GUIDE_TITLE, guideAddress, PHRASE } from "../domains/guide.js";

/** The names a list's address states its query by. */
export const LIST_PARAM = { search: "search", from: "from", to: "to", page: "page" } as const;
/** What narrows a list, as its address states it: the words each record holds, and the first and the last time of the records. */
export type TNarrowed = { readonly [P in Exclude<keyof typeof LIST_PARAM, "page">]?: string | undefined };

/** A record a list states: its name, its title, the IRI of its type and when what it records happened. */
export type TListedRecord = TRecordName & { readonly title: string; readonly type: string; readonly at?: string | undefined };
/** A page of a list: the type it lists, or undefined for a search of every type, what narrows it, its position from 1, its records, how many the whole list holds where that was counted, and whether a page follows. */
export type TListPage = {
	readonly label: string | undefined;
	readonly narrowed: TNarrowed;
	readonly page: number;
	readonly startsAt: number;
	readonly records: readonly TListedRecord[];
	readonly total: number | undefined;
	readonly follows: boolean;
};

/** What a list, its links and its form say. */
export const LIST_SAID = { all: "All types", search: "Search", show: "Show", from: "From", to: "To", previous: "Previous page", next: "Next page", none: "No records." } as const;
/** What the link from a record to the list of its type says. */
export const listOfSaid = (label: string): string => `Every ${label} you can read`;
/** What the count of a list says. */
const countSaid = ({ total }: Pick<TListPage, "total">): string =>
	total === undefined ? "More records than this instance counts." : `${total} ${total === 1 ? "record" : "records"}.`;

/** The namespace of the records from the address of a list, and from that of the types. */
const FROM_LIST: TRecordNamespace = { prefix: RECORD_PREFIX, namespace: "./" };
const FROM_TYPES: TRecordNamespace = { prefix: RECORD_PREFIX, namespace: "./records/" };

/** Returns the query of the address of a list's page, empty for the whole list. */
export function listQuery(narrowed: TNarrowed, page?: number): string {
	const stated = Object.values(LIST_PARAM).flatMap((name) => {
		const value = name === LIST_PARAM.page ? page : narrowed[name];
		return value === undefined ? [] : [[name, String(value)]];
	});
	return stated.length === 0 ? "" : `?${new URLSearchParams(stated).toString()}`;
}

/** Returns the collection at `address`, whose first page links its records, or the page of it that `asPage` asks for. */
export function listDocument(records: TRecordNamespace, address: string, list: TListPage, asPage: boolean): Record<string, unknown> {
	const at = (page?: number): string => `${address}${listQuery(list.narrowed, page)}`;
	const counted = list.total === undefined ? {} : { totalItems: list.total };
	if (!asPage)
		return { "@context": AS_CONTEXT_DOCUMENT, id: at(), type: AS_TERM.orderedCollection, ...(list.label === undefined ? {} : { name: list.label }), ...counted, first: at(1) };
	return {
		"@context": AS_CONTEXT_DOCUMENT,
		id: at(list.page),
		type: AS_TERM.orderedCollectionPage,
		partOf: at(),
		...counted,
		startIndex: list.startsAt,
		...(list.page > 1 ? { prev: at(list.page - 1) } : {}),
		...(list.follows ? { next: at(list.page + 1) } : {}),
		orderedItems: list.records.map(({ label, id, title, type }) => ({ id: recordAddress(records, label, id), type, name: title })),
	};
}

/** Returns a link to `href`, an address this module derives. */
const link = (href: string, text: string, attributes = ""): string => `<a href="${esc(href)}"${attributes}>${esc(text)}</a>`;

/** Returns the form that narrows the list at `action`, whose fields hold what narrows it now, with a search where the instance `searches` the list's records. */
function narrowingHtml(action: string, { search, from, to }: TNarrowed, searches: boolean): string {
	const field = (name: keyof TNarrowed, type: string, value: string | undefined): string =>
		`<label>${LIST_SAID[name]} <input type="${type}" name="${LIST_PARAM[name]}"${value === undefined ? "" : ` value="${esc(type === "date" ? value.slice(0, "2000-01-01".length) : value)}"`}></label>`;
	return `<form method="get" action="${esc(action)}" role="search">${searches ? `${field("search", "search", search)} ` : ""}${field("from", "date", from)} ${field("to", "date", to)} <button>${LIST_SAID.show}</button></form>`;
}

/** Returns a page of records as HTML, with the addresses of its records and of the pages beside it, and a search of the list where the instance `searches` it. */
export function listHtml(list: TListPage, searches: boolean): string {
	const { label, narrowed, page, startsAt, records, follows } = list;
	const [own, from] = label === undefined ? ["./records", FROM_TYPES] : [`./${pathSegment(label.toLowerCase())}`, FROM_LIST];
	const items = records.map(({ label: of, id, title, at }) => {
		const named = hasRecordAddress(id) ? link(recordAddress(from, of, id), title) : esc(title);
		return `<li>${named}${label === undefined ? ` (${esc(of)})` : ""}${at === undefined ? "" : ` <time datetime="${esc(at)}">${esc(at.slice(0, "2000-01-01".length))}</time>`}</li>`;
	});
	const beside = [
		...(page > 1 ? [link(`${own}${listQuery(narrowed, page - 1)}`, LIST_SAID.previous, ' rel="prev"')] : []),
		...(follows ? [link(`${own}${listQuery(narrowed, page + 1)}`, LIST_SAID.next, ' rel="next"')] : []),
	];
	return `<article id="${SERVED_RECORD_ID}">
<h1>${esc(label ?? LIST_SAID.search)}</h1>
<p>${link(label === undefined ? "./records" : "../records", LIST_SAID.all, ' rel="up"')}</p>
${narrowingHtml(own, narrowed, searches)}
<p>${records.length === 0 ? LIST_SAID.none : countSaid(list)}</p>
<ol start="${startsAt + 1}">${items.join("\n")}</ol>
<nav>${beside.join(" ")}</nav>
</article>`;
}

/** Returns the types an instance lists as HTML, under the heading of each group, with a search of them all where the instance `searches` any. */
export function typesHtml(groups: readonly { readonly heading?: string; readonly labels: readonly string[] }[], searches: boolean): string {
	const lists = groups
		.filter(({ labels }) => labels.length > 0)
		.map(({ heading, labels }) => {
			const items = labels.map((label) => `<li>${link(recordListAddress(FROM_TYPES, label), label)}</li>`).join("\n");
			return `${heading === undefined ? "" : `<h2>${esc(heading)}</h2>\n`}<ul>${items}</ul>`;
		});
	return `<article id="${SERVED_RECORD_ID}">
<h1>${link(guideAddress(".", "recordLists"), PHRASE.recordLists.said)}</h1>
${searches ? `${narrowingHtml("./records", {}, searches)}\n` : ""}${lists.length === 0 ? `<p>${LIST_SAID.none}</p>` : lists.join("\n")}
</article>`;
}

/** Returns what the page an app opens at says to a reader without scripts: where its records are listed, where every reader may read them, and the guide. `root` is the path from the page's address to the root. */
export const startHtml = (root: string, listed: boolean): string =>
	`<p>${listed ? `${link(`${root}records`, PHRASE.recordLists.said)} ` : ""}${link(`${root}guide`, GUIDE_TITLE)}</p>`;

/** Returns the link from what an address states to the app, which opens it at `href`. */
export const openInAppHtml = (href: string): string => `\n<p>${link(href, PHRASE.openInApp.said)}</p>`;
