/**
 * A walk of the addresses an instance serves, over its own HTTP, as one reader. It reads each type's class and shape, one record of each type that the reader reads, and one that replies to
 * another where its records do, in every format its response names, and each address of the instance that those responses link, once. A link that opens nothing is a finding, so a type or a format
 * added later is walked without a change to a test. It requests each record that the reader doesn't read, and each format those records are served in, and a response that isn't the one of a record the instance
 * doesn't hold is a finding. So is a response that states the mark of a level the reader doesn't read (`marksAbove`).
 */
import { Parser, type Quad } from "n3";
import * as z from "zod";
import { documentLoader, jsonld } from "../domains/jsonld-loader.js";
import { MEDIA_TYPE } from "../domains/media-types.js";
import { errorDetail } from "../domains/util.js";
import { isResourceAddress } from "../domains/web-address.js";
import { Access } from "../domains/resources.js";
import { SHAPE_SUFFIX } from "../records/derivations/shapes.js";
import { aboveReaderFinding, marksAbove, readsLevel, type TReads } from "./level-marks.js";

/** What a GET of an address returned: its status, the links its header states, and its text. */
export type TAddressResponse = { status: number; links: string | null; text: string };

/** What the walk reads through: a GET of an address in a format, and whether the instance holds what one of its addresses below its records names, or
 *  undefined where its store doesn't state that, as it doesn't of a record's file. */
export type TWalkPorts = { get: (address: string, accept: string) => Promise<TAddressResponse>; holds: (address: string) => Promise<boolean | undefined> };

/** The addresses of a type's records, of which the walk's reader reads `read` and doesn't read `unread`. */
export type TWalkedRecords = { readonly read: readonly string[]; readonly unread: readonly string[] };

/** A type a walk reads: the addresses of its records, asked at the type's turn, none where the store holds none, and whether the store drops a record of the type by itself, as its access ring does. */
export type TWalkedType = { readonly records: () => Promise<TWalkedRecords>; readonly dropped: boolean };

/** The instance a walk reads: the origin it is reached at, the namespace of its terms and of its records, the level its reader reads at, and its types by label. A path that
 *  `authorities` matches names an authority and no document. */
export type TWalked = { origin: string; terms: string; records: string; authorities: RegExp; reads: TReads; types: ReadonlyMap<string, TWalkedType> };

/** Returns the records of a type that a walk reads, of those `held`, in their order: the first that replies to another by one of the edges `replies`, as a delegation does to its parent, and the first that doesn't. */
export const walkedOf = (held: readonly Record<string, unknown>[], replies: readonly string[]): Record<string, unknown>[] => {
	const isReply = (record: Record<string, unknown>): boolean => replies.some((edge) => record[edge] !== undefined);
	return [held.find(isReply), held.find((record) => !isReply(record))].filter((record) => record !== undefined);
};

/** What a walk found: how many types it read, how many linked addresses it followed, how many of those name a record the instance doesn't hold or dropped, how many
 *  lead outside the instance or name an authority alone, how many the limit left unread, and each address that doesn't lead where it says. */
export type TWalk = { types: number; followed: number; unheld: number; outside: number; left: number; findings: string[] };

/** The finding of a type that no record of the store shows. */
export const typeWithoutRecordFinding = (label: string): string => `${label}: the store holds no record of it, so no address of one is read. Write a record of the type`;
/** The finding of an address that doesn't respond as what links it says. */
export const addressFinding = (address: string, from: string, status: number): string => `${address}, linked from ${from}, responded ${status}`;
/** The finding of a record that one of its formats doesn't name by its address. */
export const unnamedRecordFinding = (address: string, format: string): string => `${address} served as ${format} doesn't state its own address`;
/** The finding of a record that a library of a format's standard doesn't read. */
export const unreadableFinding = (address: string, format: string, reason: string): string => `${address} served as ${format} isn't read: ${reason}`;
/** The finding of a link to something other than an address a reader can open or resolve. */
export const malformedLinkFinding = (link: string, from: string): string => `${from} links ${link}, which isn't an https:, http:, did:, urn: or mailto: address`;

