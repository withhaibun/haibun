// @vitest-environment jsdom
import { render } from "lit";
import { describe, expect, it } from "vitest";
import { setSelectValues } from "../controllers/catalog-controller.js";
import { ANY, INDEX_SUB_SEARCH, subSearchSelects } from "./sub-search-selects.js";

describe("the empty option of a sub-search", () => {
	it("reads any, since the control beside it names the field", () => {
		setSelectValues("Actuality", { actuality: [{ value: "a", label: "a" }], ranVia: [{ value: "x", label: "x" }], showed: [{ value: "y", label: "y" }] });
		const host = document.createElement("div");
		render(
			subSearchSelects("Actuality", null, INDEX_SUB_SEARCH, () => undefined),
			host,
		);
		const empties = Array.from(host.querySelectorAll("select option[value='']")).map((option) => option.textContent?.trim());
		expect(empties).toEqual([ANY, ANY, ANY]);
	});
});

describe("a sub-search of several values", () => {
	it("selects each value the expression states, and reports every value a reader selects", () => {
		setSelectValues("Note", { folder: ["Drafts", "Sent", "Inbox"].map((value) => ({ value, label: value })) });
		const reported: string[][] = [];
		const host = document.createElement("div");
		render(
			subSearchSelects("Note", 'folder value "Drafts" or folder value "Sent"', INDEX_SUB_SEARCH, (_field, values) => reported.push(values)),
			host,
		);
		const select = host.querySelector("select") as HTMLSelectElement;
		expect(select.multiple).toBe(true);
		expect(Array.from(select.selectedOptions, (option) => option.value)).toEqual(["Drafts", "Sent"]);
		for (const option of Array.from(select.options)) option.selected = option.value !== "Sent";
		select.dispatchEvent(new Event("change"));
		expect(reported.at(-1), "the any option adds no value to the chosen ones").toEqual(["Drafts", "Inbox"]);
	});
});
