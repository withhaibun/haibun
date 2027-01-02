import { describe, expect, it } from "vitest";
import { LINK_HITS, linkHitsOf, linkReads, searchedLinkTargets, type TLinkRead } from "./link-completion.js";
import { LinkRelations } from "./link-relations.js";
import { Access } from "./access-levels.js";
import { pageBound } from "../steps/domains/quad-types.js";
import type { TLinkVocabulary } from "../mdld/domains/typed-links.js";

const TYPES = ["Action", "File", "LogMessage"];
/** A vocabulary of a LogMessage, which records actuality itself, an Action, whose id field is `id`, whose name is `name` and whose `asked` is a web address that doesn't name it, and a File, which maps no name and states its address in `path`. */
const vocab: TLinkVocabulary = {
	relRange: () => undefined,
	isType: (name) => TYPES.includes(name),
	types: () => TYPES,
	typeOf: (name) =>
		name === "Action"
			? {
					levels: [],
					id: "id",
					instrumentation: false,
					fieldOf: (term) => ({ [LinkRelations.NAME.rel]: "name", [LinkRelations.URL.rel]: "asked" })[term],
					rangeOf: () => undefined,
				}
			: name === "File"
				? { levels: [], id: "path", locatedBy: "path", instrumentation: false, fieldOf: () => undefined, rangeOf: () => undefined }
				: name === "LogMessage"
					? { levels: [], id: "id", instrumentation: true, fieldOf: () => undefined, rangeOf: () => undefined }
					: undefined,
	locatedAt: () => undefined,
};

/** The level the surface of these searches reads records at. */
const LEVEL = Access.disclosed;

const draft = (words: string) => ({ from: 0, words, rel: LinkRelations.MENTIONS.rel });

describe("link completion's search", () => {
	it("gives a surface's read its query alone, since a read takes what stops it after its query", async () => {
		const given: unknown[][] = [];
		const read = (...args: unknown[]): ReturnType<TLinkRead> => {
			given.push(args);
			return Promise.resolve({ vertices: [], total: 0, saturated: false });
		};
		await searchedLinkTargets(draft("proof-1@bakery"), vocab, LEVEL, read);
		expect(given).toEqual(linkReads(draft("proof-1@bakery"), vocab, LEVEL).map((query) => [query]));
	});

	it("searches every type but instrumentation for the draft's words, at the level its surface reads records at, for a page of hits", () => {
		expect(linkReads(draft("the oven"), vocab, LEVEL)).toEqual([{ textQuery: "the oven", types: ["Action", "File"], accessLevel: LEVEL, bound: pageBound(LINK_HITS) }]);
	});

	it("searches an instrumentation type where a word of the draft names it", () => {
		expect(linkReads(draft("logmessage oven"), vocab, LEVEL)[0]?.types).toEqual(TYPES);
	});

	it("reads the records whose id starts with a draft of one word in one read across the same types, counting past the hits it offers", () => {
		const [, byId] = linkReads(draft("did:key:z6Mk"), vocab, LEVEL);
		expect(byId).toEqual({ idPrefix: "did:key:z6Mk", types: ["Action", "File"], accessLevel: LEVEL, bound: pageBound(LINK_HITS), countTo: LINK_HITS + 1 });
	});

	it("offers the records whose id the draft starts in the store's order, each marked with what was typed, then the records of its words, and states when more ids start with it", async () => {
		const ids = [
			{ "@type": "Action", id: "oven-heat" },
			{ "@type": "File", path: "oven-heat-1" },
			{ "@type": "Action", id: "oven-heat-2" },
			{ "@type": "Action", id: "oven-heated-up" },
		];
		const text = [
			{ "@type": "Action", id: "oven-heat", name: "Heat the oven" },
			{ "@type": "Action", id: "warm", name: "oven-heat warm" },
		];
		const read =
			(total: number): TLinkRead =>
			(query) =>
				Promise.resolve(query.idPrefix === undefined ? { vertices: text, total: text.length, saturated: false } : { vertices: ids, total, saturated: false });
		const offered = await searchedLinkTargets(draft("oven-heat"), vocab, LEVEL, read(ids.length));
		expect("hits" in offered && offered.hits.map(({ id, typed }) => `${id}${typed === undefined ? "" : ` [${typed}]`}`)).toEqual([
			"oven-heat [oven-heat]",
			"oven-heat-1 [oven-heat]",
			"oven-heat-2 [oven-heat]",
			"oven-heated-up [oven-heat]",
			"warm",
		]);
		expect("hits" in offered && offered.more, "the ids it reads are all it offers").toBeUndefined();
		const more = await searchedLinkTargets(draft("oven-heat"), vocab, LEVEL, read(LINK_HITS + 1));
		expect("hits" in more && more.more).toBe(true);
		const refused = await searchedLinkTargets(draft("oven"), vocab, LEVEL, async () => ({ refused: "no" }));
		expect(refused).toEqual({ unread: "the store refused link completion's search: no" });
	});

	it("offers each row of a declared type by its id field, titled by its name or else its id, with the address that names it, and no row of another type or without an id", () => {
		const rows = [
			{ "@type": "Action", id: "heat-oven", name: "Heat the oven", asked: "https://example.org/oven" },
			{ "@type": "File", path: "docs/oven.md" },
			{ "@type": "Thing", id: "x" },
			{ "@type": "Action", name: "no id" },
		];
		expect(linkHitsOf(rows, vocab)).toEqual([
			{ persistedAs: "Action", id: "heat-oven", title: "Heat the oven" },
			{ persistedAs: "File", id: "docs/oven.md", title: "docs/oven.md", url: "docs/oven.md" },
		]);
	});
});
