/** The guide explains every phrase the page shows, and names a standard term by an IRI that resolves. */
import { describe, expect, it } from "vitest";
import { GUIDE, PHRASE, type TPhrase, type TPhraseKey } from "./guide.js";
import { guideHtml } from "../derivations/guide-html.js";

const explained = GUIDE.flatMap(({ phrases }) => phrases.map(({ key }) => key));

describe("the guide", () => {
	it("explains each phrase once, at the address its links name", () => {
		const keys = Object.keys(PHRASE) as TPhraseKey[];
		expect([...explained].sort()).toEqual([...keys].sort());
		for (const key of keys) expect(guideHtml().split(`id="${key}"`), key).toHaveLength(2);
	});

	it("links every standard term by an absolute address", () => {
		const terms = Object.values<TPhrase>(PHRASE).flatMap(({ term }) => (term === undefined ? [] : [term]));
		const links = [...guideHtml().matchAll(/href="([^"]*)"/g)].map(([, address]) => address ?? "");
		expect(links).toHaveLength(terms.length);
		expect(links.filter((address) => !URL.canParse(address))).toEqual([]);
	});

	it("says one thing by one phrase", () => {
		const said = Object.values(PHRASE).map((phrase) => phrase.said);
		expect(new Set(said).size).toBe(said.length);
	});
});
