// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { html, render } from "lit";
import { SHU_TAG } from "../../domains/elements.js";
import type { ShuSpinner } from "./shu-spinner.js";
import { emptyOrLoading, readAgainControl, unavailableOrEmpty } from "./empty-state.js";

const READING = "actuality's events";
const EMPTY = { message: "Actuality has no event at this log level.", next: html`<a href="#steps">its steps</a>` };

describe("an empty state", () => {
	it("reports what it is reading, and never the empty message, while the data has not been read", () => {
		const c = document.createElement("div");
		render(emptyOrLoading(false, READING, EMPTY), c);
		expect(c.textContent.trim()).toBe(`Reading ${READING}…`);
		expect(c.textContent).not.toContain(EMPTY.message);
	});

	it("shows a moving mark beside what it is reading", async () => {
		const c = document.body.appendChild(document.createElement("div"));
		render(emptyOrLoading(false, READING, EMPTY), c);
		const spinner = c.querySelector<ShuSpinner>(SHU_TAG.SPINNER);
		await spinner?.updateComplete;
		expect(spinner?.shadowRoot?.querySelector(".spinner-container")?.hasAttribute("hidden")).toBe(false);
	});

	it("shows the empty message and what it leads on to, without a loading indicator, once loaded", () => {
		const c = document.createElement("div");
		render(emptyOrLoading(true, READING, EMPTY), c);
		expect(c.textContent).toContain(EMPTY.message);
		expect(c.querySelector("a")?.textContent).toBe("its steps");
		expect(c.textContent).not.toContain("Loading");
	});

	it("states data that couldn't be read apart from empty data, with the control that reads it again", () => {
		const c = document.createElement("div");
		let read = 0;
		render(unavailableOrEmpty(true, READING, { message: "The server didn't return actuality.", next: readAgainControl(() => read++) }, EMPTY), c);
		expect(c.querySelector(".unavailable")?.textContent).toContain("The server didn't return actuality.");
		c.querySelector("button")?.click();
		expect(read).toBe(1);
	});
});
