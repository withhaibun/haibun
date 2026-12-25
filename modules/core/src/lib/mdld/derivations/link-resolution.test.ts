import { describe, it, expect } from "vitest";
import { NO_TYPE_LOCATES_PATH, pathWithoutDocumentReason, resolvedLink, storedHref } from "./link-resolution.js";
import { LINK_TARGET, malformedHrefRefusal, partNotValidRefusal } from "../domains/typed-links.js";
import { elementFragment } from "../../domains/media-fragments.js";

const TYPES = new Set(["File", "Action"]);
const vocab = { isType: (name: string) => TYPES.has(name), locatedAt: (location: string) => ({ persistedAs: "File", id: location }) };
const DOCUMENT = { path: "docs/planning/todo.md" };

describe("resolvedLink", () => {
	it("resolves a record, a type, an address on the web and a compact IRI of a bound prefix", () => {
		expect(resolvedLink("#Action:u1", vocab)).toEqual({ kind: LINK_TARGET.record, address: { persistedAs: "Action", id: "u1" } });
		expect(resolvedLink("#Action", vocab)).toEqual({ kind: LINK_TARGET.type, persistedAs: "Action" });
		expect(resolvedLink("https://schema.org/result", vocab)).toEqual({ kind: LINK_TARGET.external, href: "https://schema.org/result" });
		expect(resolvedLink("schema:result", vocab)).toEqual({ kind: LINK_TARGET.external, href: "https://schema.org/result" });
	});
	it("resolves a path from a document, and an in-page anchor, to the record located there with the element its fragment names", () => {
		expect(resolvedLink("../declarative-logic-language.md#stage-5", vocab, DOCUMENT)).toEqual({
			kind: LINK_TARGET.record,
			address: { persistedAs: "File", id: "docs/declarative-logic-language.md" },
			anchor: elementFragment("stage-5"),
		});
		expect(resolvedLink("#later", vocab, DOCUMENT)).toEqual({ kind: LINK_TARGET.record, address: { persistedAs: "File", id: DOCUMENT.path }, anchor: elementFragment("later") });
	});
	it("resolves a path whose fragment is another document's declaration anchor to the record that document declares", () => {
		expect(resolvedLink("completed/stage-3.md#Action:u1", vocab, DOCUMENT)).toEqual({
			kind: LINK_TARGET.record,
			address: { persistedAs: "Action", id: "u1" },
			definedBy: { persistedAs: "File", id: "docs/planning/completed/stage-3.md" },
		});
		expect(resolvedLink("todo.md#Action:u1", vocab, DOCUMENT), "a path to the document itself names no other document").toEqual({
			kind: LINK_TARGET.record,
			address: { persistedAs: "Action", id: "u1" },
		});
		expect(resolvedLink("completed/stage-3.md#Section:u1", vocab, DOCUMENT), "a fragment of no persisted type names an element of the file").toEqual({
			kind: LINK_TARGET.record,
			address: { persistedAs: "File", id: "docs/planning/completed/stage-3.md" },
			anchor: elementFragment("Section:u1"),
		});
	});
	it("resolves an in-page anchor of a text that isn't a document to the element of the text it names", () => {
		expect(resolvedLink("#contents", vocab)).toEqual({ kind: LINK_TARGET.element, id: "contents" });
	});
	it("doesn't resolve a path without its document, or where no type names a record by its path, and states why", () => {
		expect(resolvedLink("../a.md", vocab)).toMatchObject({ kind: LINK_TARGET.unresolved, reason: pathWithoutDocumentReason("../a.md") });
		expect(resolvedLink("../a.md", { ...vocab, locatedAt: () => undefined }, DOCUMENT)).toMatchObject({
			kind: LINK_TARGET.unresolved,
			reason: expect.stringContaining(NO_TYPE_LOCATES_PATH),
		});
	});
	it.each([
		{ names: "a record", href: "#Action:%E0", document: undefined, reason: malformedHrefRefusal("%E0") },
		{ names: "a passage", href: "#Action:u1:~:text=%E0", document: undefined, reason: malformedHrefRefusal("%E0") },
		{ names: "a part no kind of media has", href: "#Action:u1:~:shelf=2", document: undefined, reason: partNotValidRefusal("shelf=2") },
		{ names: "an element of its text", href: "#%E0", document: undefined, reason: malformedHrefRefusal("%E0") },
		{ names: "a path from its document", href: "%E0.md", document: DOCUMENT, reason: malformedHrefRefusal("%E0.md") },
		{ names: "a record another document declares", href: "%E0.md#Action:u1", document: DOCUMENT, reason: malformedHrefRefusal("%E0.md") },
	])("doesn't resolve an href that names $names and can't be read, and states why", ({ href, document, reason }) => {
		expect(resolvedLink(href, vocab, document)).toEqual({ kind: LINK_TARGET.unresolved, href, reason });
	});
	it("stores a resolved record as the href that reads back to it", () => {
		const resolved = resolvedLink("../a.md#part", vocab, DOCUMENT);
		expect(resolvedLink(storedHref(resolved), vocab)).toEqual(resolved);
	});
});
