// @vitest-environment jsdom
/**
 * The contract's writers of accessible attributes that a view doesn't derive from its state schema: a label, a decorative mark, and
 * the parts of ARIA's table pattern.
 */
import { describe, expect, it } from "vitest";
import { html, render } from "lit";
import { decorative, labelledAs, tablePart } from "./accessible-attributes.js";
import { TABLE_ROLE } from "../../domains/aria.js";

/** Renders `template` into a fresh container and returns its first element. */
const rendered = (template: ReturnType<typeof html>): Element => {
	const container = document.createElement("div");
	render(template, container);
	const element = container.firstElementChild;
	if (element === null) throw new Error("the template rendered without an element");
	return element;
};

describe("the accessible attributes a view sets through the contract", () => {
	it("labels a control whose text doesn't name what it acts on, and hides a decorative mark", () => {
		expect(rendered(html`<button ${labelledAs("Remove note.txt")}>Remove</button>`).getAttribute("aria-label")).toBe("Remove note.txt");
		expect(rendered(html`<span ${decorative()}>▲</span>`).getAttribute("aria-hidden")).toBe("true");
	});

	it("states a part of the table pattern with its place in the table", () => {
		const row = rendered(html`<div ${tablePart(TABLE_ROLE.row, { rowindex: 2, selected: false })}></div>`);
		expect([row.getAttribute("role"), row.getAttribute("aria-rowindex"), row.getAttribute("aria-selected")]).toEqual(["row", "2", "false"]);
		const header = rendered(html`<span ${tablePart(TABLE_ROLE.columnheader, { sort: "ascending" })}></span>`);
		expect([header.getAttribute("role"), header.getAttribute("aria-sort")]).toEqual(["columnheader", "ascending"]);
		const cell = rendered(html`<span ${tablePart(TABLE_ROLE.cell)}></span>`);
		expect(cell.getAttributeNames().sort()).toEqual(["role"]);
	});
});
