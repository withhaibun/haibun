import { describe, it, expect } from "vitest";
import {
	classifyLinkText,
	completedLink,
	linkDraft,
	markdownRef,
	markdownText,
	parseTextDirective,
	malformedHrefRefusal,
	resolveLinkTarget,
	textDirectiveFor,
	splitPart,
	partDirectiveFor,
	PART_DIRECTIVE,
	typedHref,
	type TLinkVocabulary,
	fragmentNotOfKindRefusal,
	partNotValidRefusal,
	undeclaredRelRefusal,
} from "./typed-links.js";
import { LinkRelations } from "../../domains/resources.js";
import { FRAGMENT_SPEC, assertFragmentReads, elementFragment, fragmentOfOtherMediaRefusal } from "../../domains/media-fragments.js";

const TYPES = new Set(["Document", "Note", "FieldReport"]);
/** The declared ontology as a consumer's registration would supply it: core rels plus one consumer edge. */
const vocab: TLinkVocabulary = {
	relRange: (rel) => (rel === "permitHolder" ? "iri" : Object.values(LinkRelations).find((e) => e.rel === rel && !(e as { abstract?: boolean }).abstract)?.range),
	isType: (name) => TYPES.has(name),
	types: () => [...TYPES],
	typeOf: () => undefined,
	locatedAt: () => undefined,
};
const isType = vocab.isType;

describe("parseTextDirective", () => {
	it("reads a bare quote", () => {
		expect(parseTextDirective("holder%20binding")).toEqual({ exact: "holder binding" });
	});
	it("reads prefix and suffix markers", () => {
		expect(parseTextDirective("before-,exact%2C%20quote,-after")).toEqual({ exact: "exact, quote", prefix: "before", suffix: "after" });
	});
	it("yields undefined for a range form, which doesn't quote a single passage", () => {
		expect(parseTextDirective("start,end")).toBeUndefined();
	});
	it("reads back the directive written for a quote, whose dashes and commas are text, not markers", () => {
		const anchor = { exact: "a well-formed, signed claim", prefix: "holds-", suffix: "-, then" };
		expect(parseTextDirective(textDirectiveFor(anchor))).toEqual(anchor);
		expect(parseTextDirective(textDirectiveFor({ exact: "-" }))).toEqual({ exact: "-" });
	});
});

describe("resolveLinkTarget", () => {
	it("resolves a type", () => {
		expect(resolveLinkTarget("#Document", isType)).toEqual({ kind: "type", persistedAs: "Document" });
	});
	it("resolves an individual, splitting on the first colon so a DID id survives", () => {
		expect(resolveLinkTarget("#FieldReport:did:example:r1", isType)).toEqual({ kind: "individual", persistedAs: "FieldReport", id: "did:example:r1" });
	});
	it("resolves a passage inside an individual", () => {
		expect(resolveLinkTarget("#Document:docs/a.md:~:text=holder%20binding", isType)).toEqual({
			kind: "individual",
			persistedAs: "Document",
			id: "docs/a.md",
			anchor: { exact: "holder binding" },
		});
	});
	it("resolves a record whose id holds colons where its directive quotes a range, without a part", () => {
		expect(resolveLinkTarget("#Document:did:example:r1:~:text=start,end", isType)).toEqual({ kind: "individual", persistedAs: "Document", id: "did:example:r1" });
	});
	it("resolves a fragment of an individual's media: a PDF's page, a span of audio or video, a region of an image", () => {
		for (const [value, conformsTo] of [
			["page=2", FRAGMENT_SPEC.pdf],
			["t=30,60", FRAGMENT_SPEC.media],
			["t=,60", FRAGMENT_SPEC.media],
			["xywh=percent:0,0,50,50", FRAGMENT_SPEC.media],
		] as const)
			expect(resolveLinkTarget(`#Document:docs/a.pdf:~:${value}`, isType), value).toEqual({
				kind: "individual",
				persistedAs: "Document",
				id: "docs/a.pdf",
				anchor: { conformsTo, value },
			});
	});
	it("resolves an element of a document by its id, as a heading's anchor", () => {
		expect(resolveLinkTarget("#Document:d:~:id=stage-5", isType)).toEqual({ kind: "individual", persistedAs: "Document", id: "d", anchor: elementFragment("stage-5") });
	});
	it("refuses a part it doesn't locate: a fragment not in its key's form, or a key a part isn't written with", () => {
		expect(() => resolveLinkTarget("#Document:docs/a.pdf:~:page=0", isType)).toThrow(fragmentNotOfKindRefusal("page=0", "page", "a PDF"));
		expect(() => resolveLinkTarget("#Document:docs/a.pdf:~:line=3", isType)).toThrow(partNotValidRefusal("line=3"));
	});
	it("doesn't read the directive of an address on the web, which may carry one of its own", () => {
		expect(resolveLinkTarget("https://example.com/page#:~:selector(type=CssSelector)", isType)).toBeNull();
	});
	it("doesn't name a target for a path, an address on the web, an in-page anchor, an unknown type, or an empty href", () => {
		expect(resolveLinkTarget("./architecture.md", isType)).toBeNull();
		expect(resolveLinkTarget("https://www.w3.org/TR/annotation-model/", isType)).toBeNull();
		expect(resolveLinkTarget("#introduction", isType)).toBeNull();
		expect(resolveLinkTarget("#Unknown:x", isType)).toBeNull();
		expect(resolveLinkTarget("#\\w.%:-", isType), "such as part of a pattern that a model's reply states").toBeNull();
		expect(resolveLinkTarget("", isType)).toBeNull();
	});
});

