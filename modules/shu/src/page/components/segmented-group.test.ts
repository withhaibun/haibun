// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render } from "lit";
import { segmentedGroup } from "./segmented-group.js";

const OPTIONS = [
	{ value: "s", label: "S" },
	{ value: "m", label: "M", title: "medium", testId: "size-m" },
] as const;

describe("a segmented group", () => {
	it("labels the group, presses the chosen value's button, and picks the value of a pressed button", () => {
		const host = document.createElement("div");
		const pick = vi.fn();
		render(segmentedGroup("Size", OPTIONS, "m", pick, "size"), host);
		const group = host.querySelector("[role=group]");
		expect(group?.getAttribute("aria-label")).toBe("Size");
		expect(group?.getAttribute("data-testid")).toBe("size");
		const buttons = [...host.querySelectorAll("button")];
		const [small, medium] = buttons;
		expect(buttons.map((b) => b.getAttribute("aria-pressed"))).toEqual(["false", "true"]);
		expect(medium?.title).toBe("medium");
		expect(medium?.dataset.testid).toBe("size-m");
		small?.click();
		expect(pick).toHaveBeenCalledWith("s");
	});
});
