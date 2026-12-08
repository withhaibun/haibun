import { describe, it, expect } from "vitest";
import { linkMentions, textStatements } from "./typed-link-facts.js";
import { DECLARED_ROW_TERMS, type TLinkVocabulary } from "../../domains/typed-links.js";
import { Access, LinkRelations } from "../../domains/resources.js";
import { SCHEMA_POTENTIAL_ACTION_STATUS } from "../../domains/vocabularies.js";

const TYPES = new Set(["Document", "Note", "FieldReport"]);
/** The declared ontology as a consumer's registration would supply it: core rels plus one consumer edge. */
const vocab: TLinkVocabulary = {
	relRange: (rel) => (rel === "permitHolder" ? "iri" : Object.values(LinkRelations).find((e) => e.rel === rel && !(e as { abstract?: boolean }).abstract)?.range),
	isType: (name) => TYPES.has(name),
	typeOf: () => undefined,
};

describe("linkMentions", () => {
	it("reads each link as a mention and its text as text, a colon in it included", () => {
		expect(linkMentions("[LlmProvider:openai](#Document:a) and [a note](https://example.com/n) and [the type](#Document)", vocab)).toEqual([
			{ rel: LinkRelations.MENTIONS.rel, target: { kind: "individual", persistedAs: "Document", id: "a" } },
		]);
	});
});

describe("textStatements", () => {
	it("states an untyped link to a record as a mentions edge", () => {
		expect(textStatements("See [the design](#Document:docs/a.md).", vocab).facts).toEqual([
			{ rel: LinkRelations.MENTIONS.rel, target: { kind: "individual", persistedAs: "Document", id: "docs/a.md" } },
		]);
	});
	it("keeps a typed link's rel and link text; the link text is what the passage was cited for", () => {
		expect(textStatements("This scenario [the clause it exercises:citesAsEvidence](#Document:docs/a.md:~:text=a%20clause).", vocab).facts).toEqual([
			{
				rel: "citesAsEvidence",
				typed: true,
				linkText: "the clause it exercises",
				target: { kind: "individual", persistedAs: "Document", id: "docs/a.md", anchor: { exact: "a clause" } },
			},
		]);
	});
	it("doesn't state a fact for a link inside a code fence or inline code", () => {
		expect(textStatements("```\n[cites](./a.md)\n```\n\n`[cites](./b.md)`\n", vocab).facts).toEqual([]);
	});
	it("doesn't state a fact for an untyped link that doesn't name an addressable target", () => {
		expect(textStatements("See [the introduction](#introduction).", vocab).facts).toEqual([]);
	});
	it("fails when a typed link doesn't name a record here", () => {
		expect(() => textStatements("[that section:cites](#introduction)", vocab).facts).toThrow(/a fact's target is a record\. Write the href as #Type:id/);
	});
	it("doesn't state a fact when a word that happens to be a term points at a page anchor", () => {
		expect(textStatements("as [verified](#dfn-verify) defines it", vocab).facts).toEqual([]);
	});
	it("fails when a link's rel holds a container", () => {
		expect(() => textStatements("[the set it is in:groupedAs](./a.md)", vocab).facts).toThrow(/cannot be a link's rel/);
	});
	it("reads several links in one text, in document order", () => {
		const facts = textStatements("[the design:cites](#Document:docs/a.md) then [the plan:mentions](#Document:docs/b.md)", vocab).facts;
		expect(facts.map((f) => f.rel)).toEqual(["cites", "mentions"]);
		expect(facts[0]).toMatchObject({ linkText: "the design" });
		expect(facts[1]).toEqual({ rel: "mentions", typed: true, linkText: "the plan", target: { kind: "individual", persistedAs: "Document", id: "docs/b.md" } });
	});

	it("doesn't state a fact for a path or a web address; a typed link to one fails", () => {
		expect(textStatements("as [the W3C model](https://www.w3.org/TR/annotation-model/) puts it", vocab).facts).toEqual([]);
		expect(textStatements("see [the design](./architecture.md) beside it", vocab).facts).toEqual([]);
		expect(() => textStatements("[the W3C model:cites](https://www.w3.org/TR/annotation-model/)", vocab).facts).toThrow(/a fact's target is a record\. Write the href as #Type:id/);
	});
});

describe("the rows a text declares", () => {
	const FIELDS: Record<string, string> = { [DECLARED_ROW_TERMS.name]: "name", [DECLARED_ROW_TERMS.description]: "description", [DECLARED_ROW_TERMS.status]: "actionStatus" };
	const declaring: TLinkVocabulary = { ...vocab, typeOf: (name) => (name === "Note" ? { levels: [Access.private], id: "id", fieldOf: (term) => FIELDS[term] } : undefined) };
	const note = (id: string) => ({ persistedAs: "Note", id });
	const PLAN = [
		'## <a id="Note:stage"></a> **The stage**',
		"",
		'- [ ] <a id="Note:outer"></a> **Outer** [the design:cites](#Document:a)',
		'  - [ ] <a id="Note:inner"></a> **Inner**',
		"- an undeclared item [the plan:cites](#Document:b)",
		"",
		"### A subheading",
		"",
		'- <a id="Note:under"></a> **Under the subheading**',
	].join("\n");

	it("declares a record for each anchored row, part of the nearest enclosing declared row: a list item, else a heading", () => {
		const { declared } = textStatements(PLAN, declaring);
		expect(declared.map(({ id, partOf }) => [id, partOf?.id])).toEqual([
			["stage", undefined],
			["outer", "stage"],
			["inner", "outer"],
			["under", "stage"],
		]);
		expect(declared[1]?.fields).toEqual({ name: "Outer", description: "[the design:cites](#Document:a)", actionStatus: SCHEMA_POTENTIAL_ACTION_STATUS });
	});
	it("states a declared row's links about its record, and other links about the text", () => {
		const { facts } = textStatements(PLAN, declaring);
		expect(facts.map(({ subject, target }) => [subject?.id, target.id])).toEqual([
			["outer", "a"],
			[undefined, "b"],
		]);
		expect(facts[0]?.subject).toEqual(note("outer"));
	});
	it("states a status link of a declared row as the row's value, and fails for one outside a declared row", () => {
		expect(textStatements('- <a id="Note:n"></a> **N** [in progress:actionStatus](ActiveActionStatus)', declaring).declared[0]?.fields).toMatchObject({
			actionStatus: "ActiveActionStatus",
		});
		expect(() => textStatements("- [in progress:actionStatus](ActiveActionStatus)", declaring)).toThrow(/states a value/);
	});
});
