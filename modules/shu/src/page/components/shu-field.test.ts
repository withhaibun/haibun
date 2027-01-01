// @vitest-environment jsdom
/**
 * A field NAMES its control: assistive tech announces the two together, and pressing the name acts on the control, as
 * pressing a label does. The control is slotted from the light DOM, so a <label for> cannot reach it: these pin the
 * association that does work.
 */
import { describe, it, expect } from "vitest";
import { ShuField } from "./shu-field.js";
import { PHRASE } from "../../domains/guide.js";
import { mounted } from "../../test/setup.js";
import { PROV } from "@haibun/core/lib/domains/vocabularies.js";

function field(label: string, control: HTMLElement, trailing = false): Promise<ShuField> {
	const el = new ShuField();
	el.append(control);
	return mounted(el, { label, trailing });
}

describe("shu-field names its control", () => {
	it("gives the control the field's name as its accessible name", async () => {
		const box = document.createElement("input");
		box.type = "checkbox";
		await field("flatten", box, true);
		expect(box.getAttribute("aria-label")).toBe("flatten");
	});

	it("leaves a control that names itself alone", async () => {
		const select = document.createElement("select");
		select.setAttribute("aria-label", "its own name");
		await field("view", select);
		expect(select.getAttribute("aria-label")).toBe("its own name");
	});

	it("names a control that reads a declared term by a link to the term, which describes the control", async () => {
		const select = document.createElement("select");
		const el = new ShuField();
		el.append(select);
		await mounted(el, { label: "sort", term: PROV.generatedAtTime });
		const link = el.shadowRoot?.querySelector<HTMLAnchorElement>(".name a");
		expect([link?.href, link?.textContent]).toEqual([PROV.generatedAtTime, "sort"]);
		expect([select.getAttribute("aria-label"), select.getAttribute("aria-description")]).toEqual(["sort", PROV.generatedAtTime]);
	});

	it("names a control that a phrase of the guide explains by the phrase, which describes the control", async () => {
		const input = document.createElement("input");
		const el = new ShuField();
		el.append(input);
		await mounted(el, { phrase: "toolRounds" });
		expect(el.shadowRoot?.querySelector(".name")?.textContent).toBe(PHRASE.toolRounds.said);
		expect([input.getAttribute("aria-label"), input.getAttribute("aria-description")]).toEqual([PHRASE.toolRounds.said, PHRASE.toolRounds.means]);
	});

	it("presses the control when the name is pressed, as a label does", async () => {
		const box = document.createElement("input");
		box.type = "checkbox";
		const el = await field("group", box);
		const name = el.shadowRoot?.querySelector(".name") as HTMLElement | null;
		if (!name) throw new Error("the field doesn't render a name to press");
		name.click();
		expect(box.checked).toBe(true);
	});
});
