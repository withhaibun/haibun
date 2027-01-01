// @vitest-environment jsdom
// jsdom: the renderers write the markup of shu-ref, which defines a custom element (extends HTMLElement).
import { describe, expect, it } from "vitest";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { OWL, termPage } from "@haibun/core/lib/domains/vocabularies.js";
import type { TRefContext } from "./markdown.js";
import { recordCopied, renderRefAnswer, renderRefBody, renderRefProse } from "./markdown-render.js";

/** A reference context over the types `isType` names, which doesn't declare a relation. */
const refsOf = (isType: (name: string) => boolean): TRefContext => ({ isType, propertyDefinition: () => undefined, locatedAt: () => undefined });

const isType = (name: string) => name === "FieldReport" || name === "SiteSurvey";
const refs = refsOf(isType);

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
		expect(html).toContain('inline-file="true"');
	});

	it("renders an image of the web a model names as a link, so an answer sends its reader's browser nowhere until they open it", () => {
		const html = renderRefAnswer("![the plan](https://elsewhere.example/a.png?read=confidential)", refs);
		expect(html).not.toContain("<img");
		expect(html).not.toContain("inline-file");
		expect(html).toContain('<shu-ref kind="external" linktarget="{&quot;href&quot;:&quot;https://elsewhere.example/a.png?read=confidential&quot;}" text="the plan">');
	});

	it("renders a record the model names in brackets as a live reference, and leaves other bracketed words as text", () => {
		const html = renderRefAnswer("The last blip is on [SiteSurvey:ni:///sha-256;ZKA6g5S6i_87X1mbl]'s watch, [as noted], and [Unknown:x] stays.", refs);
		expect(html).toContain('<shu-ref kind="entity"');
		expect(html).toContain("ni:///sha-256;ZKA6g5S6i_87X1mbl");
		expect(html).not.toContain("[SiteSurvey:");
		expect(html).toContain("[as noted]");
		expect(html).toContain("[Unknown:x]");
	});

	it("reads a lone % in a record's id as the reply writes it, in a link and in brackets", () => {
		const html = renderRefAnswer("See [half](#SiteSurvey:50%) and [SiteSurvey:50%].", refs);
		expect(html.match(/<shu-ref kind="entity" linktarget="[^"]*&quot;id&quot;:&quot;50%&quot;/g)).toHaveLength(2);
	});

	it("renders the rest of a reply whose links can't be read, each such link as one that opens nothing and states why", () => {
		const html = renderRefAnswer("Read [one](#SiteSurvey:%E0), [SiteSurvey:%E0] and [part](#SiteSurvey:s1:~:shelf=2), then [another](#SiteSurvey:s2).", refs);
		expect(html.match(/<shu-ref kind="unresolved"/g)).toHaveLength(3);
		expect(html).toContain("percent-encoding is malformed");
		expect(html).toContain('<shu-ref kind="entity"');
	});

	it("shows a link's words where they start as an address does, and a record named in brackets by the name as written", () => {
		const html = renderRefAnswer("[Re: the roof](#SiteSurvey:s1), [SiteSurvey:survey-1] and [SiteSurvey:roof].", refs);
		for (const words of ["Re: the roof", "SiteSurvey:survey-1", "SiteSurvey:roof"]) expect(html).toContain(` text="${words}"`);
	});

	it("links a term, by its compact IRI or its whole one, to the page that explains it, since a vocabulary's own address can serve data", () => {
		const page = termPage(OWL.Class);
		expect(page).not.toBe(OWL.Class);
		for (const term of ["owl:Class", OWL.Class]) expect(renderRefAnswer(`[a class](${term})`, refs)).toContain(`&quot;href&quot;:&quot;${page}&quot;`);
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
