import { describe, it, expect } from "vitest";
import { compactIriRefusal, documentHref, undeclaredRecordLinkRefusal, unfollowedTarget } from "./link-resolution.js";
import { rowValueTypeRefusal, rowValueUnlocatedRefusal } from "./rows.js";
import { FACT_TARGET_IS_RECORD_REFUSAL, linkMentions, relNotResourceOrValueRefusal, textStatements, valueLinkNotWebAddressRefusal, valueOutsideRowRefusal } from "./statements.js";
import { DECLARED_ROW_TERMS, locatedAtOf, type TLinkVocabulary, type TLinkedType } from "../domains/typed-links.js";
import { Access, LinkRelations } from "../../domains/resources.js";
import { SCHEMA_ACTIVE_ACTION_STATUS, SCHEMA_POTENTIAL_ACTION_STATUS } from "../../domains/vocabularies.js";

const TYPES = new Set(["Document", "Note", "FieldReport"]);
/** The declared ontology as a consumer's registration would supply it: core rels plus one consumer edge. */
const vocab: TLinkVocabulary = {
	relRange: (rel) => (rel === "permitHolder" ? "iri" : Object.values(LinkRelations).find((e) => e.rel === rel && !(e as { abstract?: boolean }).abstract)?.range),
	isType: (name) => TYPES.has(name),
	types: () => [...TYPES],
	typeOf: () => undefined,
	locatedAt: (location) => ({ persistedAs: "Document", id: location }),
};

describe("linkMentions", () => {
	it("reads each link as a mention and its text as text, a colon in it included", () => {
		expect(linkMentions("[LlmProvider:openai](#Document:a) and [a note](https://example.com/n) and [the type](#Document)", vocab)).toEqual([
			{ rel: LinkRelations.MENTIONS.rel, target: { kind: "individual", persistedAs: "Document", id: "a" } },
		]);
	});
	it("reads no mention from a link whose href can't be read, and each other link of the text", () => {
		expect(linkMentions("[one](#Document:%E0), [two](#Document:b:~:shelf=2) and [three](#Document:c)", vocab)).toEqual([
			{ rel: LinkRelations.MENTIONS.rel, target: { kind: "individual", persistedAs: "Document", id: "c" } },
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
		expect(() => textStatements("[that section:cites](#introduction)", vocab).facts).toThrow(FACT_TARGET_IS_RECORD_REFUSAL);
	});
	it("doesn't state a fact when a word that happens to be a term points at a page anchor", () => {
		expect(textStatements("as [verified](#dfn-verify) defines it", vocab).facts).toEqual([]);
	});
	it("fails when a link's rel holds a container", () => {
		expect(() => textStatements("[the set it is in:groupedAs](./a.md)", vocab).facts).toThrow(relNotResourceOrValueRefusal("groupedAs"));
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
		expect(() => textStatements("[the W3C model:cites](https://www.w3.org/TR/annotation-model/)", vocab).facts).toThrow(FACT_TARGET_IS_RECORD_REFUSAL);
	});
});

describe("the rows a text declares", () => {
	const FIELDS: Record<string, string> = { [DECLARED_ROW_TERMS.name]: "name", [DECLARED_ROW_TERMS.description]: "description", [DECLARED_ROW_TERMS.status]: "actionStatus" };
	const NOTE_TYPE = { levels: [Access.confidential], id: "id", instrumentation: false, fieldOf: (term: string) => FIELDS[term], rangeOf: () => undefined };
	const declaring: TLinkVocabulary = { ...vocab, typeOf: (name) => (name === "Note" ? NOTE_TYPE : undefined) };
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
		expect(() => textStatements("- [in progress:actionStatus](ActiveActionStatus)", declaring)).toThrow(valueOutsideRowRefusal("actionStatus"));
	});
	it("reads the description after the name's punctuation, so a name followed by a full stop doesn't start its description", () => {
		expect(textStatements('- <a id="Note:n"></a> **N**. Source: the measurement', declaring).declared[0]?.fields).toMatchObject({ description: "Source: the measurement" });
	});
	it("reads a label the document declares as its field, up to the next label, and keeps a resource-ranged label's sentence", () => {
		const labelled: TLinkVocabulary = {
			...declaring,
			typeOf: (name) => (name === "Note" ? { ...NOTE_TYPE, fieldOf: (term: string) => ({ ...FIELDS, schemaResult: "result" })[term] } : undefined),
		};
		const text = [
			"Each row states its [State:schemaResult](https://schema.org/result).",
			"",
			'- <a id="Note:n"></a> **N**. Source: the measurement. State: Not measurable: no parser exists. [Starts when:requires](#Note:m): a parser exists.',
		].join("\n");
		const { declared, facts } = textStatements(text, labelled);
		expect(declared[0]?.fields).toMatchObject({
			result: "Not measurable: no parser exists",
			description: "Source: the measurement. [Starts when:requires](#Note:m): a parser exists.",
		});
		expect(facts.map(({ rel, target }) => [rel, target.id])).toEqual([["requires", "m"]]);
	});
	it("stores each link of a document's row as the href that opens its record, a heading's fragment as the element it names", () => {
		const row = '- <a id="Note:n"></a> **N**: see [the measurement](../design.md#stage-5) and [the plan](#later)';
		expect(textStatements(row, declaring, DOCUMENT).declared[0]?.fields.description).toBe(
			"see [the measurement](#Document:docs%2Fdesign.md:~:id=stage-5) and [the plan](#Document:docs%2Fplan%2Ftodo.md:~:id=later)",
		);
	});
	it("stores each link of a labelled value as the href that opens its record, so a reader follows it from the field", () => {
		const labelled = { ...declaring, typeOf: () => ({ ...NOTE_TYPE, fieldOf: (term: string) => ({ ...FIELDS, [LinkRelations.SOURCE.rel]: "source" })[term] }) };
		const text = [
			"[Source:source](http://purl.org/dc/elements/1.1/source) is a label.",
			"",
			'- <a id="Note:n"></a> **N**. Asked for. Source: [the measurement](../design.md), step 2.',
		].join("\n");
		expect(textStatements(text, labelled, DOCUMENT).declared[0]?.fields).toMatchObject({
			description: "Asked for.",
			source: "[the measurement](#Document:docs%2Fdesign.md), step 2",
		});
	});
	it("states a document's status link, written as its term's IRI, by the term's compact IRI", () => {
		const row = '- <a id="Note:n"></a> **N** [in progress:actionStatus](https://schema.org/ActiveActionStatus)';
		expect(textStatements(row, declaring, DOCUMENT).declared[0]?.fields).toMatchObject({ actionStatus: SCHEMA_ACTIVE_ACTION_STATUS });
		expect(() => textStatements('- <a id="Note:n"></a> **N** [due:actionStatus](2026-08-01)', declaring, DOCUMENT)).toThrow(valueLinkNotWebAddressRefusal("actionStatus"));
	});
});