describe("a part of a record", () => {
	it("is written as the directive it is read from", () => {
		for (const part of [
			{ exact: "holder binding", prefix: "the" },
			{ conformsTo: FRAGMENT_SPEC.pdf, value: "page=12" },
		])
			expect(splitPart(`#Document:a${PART_DIRECTIVE}${partDirectiveFor(part)}`).anchor).toEqual(part);
	});
	it("is a fragment read only for its kind of media, so a reader isn't shown the whole file as the part", () => {
		expect(() => assertFragmentReads({ conformsTo: FRAGMENT_SPEC.pdf, value: "page=2" }, "application/pdf")).not.toThrow();
		expect(() => assertFragmentReads({ conformsTo: FRAGMENT_SPEC.media, value: "xywh=0,0,1,1" }, "image/png")).not.toThrow();
		expect(() => assertFragmentReads({ conformsTo: FRAGMENT_SPEC.pdf, value: "page=2" }, "image/png")).toThrow(fragmentOfOtherMediaRefusal("page=2", "a PDF", "image/png"));
	});
});

describe("writing a reference", () => {
	const [DOCUMENT, DID] = ["Document", "did:key:z6Mk(test)"];

	it("refuses a record's id whose percent-encoding is malformed", () => {
		expect(() => resolveLinkTarget("#Document:50%", isType)).toThrow(malformedHrefRefusal("50%"));
	});

	it("writes the href resolveLinkTarget reads back, an id with colons and parentheses whole", () => {
		expect(resolveLinkTarget(typedHref(DOCUMENT, DID), isType)).toEqual({ kind: "individual", persistedAs: DOCUMENT, id: DID });
		expect(resolveLinkTarget(typedHref(DOCUMENT), isType), "and a type's").toEqual({ kind: "type", persistedAs: DOCUMENT });
	});

	it("writes a markdown link whose text keeps its brackets and whose destination is that href", () => {
		expect(markdownRef("the [draft]", DOCUMENT, "d-1")).toBe(`[the \\[draft\\]](${typedHref(DOCUMENT, "d-1")})`);
	});
});

