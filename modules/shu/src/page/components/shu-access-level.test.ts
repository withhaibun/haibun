// @vitest-environment jsdom
/** A record's access level shows as one mark, the same wherever a view shows a record's level, and an anomaly states the level its
 *  scope expects. */
import { LOG_LEVEL_ICONS } from "@haibun/core/lib/domains/protocol.js";
import { describe, expect, it } from "vitest";
import { render } from "lit";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { ACCESS_LEVEL_MEANING, ACCESS_UNKNOWN, accessMarkTpl, type ShuAccessLevel } from "./shu-access-level.js";
import { ACCESS_STATE, expectedAccess, recordAccess, type TRecordAccess } from "../derivations/access.js";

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
		const mark = await markOf(recordAccess(Access.private, expectedAccess([Access.private])));
		expect(mark?.textContent).toBe(Access.private);
		expect(mark?.getAttribute("title")).toBe(ACCESS_LEVEL_MEANING[Access.private]);
		expect(mark?.classList.contains(Access.private), "styled by its level").toBe(true);
		expect(mark?.getAttribute("data-state")).toBe(ACCESS_STATE.ordinary);
	});

	it("marks an unexpected level as an anomaly with the level its scope expects", async () => {
		const mark = await markOf(recordAccess(Access.public, expectedAccess([Access.private])));
		expect(mark?.textContent).toBe(`${LOG_LEVEL_ICONS.warn} ${Access.public} · expected ${Access.private}`);
		expect(mark?.classList.contains("anomaly")).toBe(true);
		expect(mark?.getAttribute("title")).toBe(`${ACCESS_LEVEL_MEANING[Access.public]}. The scope's expected level is ${Access.private}.`);
	});

	it("marks a record that doesn't state a level as unknown, never as private", async () => {
		const mark = await markOf(recordAccess(undefined, expectedAccess([Access.private, Access.public])));
		expect(mark?.textContent).toBe(`${LOG_LEVEL_ICONS.warn} ${ACCESS_UNKNOWN} · expected ${Access.private} or ${Access.public}`);
		expect(mark?.classList.contains(Access.private)).toBe(false);
	});
});
