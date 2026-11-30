// @vitest-environment jsdom
/** A record's access level shows as one mark, the same wherever a view shows a record's level. */
import { describe, expect, it } from "vitest";
import { render } from "lit";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { ACCESS_LEVEL_MEANING, accessLevelTpl, type ShuAccessLevel } from "./shu-access-level.js";
import { SHU_TEST_IDS } from "../../domains/test-ids.js";

describe("<shu-access-level>", () => {
	it("marks a level with its name, titled by what it means", async () => {
		const host = document.createElement("div");
		document.body.appendChild(host);
		const marked = accessLevelTpl(Access.private);
		if (marked === undefined) throw new Error("a level doesn't render a mark");
		render(marked, host);
		const element = host.firstElementChild as ShuAccessLevel;
		await element.updateComplete;
		const mark = element.shadowRoot?.querySelector(`[data-testid="${SHU_TEST_IDS.ACCESS_LEVEL}"]`);
		expect(mark?.textContent).toBe(Access.private);
		expect(mark?.getAttribute("title")).toBe(ACCESS_LEVEL_MEANING[Access.private]);
		expect(mark?.classList.contains(Access.private), "styled by its level").toBe(true);
	});

	it("doesn't mark a value that isn't a level", () => {
		expect(accessLevelTpl("secret")).toBeUndefined();
		expect(accessLevelTpl(undefined)).toBeUndefined();
	});
});
