// @vitest-environment jsdom
import { render } from "lit";
import { beforeEach, describe, expect, it } from "vitest";
import { setSelectValues } from "../controllers/catalog-controller.js";
import { SHU_TAG } from "../../domains/elements.js";
import { declareSpec } from "../../test/catalog-fixture.js";
import { LinkRelations } from "@haibun/core/lib/domains/link-relations.js";
import { expandedIri } from "@haibun/core/lib/domains/vocabularies.js";
import { ANY, type ShuChoices } from "./shu-choices.js";
import { INDEX_SUB_SEARCH, subSearchSelects } from "./sub-search-selects.js";

const FOLDERS = ["Drafts", "Sent", "Inbox"];

describe("a sub-search of several values", () => {
	let reported: string[][];
	beforeEach(() => {
		reported = [];
		declareSpec({ types: ["Note"], rels: { Note: { folder: LinkRelations.NAME.rel } } });
		setSelectValues("Note", { folder: FOLDERS.map((value) => ({ value, label: value })) });
	});

	/** The folder field's control for the query `x`, drawn. */
	async function folderChoices(x: string | null): Promise<ShuChoices> {
		const host = document.body.appendChild(document.createElement("div"));
		render(
			subSearchSelects("Note", x, INDEX_SUB_SEARCH, (_field, values) => reported.push(values)),
			host,
		);
		const choices = host.querySelector<ShuChoices>(SHU_TAG.CHOICES) as ShuChoices;
		await choices.updateComplete;
		return choices;
	}
	const boxes = (choices: ShuChoices): HTMLInputElement[] => Array.from(choices.shadowRoot?.querySelectorAll("input") ?? []);
	const stated = (choices: ShuChoices): string => choices.shadowRoot?.querySelector("button")?.textContent.trim() ?? "";

	it("states any on its closed control where no value is chosen", async () => {
		const choices = await folderChoices(null);
		expect(stated(choices)).toBe(ANY);
		expect(choices.closest(SHU_TAG.FIELD)?.getAttribute("term"), "the relation the field states, which its name links").toBe(expandedIri(LinkRelations.NAME.uri));
		expect(boxes(choices).map((box) => [box.value, box.checked])).toEqual([["", true], ...FOLDERS.map((folder) => [folder, false])]);
	});

	it("states each value the expression states, and reports the values a reader checks and clears", async () => {
		const choices = await folderChoices('folder value "Drafts" or folder value "Sent"');
		expect(stated(choices)).toBe("Drafts, Sent");
		const box = (value: string): HTMLInputElement => boxes(choices).find((each) => each.value === value) as HTMLInputElement;
		box("Inbox").click();
		expect(reported.at(-1)).toEqual(["Drafts", "Sent", "Inbox"]);
		box("Drafts").click();
		expect(reported.at(-1)).toEqual(["Sent"]);
		box("").click();
		expect(reported.at(-1), "any clears every chosen value").toEqual([]);
	});
});
