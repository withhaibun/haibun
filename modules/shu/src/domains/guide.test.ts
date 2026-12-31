/** The guide explains every phrase and term the page shows, links each to what it names, and names a standard term by an IRI that resolves. */
import { describe, expect, it } from "vitest";
import { TERM } from "@haibun/core/lib/domains/glossary.js";
import { NAMESPACE, termPage } from "@haibun/core/lib/domains/vocabularies.js";
import { guideHtml } from "../derivations/guide-html.js";
import { DEED, GUIDE, guideAnchor, PHRASE, type TPhrase, type TPhraseKey } from "./guide.js";

const DEEDS = { signIn: "./enter", askForAccess: "./app" };
const page = guideHtml(DEEDS);
const linksOf = (shown: string): string[] => [...shown.matchAll(/href="([^"]*)"/g)].map(([, address]) => address ?? "");

describe("the guide", () => {
	it("explains each phrase and each term once, at the address its links name, by one name", () => {
		const keys = Object.keys(PHRASE) as TPhraseKey[];
		expect(GUIDE.flatMap(({ phrases }) => phrases.map(({ key }) => key)).sort()).toEqual([...keys].sort());
		for (const key of keys) expect(page.split(`id="${guideAnchor(key)}"`), key).toHaveLength(2);
	});

	it("links each term it uses to its paragraph, and each standard term by an absolute address", () => {
		const links = linksOf(page);
		const within = links.filter((address) => address.startsWith("#"));
		expect(within.length).toBeGreaterThan(Object.keys(TERM).length);
		expect(within.filter((address) => !page.includes(`id="${address.slice(1)}"`))).toEqual([]);
		const standard = Object.values<TPhrase>(PHRASE).filter(({ term }) => term !== undefined);
		const pages = links.filter((address) => URL.canParse(address));
		expect(pages).toHaveLength(standard.length);
		const data = Object.values(NAMESPACE).filter((namespace) => termPage(`${namespace}Term`) !== `${namespace}Term`);
		expect(
			pages.filter((address) => data.some((namespace) => address.startsWith(namespace) && address !== termPage(address))),
			"a namespace that serves data is no page to read",
		).toEqual([]);
	});

	it("names a deed only with the link that does it", () => {
		for (const address of Object.values(DEEDS)) expect(linksOf(page)).toContain(address);
		const without = guideHtml({ askForAccess: DEEDS.askForAccess });
		expect(without).not.toContain(DEED.signIn);
		expect(without).not.toContain(PHRASE.signIn.means);
	});
});
