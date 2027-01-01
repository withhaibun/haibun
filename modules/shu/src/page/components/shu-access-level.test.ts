// @vitest-environment jsdom
/** A record's access level shows as one mark, the same wherever a view shows a record's level, and an anomaly states the level its
 *  scope expects. */
import { describe, expect, it } from "vitest";
import { render } from "lit";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { ACCESS_LEVEL_MEANING, ACCESS_UNKNOWN, accessMarkTpl, type ShuAccessLevel } from "./shu-access-level.js";
import { ACCESS_STATE, expectedAccess, recordAccess, type TRecordAccess } from "../derivations/access.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";

/** Renders the mark of `access`, and returns it. */
async function markOf(access: TRecordAccess): Promise<Element | null | undefined> {
	const host = document.createElement("div");
	document.body.appendChild(host);
	render(accessMarkTpl(access), host);
	const element = host.firstElementChild as ShuAccessLevel;
	await element.updateComplete;
	return element.shadowRoot?.querySelector(".mark");
}

describe("<shu-access-level>", () => {
	it("marks a level with its name, titled by what it means", async () => {
		const mark = await markOf(recordAccess(Access.confidential, expectedAccess([Access.confidential])));
		expect(mark?.textContent).toBe(Access.confidential);
		expect(mark?.getAttribute("title")).toBe(ACCESS_LEVEL_MEANING[Access.confidential]);
		expect(mark?.classList.contains(Access.confidential), "styled by its level").toBe(true);
		expect(mark?.getAttribute("data-state")).toBe(ACCESS_STATE.ordinary);
	});

	it("marks an unexpected level as an anomaly with the level its scope expects", async () => {
		const mark = await markOf(recordAccess(Access.unrestricted, expectedAccess([Access.confidential])));
		expect(mark?.textContent).toBe(`${SYMBOLS.warn.glyph} ${Access.unrestricted} · expected ${Access.confidential}`);
		expect(mark?.classList.contains("anomaly")).toBe(true);
		expect(mark?.getAttribute("title")).toBe(`${ACCESS_LEVEL_MEANING[Access.unrestricted]}. The scope's expected level is ${Access.confidential}.`);
	});

	it("marks a record that doesn't state a level as unknown, never as confidential", async () => {
		const mark = await markOf(recordAccess(undefined, expectedAccess([Access.confidential, Access.unrestricted])));
		expect(mark?.textContent).toBe(`${SYMBOLS.warn.glyph} ${ACCESS_UNKNOWN} · expected ${Access.confidential} or ${Access.unrestricted}`);
		expect(mark?.classList.contains(Access.confidential)).toBe(false);
	});
});
