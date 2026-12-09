import { describe, it, expect } from "vitest";
import {
	classifyLinkText,
	completedLink,
	declarationAnchor,
	linkDraft,
	declaredRow,
	DECLARED_ROW_TERMS,
	markdownRef,
	parseRefHref,
	parseTextDirective,
	resolveLinkTarget,
	textDirectiveFor,
	splitPart,
	partDirectiveFor,
	PART_DIRECTIVE,
	typedHref,
	type TLinkVocabulary,
} from "./typed-links.js";
import { Access, LinkRelations } from "./resources.js";
import { SCHEMA_COMPLETED_ACTION_STATUS, SCHEMA_POTENTIAL_ACTION_STATUS } from "./vocabularies.js";
import { FRAGMENT_SPEC, assertFragmentReads } from "./media-fragments.js";

const TYPES = new Set(["Document", "Note", "FieldReport"]);
/** The declared ontology as a consumer's registration would supply it: core rels plus one consumer edge. */
const vocab: TLinkVocabulary = {
	relRange: (rel) => (rel === "permitHolder" ? "iri" : Object.values(LinkRelations).find((e) => e.rel === rel && !(e as { abstract?: boolean }).abstract)?.range),
	isType: (name) => TYPES.has(name),
	types: () => [...TYPES],
	typeOf: () => undefined,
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
	it("refuses a part it doesn't locate: a fragment not in its key's form, or a key a part isn't written with", () => {
		expect(() => resolveLinkTarget("#Document:docs/a.pdf:~:page=0", isType)).toThrow('"page=0" isn\'t a page fragment of a PDF');
		expect(() => resolveLinkTarget("#Document:docs/a.pdf:~:line=3", isType)).toThrow("a part is written as text=, page=, t=, xywh=");
	});
	it("doesn't read the directive of an address on the web, which may carry one of its own", () => {
		expect(resolveLinkTarget("https://example.com/page#:~:selector(type=CssSelector)", isType)).toBeNull();
	});
	it("doesn't name a target for a path, an address on the web, an in-page anchor, an unknown type, or an empty href", () => {
		expect(resolveLinkTarget("./architecture.md", isType)).toBeNull();
		expect(resolveLinkTarget("https://www.w3.org/TR/annotation-model/", isType)).toBeNull();
		expect(resolveLinkTarget("#introduction", isType)).toBeNull();
		expect(resolveLinkTarget("#Unknown:x", isType)).toBeNull();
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
		expect(() => assertFragmentReads({ conformsTo: FRAGMENT_SPEC.pdf, value: "page=2" }, "image/png")).toThrow('"page=2" is a fragment of a PDF, and the file is image/png');
	});
});

describe("writing a reference", () => {
	const [DOCUMENT, DID] = ["Document", "did:key:z6Mk(test)"];

	it("writes the href resolveLinkTarget reads back, an id with colons and parentheses whole", () => {
		expect(resolveLinkTarget(typedHref(DOCUMENT, DID), isType)).toEqual({ kind: "individual", persistedAs: DOCUMENT, id: DID });
		expect(resolveLinkTarget(typedHref(DOCUMENT), isType), "and a type's").toEqual({ kind: "type", persistedAs: DOCUMENT });
	});

	it("writes a markdown link whose text keeps its brackets and whose destination is that href", () => {
		expect(markdownRef("the [draft]", DOCUMENT, "d-1")).toBe(`[the \\[draft\\]](${typedHref(DOCUMENT, "d-1")})`);
	});
});

describe("parseRefHref", () => {
	it("shapes a type and an individual as in-app references", () => {
		expect(parseRefHref("#FieldReport", isType)).toEqual({ kind: "domain", target: { domain: "FieldReport" } });
		expect(parseRefHref("#FieldReport:r1:~:text=start", isType)).toEqual({ kind: "entity", target: { persistedAs: "FieldReport", id: "r1", selector: { exact: "start" } } });
	});
	it("is not a reference for a path or an IRI, which the SPA does not open as a column", () => {
		expect(parseRefHref("./architecture.md", isType)).toBeNull();
		expect(parseRefHref("https://example.com", isType)).toBeNull();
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
		expect(() => classifyLinkText("a task:notARel", vocab)).toThrow(/not a declared rel/);
	});
	it("rejects an abstract upper concept, which is never a written rel", () => {
		expect(() => classifyLinkText("a role:inRoleOf", vocab)).toThrow(/not a declared rel/);
	});
});

describe("declaredRow", () => {
	const FIELDS: Record<string, string> = { [DECLARED_ROW_TERMS.name]: "name", [DECLARED_ROW_TERMS.description]: "description", [DECLARED_ROW_TERMS.status]: "actionStatus" };
	const NOTE_TYPE = { levels: [Access.private], id: "id", instrumentation: false, fieldOf: (term: string) => FIELDS[term] };
	const declaring: TLinkVocabulary = { ...vocab, typeOf: (name) => (name === "Note" ? NOTE_TYPE : undefined) };
	const anchor = declarationAnchor({ persistedAs: "Note", id: "n1" });
	const partOf = { persistedAs: "Note", id: "stage" };

	it("reads a row's anchor, checkbox, bold name and the rest as its description, part of the enclosing row's record", () => {
		expect(declaredRow(`[ ] ${anchor} **Write it**: the store contract`, {}, partOf, declaring)).toEqual({
			persistedAs: "Note",
			id: "n1",
			fields: { name: "Write it", description: "the store contract", actionStatus: SCHEMA_POTENTIAL_ACTION_STATUS },
			partOf,
		});
		expect(declaredRow(`[x] ${anchor} **Write it**`, {}, undefined, declaring)?.fields).toEqual({ name: "Write it", actionStatus: SCHEMA_COMPLETED_ACTION_STATUS });
	});
	it("states the value a literal-ranged link of the row states, over the checkbox's", () => {
		expect(declaredRow(`[ ] ${anchor} **Write it**`, { [DECLARED_ROW_TERMS.status]: "ActiveActionStatus" }, undefined, declaring)?.fields).toMatchObject({
			actionStatus: "ActiveActionStatus",
		});
	});
	it("doesn't declare a record in a row without an anchor", () => {
		expect(declaredRow("[ ] **Write it**", {}, undefined, declaring)).toBeUndefined();
	});
	it("fails for an anchor of a type that isn't persisted, a row without a name, and a field the type doesn't map", () => {
		expect(() => declaredRow('<a id="Unknown:n1"></a> **Write it**', {}, undefined, declaring)).toThrow(/doesn't declare a record/);
		expect(() => declaredRow(`${anchor} the store contract`, {}, undefined, declaring)).toThrow(/doesn't name it/);
		expect(() => declaredRow(`${anchor} **Write it**`, { [LinkRelations.GENERATED_AT_TIME.rel]: "now" }, undefined, declaring)).toThrow(/doesn't declare a field/);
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
