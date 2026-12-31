// @vitest-environment jsdom
/** A select whose options `optionTpl` writes, as its state changes with and without a reader's choice. */
import { html, render } from "lit";
import { expect, it } from "vitest";
import { optionTpl } from "./option.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";

it("a select shows the choice its view states, at first and where the view returns to a choice a reader made before", () => {
	const at = document.body.appendChild(document.createElement("div"));
	const shows = (chosen: string): string | undefined => {
		render(html`<select>${[Access.public, Access.opened, Access.private].map((level) => optionTpl(level, chosen))}</select>`, at);
		return at.querySelector("select")?.value;
	};
	expect(shows(Access.opened)).toBe(Access.opened);
	const select = at.querySelector("select");
	if (select === null) throw new Error("the template renders no select");
	for (const chosen of [Access.private, Access.public]) {
		select.value = chosen;
		expect(shows(chosen), "the view takes the reader's choice").toBe(chosen);
	}
	expect(shows(Access.private), "Back returns the view to the earlier choice").toBe(Access.private);
});