/** A document at docs/plan/todo.md, whose paths and web addresses name Document records by their location (the vocabulary's `locatedAt`). */
const DOCUMENT = { path: "docs/plan/todo.md" };

describe("textStatements of a document", () => {
	const targets = (markdown: string) => textStatements(markdown, vocab, DOCUMENT).facts.map(({ target }) => target);
	it("names the record of a path from the document, with the passage its fragment names, and of a web address", () => {
		expect(targets("[the design:cites](../design.md) [a clause:cites](../../src/a.ts#:~:text=a%20clause) [the model:cites](https://www.w3.org/TR/annotation-model/)")).toEqual([
			{ kind: "individual", persistedAs: "Document", id: "docs/design.md" },
			{ kind: "individual", persistedAs: "Document", id: "src/a.ts", anchor: { exact: "a clause" } },
			{ kind: "individual", persistedAs: "Document", id: "https://www.w3.org/TR/annotation-model/" },
		]);
	});
	it("names a record the document declares by its anchor, and leaves an untyped link to a path as prose", () => {
		expect(targets('<a id="Document:d"></a> [the row:cites](#Document:d) and [the design](../design.md)')).toEqual([{ kind: "individual", persistedAs: "Document", id: "d" }]);
	});
	it("names the record another document declares, by the path to that document and the record's declaration anchor, with that document", () => {
		expect(targets("[the earlier row:cites](completed/stage-3.md#Document:d)")).toEqual([
			{ kind: "individual", persistedAs: "Document", id: "d", definedBy: { persistedAs: "Document", id: "docs/plan/completed/stage-3.md" } },
		]);
	});
	it("refuses a typed link a markdown renderer doesn't follow: a record the document doesn't declare, and a compact IRI", () => {
		expect(() => targets("[the design:cites](#Document:docs/design.md)")).toThrow(undeclaredRecordLinkRefusal("#Document:docs/design.md"));
		expect(() => targets("[the term:cites](schema:Action)")).toThrow(compactIriRefusal("schema:Action", "https://schema.org/Action"));
	});
});

describe("unfollowedTarget", () => {
	it("follows a path, a web address, a heading's fragment and a declared record's anchor", () => {
		const declared = new Set(["Document:d"]);
		for (const href of ["../a.md#part", "https://schema.org/Action", "#links", "#Document:d", "did:key:z6Mk"]) expect(unfollowedTarget(href, declared)).toBeUndefined();
	});
});

