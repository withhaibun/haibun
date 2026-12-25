// @vitest-environment jsdom
/** A typed link a reader writes in a field, completed to a record the site's store holds, or the statement of why none is offered. */
import { describe, expect, it } from "vitest";
import { render } from "lit";
import { LinkRelations } from "@haibun/core/lib/domains/link-relations.js";
import { TYPE_MORE, type TSearchLinkTargets } from "@haibun/core/lib/domains/link-completion.js";
import { ConcernCatalogModel } from "@haibun/core/lib/records/derivations/concern-type.js";
import { catalogOf } from "../../test/catalog-fixture.js";
import { LinkCompletionController } from "./link-completion-controller.js";
import { linkCompletionTemplate } from "../components/link-completion.js";
import { catalogVocabulary } from "../derivations/link-vocabulary.js";

const vocab = () =>
	catalogVocabulary(new ConcernCatalogModel(catalogOf({ types: ["Action"], rels: { Action: { id: LinkRelations.IDENTIFIER.rel, name: LinkRelations.NAME.rel } } })));
const OVEN = { persistedAs: "Action", id: "heat-oven", title: "Heat the oven" };
const host = () => ({ addController: () => undefined, removeController: () => undefined, requestUpdate: () => undefined, updateComplete: Promise.resolve(true) });

/** A field holding `text` with its cursor at the end, and a controller over it searching through `search`. */
function writing(text: string, search: TSearchLinkTargets) {
	const field = document.createElement("textarea");
	document.body.append(field);
	field.value = text;
	field.setSelectionRange(text.length, text.length);
	return { field, links: new LinkCompletionController(host(), search, vocab) };
}
const shown = (links: LinkCompletionController) => {
	const into = document.createElement("div");
	render(linkCompletionTemplate(links), into);
	return into;
};

describe("a typed link's completion in a field", () => {
	it("offers the records the search finds, and a pick replaces the link's text with the link, typed as its text states", async () => {
		const searched: string[] = [];
		const { field, links } = writing("Bake once [the oven:requires", (draft) => (searched.push(draft.words), Promise.resolve({ hits: [OVEN], matched: 1 })));
		await links.read(field);
		expect(searched).toEqual(["the oven"]);
		expect([...shown(links).querySelectorAll('[role="option"]')].map((option) => option.textContent.trim().replace(/\s+/g, " "))).toEqual(["Heat the oven Action"]);
		const enter = new KeyboardEvent("keydown", { key: "Enter", cancelable: true });
		expect(links.keydown(enter)).toBe(true);
		expect(enter.defaultPrevented).toBe(true);
		expect(field.value).toBe("Bake once [Heat the oven:requires](#Action:heat-oven)");
	});

	it("shows a record found by its id as its id, the part typed marked, states to type more where more ids start with it, and completes to the whole id", async () => {
		const byId = { ...OVEN, id: "heat-oven-1", typed: "heat-ov" };
		const { field, links } = writing("Bake once [heat-ov", () => Promise.resolve({ hits: [byId], matched: 1, more: true }));
		await links.read(field);
		const list = shown(links);
		expect(list.querySelector('[role="option"] mark')?.textContent).toBe("heat-ov");
		expect(list.querySelector('[role="option"]')?.textContent.trim().replace(/\s+/g, " ")).toBe("heat-oven-1 Action");
		expect(list.querySelector('[role="status"]')?.textContent).toBe(TYPE_MORE);
		links.pick(0);
		expect(field.value).toBe("Bake once [Heat the oven](#Action:heat-oven-1)");
	});

	it("states why it offers nothing where the search reads no store, and leaves the field's keys to the field", async () => {
		const { field, links } = writing("Bake once [oven", () => Promise.resolve({ unread: "link completion reads no store: the site doesn't respond" }));
		await links.read(field);
		expect(shown(links).querySelector('[role="status"]')?.textContent).toBe("link completion reads no store: the site doesn't respond");
		expect(links.keydown(new KeyboardEvent("keydown", { key: "Enter" }))).toBe(false);
	});

	it("doesn't search outside a link's text", async () => {
		let searches = 0;
		const { field, links } = writing("Bake once", () => (searches++, Promise.resolve({ hits: [OVEN], matched: 1 })));
		await links.read(field);
		expect(searches).toBe(0);
		expect(shown(links).textContent).toBe("");
	});
});

describe("the link vocabulary a page's catalog states", () => {
	it("maps a type's id field and the field that declares a term, and reads a declared rel's range", () => {
		const declared = vocab();
		expect(declared.typeOf("Action")?.id).toBe("id");
		expect(declared.typeOf("Action")?.fieldOf(LinkRelations.NAME.rel)).toBe("name");
		expect(declared.typeOf("File")).toBeUndefined();
		expect(declared.relRange(LinkRelations.REQUIRES.rel)).toBeDefined();
	});
});
