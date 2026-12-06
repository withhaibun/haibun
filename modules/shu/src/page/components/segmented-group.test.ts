// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render } from "lit";
import { pageConcern } from "../../domains/concern-targets.js";
import { segmentedGroup } from "./segmented-group.js";

const OPTIONS = [
	{ value: "s", label: "S" },
	{ value: "m", label: "M", title: "medium", concern: pageConcern("query-order", "m") },
] as const;

describe("a segmented group", () => {
	it("labels the group, presses the chosen value's button, and picks the value of a pressed button", () => {
		const host = document.createElement("div");
		const pick = vi.fn();
		render(segmentedGroup("Size", OPTIONS, "m", pick, pageConcern("query-sort")), host);
		const group = host.querySelector("[role=group]");
		expect(group?.getAttribute("aria-label")).toBe("Size");
		expect(group?.getAttribute("data-concern")).toBe("shu:query-sort");
		const buttons = [...host.querySelectorAll("button")];
		const [small, medium] = buttons;
		expect(buttons.map((b) => b.getAttribute("aria-pressed"))).toEqual(["false", "true"]);
		expect(medium?.title).toBe("medium");
		expect([medium?.dataset.concern, medium?.dataset.concernKey]).toEqual(["shu:query-order", "m"]);
		small?.click();
		expect(pick).toHaveBeenCalledWith("s");
	});
});