describe("documentHref", () => {
	const at = { path: "docs/plan/todo.md", declared: new Set(["Document:d"]) };
	it("names a record the document declares by its anchor, else by its address: a web address as itself, a path from the document", () => {
		expect(documentHref({ persistedAs: "Document", id: "d", title: "D" }, at)).toBe("#Document:d");
		expect(documentHref({ persistedAs: "Document", id: "e", title: "E", url: "src/a.ts" }, at)).toBe("../../src/a.ts");
		expect(documentHref({ persistedAs: "Document", id: "f", title: "F", url: "docs/plan/next.md" }, at)).toBe("next.md");
		expect(documentHref({ persistedAs: "Document", id: "g", title: "G", url: "https://example.org/g" }, at)).toBe("https://example.org/g");
	});
	it("names no record the document doesn't declare and that states no address, so a completion doesn't write a link the reading refuses", () => {
		expect(documentHref({ persistedAs: "Document", id: "h", title: "H" }, at)).toBeUndefined();
	});
});

/** An Action that maps the Agent: label to its `agent` edge, whose range is Agent. */
const ACTION_TYPE: TLinkedType = {
	levels: [],
	id: "id",
	instrumentation: false,
	fieldOf: (term) =>
		term === DECLARED_ROW_TERMS.name
			? "name"
			: term === DECLARED_ROW_TERMS.status
				? "status"
				: term === DECLARED_ROW_TERMS.description
					? "description"
					: term === "agent"
						? "agent"
						: undefined,
	rangeOf: (field) => (field === "agent" ? "Agent" : undefined),
};
/** The ontology as a consumer would build it: `agent` is resource-ranged, and a `did:` locates an Agent, a path a File. */
const locatingVocab = (fallback: boolean): TLinkVocabulary => ({
	relRange: (rel) => (rel === "agent" ? "iri" : Object.values(LinkRelations).find((e) => e.rel === rel && !(e as { abstract?: boolean }).abstract)?.range),
	isType: (name) => name === "Action" || name === "Agent",
	types: () => ["Action", "Agent"],
	typeOf: (name) => (name === "Action" ? ACTION_TYPE : undefined),
	locatedAt: locatedAtOf(
		fallback
			? [
					{ scheme: "did:", persistedAs: "Agent" },
					{ scheme: "", persistedAs: "File" },
				]
			: [{ scheme: "did:", persistedAs: "Agent" }],
	),
});
const HEADER = "[Agent:agent](https://schema.org/agent) are labels.\n\n";

describe("locatedAtOf", () => {
	const locate = locatedAtOf([
		{ scheme: "did:", persistedAs: "Agent" },
		{ scheme: "", persistedAs: "File" },
	]);
	it("locates a did: address as an Agent and a path as a File, each named by the whole address", () => {
		expect(locate("did:key:z1")).toEqual({ persistedAs: "Agent", id: "did:key:z1" });
		expect(locate("docs/a.md")).toEqual({ persistedAs: "File", id: "docs/a.md" });
	});
	it("names no record where no scheme locates and the vocabulary declares no path locator", () => {
		expect(locatedAtOf([{ scheme: "did:", persistedAs: "Agent" }])("docs/a.md")).toBeUndefined();
	});
});

describe("a resource-ranged label's value", () => {
	it("reads an Agent: did as an edge to the record its address names", () => {
		const { declared, facts } = textStatements(`${HEADER}- [ ] <a id="Action:a"></a> **A**. Agent: \`did:key:zAgent\`.`, locatingVocab(true));
		expect(declared[0]?.links).toEqual({ agent: { persistedAs: "Agent", id: "did:key:zAgent" } });
		expect(facts).toContainEqual({
			rel: "agent",
			typed: true,
			subject: { persistedAs: "Action", id: "a" },
			target: { kind: "individual", persistedAs: "Agent", id: "did:key:zAgent" },
		});
	});
	it("refuses an Agent: whose address names a record of another type than the edge's range", () => {
		expect(() => textStatements(`${HEADER}- [ ] <a id="Action:a"></a> **A**. Agent: \`docs/not-a-did\`.`, locatingVocab(true))).toThrow(
			rowValueTypeRefusal("Action:a", "`docs/not-a-did`", "agent", "File", "Agent"),
		);
	});
	it("refuses an Agent: address no locator locates", () => {
		expect(() => textStatements(`${HEADER}- [ ] <a id="Action:a"></a> **A**. Agent: \`docs/not-a-did\`.`, locatingVocab(false))).toThrow(
			rowValueUnlocatedRefusal("Action:a", "`docs/not-a-did`", "agent"),
		);
	});
});
