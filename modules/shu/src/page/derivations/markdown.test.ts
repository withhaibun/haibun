// @vitest-environment jsdom
// jsdom: the renderers write the markup of shu-ref, which defines a custom element (extends HTMLElement).
import { describe, expect, it } from "vitest";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { parseRefHref } from "@haibun/core/lib/mdld/domains/typed-links.js";
import type { TRefContext } from "./markdown.js";
import { recordCopied, renderRefAnswer, renderRefBody, renderRefProse } from "./markdown-render.js";

/** A reference context over the types `isType` names, which doesn't declare a relation. */
const refsOf = (isType: (name: string) => boolean): TRefContext => ({ isType, propertyDefinition: () => undefined, locatedAt: () => undefined });

const isType = (name: string) => name === "FieldReport" || name === "SiteSurvey";
const refs = refsOf(isType);

describe("parseRefHref", () => {
	it("reads #Type as a domain reference where the catalog declares Type", () => {
		expect(parseRefHref("#FieldReport", isType)).toEqual({ kind: "domain", target: { domain: "FieldReport" } });
	});

	it("reads #Type:id as an individual, splitting on the FIRST colon so a DID id survives", () => {
		expect(parseRefHref("#FieldReport:did:example:report-1", isType)).toEqual({ kind: "entity", target: { persistedAs: "FieldReport", id: "did:example:report-1" } });
	});

	it("leaves an ordinary in-page anchor alone (unknown type) and ignores non-# hrefs", () => {
		expect(parseRefHref("#introduction", isType)).toBeNull();
		expect(parseRefHref("#Unknown:x", isType)).toBeNull();
		expect(parseRefHref("https://example.com", isType)).toBeNull();
		expect(parseRefHref("#", isType)).toBeNull();
	});

	it("reads a Text Fragment directive on an individual ref as a quote selector", () => {
		expect(parseRefHref("#FieldReport:r1:~:text=11.1.29%20The%20Verifier", isType)).toEqual({
			kind: "entity",
			target: { persistedAs: "FieldReport", id: "r1", selector: { exact: "11.1.29 The Verifier" } },
		});
	});

	it("reads prefix- and -suffix parts, classifying marker dashes before percent-decoding", () => {
		expect(parseRefHref("#FieldReport:r1:~:text=before-,exact%2C%20quote,-after", isType)).toEqual({
			kind: "entity",
			target: { persistedAs: "FieldReport", id: "r1", selector: { exact: "exact, quote", prefix: "before", suffix: "after" } },
		});
	});

	it("keeps the individual ref but drops the selector for a range directive (it doesn't have a TextQuoteSelector form)", () => {
		expect(parseRefHref("#FieldReport:r1:~:text=start,end", isType)).toEqual({ kind: "entity", target: { persistedAs: "FieldReport", id: "r1" } });
	});

	it("splits the id before the directive so a DID id with a selector survives", () => {
		expect(parseRefHref("#FieldReport:did:example:r1:~:text=quoted", isType)).toEqual({
			kind: "entity",
			target: { persistedAs: "FieldReport", id: "did:example:r1", selector: { exact: "quoted" } },
		});
	});
});

describe("each link of a rendered text", () => {
	it("is a shu-ref carrying the link text: a type, an element of the text, and an address outside the store", () => {
		const html = renderRefBody("A [Field Report](#FieldReport) and [an anchor](#intro) and [ext](https://x.test).", refs);
		expect(html).toContain('<shu-ref kind="domain"');
		expect(html).toContain('text="Field Report"');
		expect(html).toContain("&quot;domain&quot;:&quot;FieldReport&quot;"); // the linkTarget JSON, attribute-escaped
		expect(html).toContain('<shu-ref kind="element"');
		expect(html).toContain('<shu-ref kind="external" linktarget="{&quot;href&quot;:&quot;https://x.test&quot;}"');
		expect(html).not.toContain("<a ");
	});

	it("is an entity shu-ref for an individual reference", () => {
		const html = renderRefBody("[this report](#FieldReport:did:example:report-1)", refs);
		expect(html).toContain('<shu-ref kind="entity"');
		expect(html).toContain("&quot;persistedAs&quot;:&quot;FieldReport&quot;");
		expect(html).toContain("&quot;id&quot;:&quot;did:example:report-1&quot;");
	});
});

