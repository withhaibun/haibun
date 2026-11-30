// @vitest-environment jsdom
/** A chip previews what it names while the pointer is over it or its box holds the keyboard's focus, and ends the preview after. */
import { describe, expect, it, vi } from "vitest";
import { SHU_TAG } from "../../../domains/elements.js";
import "./shu-chip-group.js";

async function group(onPreview: (id: string | null) => void): Promise<HTMLElement> {
	document.body.innerHTML = "";
	const el = document.createElement(SHU_TAG.CHIP_GROUP) as HTMLElement & { chips: unknown; onToggle: unknown; onPreview: unknown; updateComplete: Promise<unknown> };
	el.chips = [{ id: "Email", label: "Email", checked: true }];
	el.onToggle = () => undefined;
	el.onPreview = onPreview;
	document.body.appendChild(el);
	await el.updateComplete;
	return el;
}

describe("a chip's preview", () => {
	it("previews while the pointer is over the chip or its box holds the focus, and ends after either", async () => {
		const previewed = vi.fn();
		const el = await group(previewed);
		const chip = el.shadowRoot?.querySelector("label.chip");
		const box = chip?.querySelector("input");
		if (!chip || !box) throw new Error("the group doesn't render its chip");
		chip.dispatchEvent(new MouseEvent("mouseenter"));
		chip.dispatchEvent(new MouseEvent("mouseleave"));
		box.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
		box.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
		expect(previewed.mock.calls).toEqual([["Email"], [null], ["Email"], [null]]);
	});
});
