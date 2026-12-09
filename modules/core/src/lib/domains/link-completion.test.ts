import { describe, expect, it } from "vitest";
import { linkHitsOf, linkSearch, LINK_HITS } from "./link-completion.js";
import { LinkRelations } from "./link-relations.js";
import { AccessQuery } from "./access-levels.js";
import { pageBound } from "../steps/domains/quad-types.js";
import type { TLinkVocabulary } from "./typed-links.js";

/** A vocabulary of an Action, whose id field is `id` and whose name is `name`, and a File, which maps no name and states its address in `path`. */
const vocab: TLinkVocabulary = {
	relRange: () => undefined,
	isType: (name) => name === "Action" || name === "File",
	typeOf: (name) =>
		name === "Action"
			? { levels: [], id: "id", fieldOf: (term) => (term === LinkRelations.NAME.rel ? "name" : undefined) }
			: name === "File"
				? { levels: [], id: "path", fieldOf: (term) => (term === LinkRelations.URL.rel ? "path" : undefined) }
				: undefined,
};

describe("link completion's search", () => {
	it("searches every type for the draft's words, at every level its reader holds, for a page of hits", () => {
		expect(linkSearch({ from: 0, words: "the oven", rel: LinkRelations.MENTIONS.rel })).toEqual({
			textQuery: "the oven",
			accessLevel: AccessQuery.all,
			bound: pageBound(LINK_HITS),
		});
	});

	it("offers each row of a declared type by its id field, titled by its name or else its id, with its address, and no row of another type or without an id", () => {
		const rows = [
			{ "@type": "Action", id: "heat-oven", name: "Heat the oven" },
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