/** The schemes of an address outside the instance. */
const OUTSIDE_SCHEME = /^(?:https?|did|urn|mailto):/i;
/** How many addresses are read at once. */
const AT_ONCE = 8;
/** A link of a `Link` header, with its relation and its media type, where it states one. */
const LINK = /<([^>]*)>\s*;\s*rel="([^"]*)"(?:\s*;\s*type="([^"]*)")?/g;
/** A link of an HTML page. */
const HREF = /\shref="([^"]*)"/g;
const NAMED_NODE = "NamedNode";
const ANY_FORMAT = "*/*";
/** A format that no address is served in. The refusal of a request for it names the formats of the address, before the instance reads anything. */
export const UNSERVED_FORMAT = "application/x-unserved";
const FormatsSchema = z.object({ formats: z.array(z.string()) });

/** Returns `address` as a URL states it, without its fragment, so two ways to write one address are read once. */
const withoutFragment = (address: string): string => {
	const url = new URL(address);
	url.hash = "";
	return url.href;
};

/** Returns the addresses an HTML page links, each resolved against the page's own address, so an empty link is that address. */
const hrefsOf = (html: string, address: string): string[] =>
	[...html.matchAll(HREF)].map(([, href = ""]) => {
		const link = href.replaceAll("&amp;", "&");
		return URL.canParse(link, address) ? new URL(link, address).href : link;
	});

/** Reads each of `items` by `read`, `AT_ONCE` at a time. */
export async function readEach<T>(items: readonly T[], read: (item: T) => Promise<void>): Promise<void> {
	const waiting = items.values();
	await Promise.all(
		Array.from({ length: AT_ONCE }, async () => {
			for (const item of waiting) await read(item);
		}),
	);
}

/** Returns the statements of a text in an RDF format, or undefined where the format isn't one. A JSON-LD document is expanded by the context it links. */
async function statementsOf(text: string, format: string, address: string, get: TWalkPorts["get"]): Promise<Quad[] | undefined> {
	if (format === MEDIA_TYPE.turtle || format === MEDIA_TYPE.nQuads) return new Parser({ baseIRI: address, format }).parse(text);
	if (format !== MEDIA_TYPE.jsonld) return undefined;
	const origin = new URL(address).origin;
	const load = async (url: string) =>
		new URL(url).origin === origin ? { contextUrl: null, documentUrl: url, document: JSON.parse((await get(url, MEDIA_TYPE.jsonld)).text) } : await documentLoader(url);
	return new Parser({ format: MEDIA_TYPE.nQuads }).parse(await jsonld.toRDF(JSON.parse(text), { base: address, documentLoader: load, format: MEDIA_TYPE.nQuads }));
}