describe("writing a text as markdown", () => {
	it.each([
		["two\nlines", "two lines"],
		["![image](https://elsewhere.example/x.png)", "\\!\\[image\\](https://elsewhere.example/x.png)"],
		["# a heading", "\\# a heading"],
		["- an item", "\\- an item"],
		["1. an item", "1\\. an item"],
		["<b>*bold* `code` a_b</b>", "\\<b\\>\\*bold\\* \\`code\\` a\\_b\\</b\\>"],
		["The room is held for 2.5 nights - so far.", "The room is held for 2.5 nights - so far."],
	])("writes %j as the words it holds", (text, written) => {
		expect(markdownText(text)).toBe(written);
	});
});

describe("classifyLinkText", () => {
	it("reads the link text and the rel after it", () => {
		expect(classifyLinkText("the design it exercises:cites", vocab)).toEqual({ rel: "cites", linkText: "the design it exercises" });
	});
	it("states a consumer's own property type, so a consumer vocabulary is writable in prose", () => {
		expect(classifyLinkText("the person it is about:permitHolder", vocab)).toEqual({ rel: "permitHolder", linkText: "the person it is about" });
	});
	it("reads a leading colon as a property type without words of its own", () => {
		expect(classifyLinkText(":cites", vocab)).toEqual({ rel: "cites" });
	});
	it("doesn't state a rel for ordinary prose, including a word that happens to be a term", () => {
		expect(classifyLinkText("the design document", vocab)).toBeNull();
		expect(classifyLinkText("Section 3: Overview", vocab)).toBeNull();
		expect(classifyLinkText("cites", vocab)).toBeNull();
		expect(classifyLinkText("permitHolder", vocab)).toBeNull();
	});
	it("fails on a rel the ontology does not declare", () => {
		expect(() => classifyLinkText("a task:notARel", vocab)).toThrow(undeclaredRelRefusal("a task:notARel", "notARel"));
	});
	it("rejects an abstract upper concept, which is never a written rel", () => {
		expect(() => classifyLinkText("a role:inRoleOf", vocab)).toThrow(undeclaredRelRefusal("a role:inRoleOf", "inRoleOf"));
	});
});

describe("linkDraft and completedLink (a typed link a writer types, completed to a record)", () => {
	const OVEN = { persistedAs: "Note", id: "heat (oven)", title: "Heat the [oven]" };

	it("reads the words after a line's last open bracket, and the rel a typed text states, else mentions", () => {
		expect(linkDraft("Bake once [the oven", vocab)).toEqual({ from: 10, words: "the oven", rel: LinkRelations.MENTIONS.rel });
		expect(linkDraft("Bake once [the oven:requires", vocab)).toEqual({ from: 10, words: "the oven", rel: LinkRelations.REQUIRES.rel });
		expect(linkDraft("Bake once [the oven:requi", vocab), "a rel not yet declared").toEqual({ from: 10, words: "the oven", rel: LinkRelations.MENTIONS.rel });
	});

	it("reads no draft outside a link's text, or where its text holds no word", () => {
		expect(linkDraft("Bake once", vocab)).toBeUndefined();
		expect(linkDraft("[the oven](#Note:oven) and", vocab)).toBeUndefined();
		expect(linkDraft("Bake once [ ", vocab)).toBeUndefined();
		expect(linkDraft("Bake once [:requires", vocab)).toBeUndefined();
	});

	it("completes a link to the record by its title, untyped for mentions and typed for any other rel, as the grammar reads it back", () => {
		const mentions = completedLink({ from: 0, words: "oven", rel: LinkRelations.MENTIONS.rel }, OVEN);
		expect(mentions).toBe("[Heat the \\[oven\\]](#Note:heat%20%28oven%29)");
		const requires = completedLink({ from: 0, words: "oven", rel: LinkRelations.REQUIRES.rel }, OVEN);
		expect(classifyLinkText("Heat the oven:requires", vocab)).toEqual({ rel: LinkRelations.REQUIRES.rel, linkText: "Heat the oven" });
		expect(requires.endsWith(":requires](#Note:heat%20%28oven%29)")).toBe(true);
		expect(resolveLinkTarget("#Note:heat%20%28oven%29", isType)).toMatchObject({ persistedAs: "Note", id: "heat (oven)" });
	});
});