describe("renderRefProse", () => {
	const refs = refsOf((name: string) => name === "Principal");

	it("turns a type link in a description into a live reference, so a description names a type rather than re-explaining it", () => {
		const html = renderRefProse("The document a [party](#Principal)’s DID resolves to.", refs);
		expect(html).toContain("<shu-ref");
		expect(html).toContain("Principal");
		expect(html).toContain("party"); // the author's words, not the type name, are what the reader reads
	});

	it("renders an in-page anchor as a link to the element of the text it names, and a path without its document as a link that opens nothing", () => {
		expect(renderRefProse("see [below](#notes)", refs)).toContain('kind="element"');
		expect(renderRefProse("see [that](../notes.md)", refs)).toContain('kind="unresolved"');
	});

	it("renders a description as one sentence, without a paragraph wrapper that breaks its line", () => {
		expect(renderRefProse("A plain description.", refs)).toBe("A plain description.");
	});

	it("renders markup a description carries as text: a description is prose, not a document body", () => {
		const html = renderRefProse('<img src=x onerror="alert(1)"> plain', refs);
		expect(html).not.toContain("<img"); // escaped, so the tag isn't live
		expect(html).toContain("&lt;img");
	});
});

describe("renderRefBody", () => {
	it("anchors each heading of a record body by its name, so a link reaches it, and keeps its references live", () => {
		const html = renderRefBody("## Site notes\n\nSee the [survey](#SiteSurvey:survey-1).", refs);
		expect(html).toContain('<h2 data-heading="site-notes">Site notes</h2>');
		expect(html).toContain('<shu-ref kind="entity"');
	});
});

describe("renderRefAnswer", () => {
	it("renders a model's link to a record as a live reference, and the markup the model wrote as text", () => {
		const html = renderRefAnswer('The [site survey](#SiteSurvey:survey-1) holds it.\n\n<img src=x onerror="alert(1)">', refs);
		expect(html).toContain('<shu-ref kind="entity"');
		expect(html).toContain("survey-1");
		expect(html).not.toContain("<img");
		expect(html).toContain("&lt;img");
	});

	it("renders an image link to a record as an inline-image shu-ref", () => {
		const html = renderRefAnswer("![Survey preview](#SiteSurvey:survey-1)", refs);
		expect(html).toContain('<shu-ref kind="entity"');
		expect(html).toContain('text="Survey preview"');
		expect(html).toContain('inline-image="true"');
	});

	it("renders an image of the web a model names as a link, so an answer sends its reader's browser nowhere until they open it", () => {
		const html = renderRefAnswer("![the plan](https://elsewhere.example/a.png?read=private)", refs);
		expect(html).not.toContain("<img");
		expect(html).not.toContain("inline-image");
		expect(html).toContain('<shu-ref kind="external" linktarget="{&quot;href&quot;:&quot;https://elsewhere.example/a.png?read=private&quot;}" text="the plan">');
	});

	it("renders a record the model names in brackets as a live reference, and leaves other bracketed words as text", () => {
		const html = renderRefAnswer("The last blip is on [SiteSurvey:ni:///sha-256;ZKA6g5S6i_87X1mbl]'s watch, [as noted], and [Unknown:x] stays.", refs);
		expect(html).toContain('<shu-ref kind="entity"');
		expect(html).toContain("ni:///sha-256;ZKA6g5S6i_87X1mbl");
		expect(html).not.toContain("[SiteSurvey:");
		expect(html).toContain("[as noted]");
		expect(html).toContain("[Unknown:x]");
	});

	it("leaves a record named in brackets within an external link as its text, so the link doesn't show a record's reference", () => {
		const html = renderRefAnswer("See [[SiteSurvey:survey-1]](https://example.com/elsewhere), then [SiteSurvey:survey-2].", refs);
		expect(html).toContain('kind="external" linktarget="{&quot;href&quot;:&quot;https://example.com/elsewhere&quot;}" text="[SiteSurvey:survey-1]"');
		expect(html.match(/<shu-ref kind="entity"/g), "the reference after the link").toHaveLength(1);
	});
});

describe("a renderer for each reference context", () => {
	it("renders a reference by the context it is given, and not by the context of an earlier render", () => {
		const knowsPrincipal = refsOf((name) => name === "Principal");
		const knowsNothing = refsOf(() => false);
		expect(renderRefProse("a [party](#Principal)", knowsPrincipal)).toContain('kind="domain"');
		expect(renderRefProse("a [party](#Principal)", knowsNothing)).toContain('kind="element"');
	});
});

describe("the copy of a record", () => {
	it("holds the record's text in the format its alternate link reads, under a fence no run of backticks in the text closes", () => {
		const alternate = { mediaType: MEDIA_TYPE.n3, text: '<#s> rdfs:label "a ```` line" .\n' };
		const { text } = recordCopied(
			{ name: "a step", address: "https://a.example/#s", fields: [], alternate },
			refs,
			() => undefined,
			(_href, words) => words,
		);
		expect(text).toBe(`# [a step](https://a.example/#s)\n\n## ${MEDIA_TYPE.n3}\n\n\`\`\`\`\`\n${alternate.text}\`\`\`\`\`\n`);
	});
});