/** Walks the addresses of an instance, following at most `limit` of the addresses its types and records link. */
export async function walkAddresses({ get: requested, holds }: TWalkPorts, { origin, terms, records, authorities, reads, types }: TWalked, limit: number): Promise<TWalk> {
	const findings: string[] = [];
	const get: TWalkPorts["get"] = async (address, accept) => {
		const response = await requested(address, accept);
		const marks = marksAbove(`${response.links ?? ""}${response.text}`, reads);
		if (marks.length > 0) findings.push(aboveReaderFinding(`${address} as ${accept}`, reads, marks));
		return response;
	};
	/** Each address found, by what linked it first. */
	const linked = new Map<string, string>();
	const read = new Set<string>();
	const outside = new Set<string>();
	let unheld = 0;
	const found = (link: string, from: string): void => {
		if (!URL.canParse(link) || !OUTSIDE_SCHEME.test(link) || !isResourceAddress(link)) {
			findings.push(malformedLinkFinding(link, from));
			return;
		}
		const address = withoutFragment(link);
		if (new URL(link).origin !== new URL(origin).origin || authorities.test(new URL(link).pathname)) outside.add(address);
		else if (!linked.has(address)) linked.set(address, from);
	};
	const statedIn = (quads: readonly Quad[], from: string): void => {
		for (const { subject, predicate, object } of quads) for (const term of [subject, predicate, object]) if (term.termType === NAMED_NODE) found(term.value, from);
	};
	/** GETs an address that must be served, and returns its response, or undefined where it isn't. A record that isn't found is no finding where the store `dropped` it. */
	const served = async (address: string, accept: string, from: string, dropped = false): Promise<TAddressResponse | undefined> => {
		const response = await get(address, accept);
		read.add(withoutFragment(address));
		if (response.status === 200) return response;
		if (dropped && response.status === 404) unheld++;
		else findings.push(addressFinding(`${address} as ${accept}`, from, response.status));
		return undefined;
	};
	const readRecord = async (label: string, address: string, dropped: boolean): Promise<void> => {
		const first = await served(address, MEDIA_TYPE.jsonld, label, dropped);
		if (first === undefined) return;
		const links = [...(first.links ?? "").matchAll(LINK)].map(([, href = "", rel, type]) => ({ href, rel, type }));
		for (const { href } of links) found(href, address);
		const others = links.flatMap(({ rel, type }) => (rel === "alternate" && type !== undefined ? [type] : []));
		await readEach([MEDIA_TYPE.jsonld, ...others], async (format) => {
			const response = format === MEDIA_TYPE.jsonld ? first : await served(address, format, label, dropped);
			if (response === undefined) return;
			let quads: Quad[] | undefined;
			try {
				quads = await statementsOf(response.text, format, address, get);
			} catch (caught) {
				findings.push(unreadableFinding(address, format, errorDetail(caught)));
				return;
			}
			const hrefs = format === MEDIA_TYPE.html ? hrefsOf(response.text, address) : undefined;
			const naming = quads === undefined ? hrefs : quads.map(({ subject }) => subject.value);
			if (naming !== undefined && !naming.some((name) => URL.canParse(name) && new URL(name).href === new URL(address).href)) findings.push(unnamedRecordFinding(address, format));
			if (quads !== undefined) statedIn(quads, address);
			for (const href of hrefs ?? []) found(href, address);
		});
	};
	const times = new Map<string, number>();
	/** Returns those of `formats` that no record was requested in yet, or else the one that the fewest were. What a reader is served is decided before a record is stated in a format, so the records
	 *  that it isn't served show it in each format between them. */
	const unreadFormats = (formats: readonly string[]): string[] => {
		const timesOf = (format: string): number => times.get(format) ?? 0;
		const fewest = Math.min(...formats.map(timesOf));
		const chosen = formats.filter((format) => timesOf(format) === fewest).slice(0, fewest === 0 ? undefined : 1);
		for (const format of chosen) times.set(format, timesOf(format) + 1);
		return chosen;
	};
	await readEach([...types], async ([label, { records: recordsNow, dropped }]) => {
		for (const term of [`${terms}${label}`, `${terms}${label}${SHAPE_SUFFIX}`]) {
			const document = await served(term, MEDIA_TYPE.turtle, label);
			if (document !== undefined) statedIn(new Parser({ baseIRI: term }).parse(document.text), term);
		}
		const { read: readable, unread: unreadable } = await recordsNow();
		if (readable.length + unreadable.length === 0) findings.push(typeWithoutRecordFinding(label));
		for (const address of readable) await readRecord(label, address, dropped);
		for (const address of unreadable) {
			const unserved = await get(address, UNSERVED_FORMAT);
			read.add(withoutFragment(address));
			// An address that has one form, such as that of a record's file, responds as that form whatever a request accepts.
			if (unserved.status !== 406) {
				if (unserved.status !== 404) findings.push(addressFinding(address, label, unserved.status));
				continue;
			}
			for (const format of unreadFormats(FormatsSchema.parse(JSON.parse(unserved.text)).formats)) {
				const { status } = await get(address, format);
				if (status !== 404) findings.push(addressFinding(`${address} as ${format}`, label, status));
			}
		}
	});
	// A reader of every level is served each address outside the records, and a reader that may not read confidential records may be refused one, as it is a source file, which then responds as a record that isn't held does.
	const servedAll = readsLevel(reads, Access.confidential);
	const unread = [...linked].filter(([address]) => !read.has(address));
	await readEach(unread.slice(0, limit), async ([address, from]) => {
		const { status } = await get(address, ANY_FORMAT);
		const held = address.startsWith(records) ? await holds(address) : servedAll ? true : undefined;
		if (held === undefined ? status === 404 : !held) unheld++;
		const expected = held === undefined ? [200, 404] : [held ? 200 : 404];
		if (!expected.includes(status)) findings.push(addressFinding(address, from, status));
	});
	return { types: types.size, followed: Math.min(unread.length, limit), unheld, outside: outside.size, left: Math.max(0, unread.length - limit), findings: findings.sort() };
}
