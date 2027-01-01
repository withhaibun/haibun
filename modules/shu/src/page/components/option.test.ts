// @vitest-environment jsdom
/** A select whose options `optionTpl` writes, as its state changes with and without a reader's choice. */
import { html, render } from "lit";
import { expect, it } from "vitest";
import { optionTpl } from "./option.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";

it("a select shows the choice its view states, at first and where the view returns to a choice a reader made before", () => {
	const at = document.body.appendChild(document.createElement("div"));
	const shows = (chosen: string): string | undefined => {
		render(html`<select>${[Access.unrestricted, Access.disclosed, Access.confidential].map((level) => optionTpl(level, chosen))}</select>`, at);
		return at.querySelector("select")?.value;
	};
	expect(shows(Access.disclosed)).toBe(Access.disclosed);
	const select = at.querySelector("select");
	if (select === null) throw new Error("the template renders no select");
	for (const chosen of [Access.confidential, Access.unrestricted]) {
		select.value = chosen;
		expect(shows(chosen), "the view takes the reader's choice").toBe(chosen);
	}
	expect(shows(Access.confidential), "Back returns the view to the earlier choice").toBe(Access.confidential);
});
