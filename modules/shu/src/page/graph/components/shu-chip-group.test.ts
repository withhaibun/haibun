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

describe("a chip that offers controls beneath its group", () => {
	type TGroup = HTMLElement & { chips: unknown; onToggle: unknown; onOpen: unknown; open: string | null; updateComplete: Promise<unknown> };
	const chips = [
		{ id: "Email", label: "Email", checked: true, sub: { narrowedBy: [] } },
		{ id: "Person", label: "Person", checked: true, sub: { narrowedBy: ["folder"] } },
		{ id: "Note", label: "Note", checked: true },
	];

	/** A group whose host holds the open chip as the filter does: a body press reports the chip, and the host sets it open. */
	async function offering(): Promise<{ el: TGroup; toggled: Array<[string, boolean]> }> {
		document.body.innerHTML = "";
		const el = document.createElement(SHU_TAG.CHIP_GROUP) as TGroup;
		const toggled: Array<[string, boolean]> = [];
		el.chips = chips;
		el.onToggle = (id: string, checked: boolean) => toggled.push([id, checked]);
		el.onOpen = (id: string | null) => {
			el.open = id;
		};
		document.body.appendChild(el);
		await el.updateComplete;
		return { el, toggled };
	}
	const chipOf = (el: TGroup, id: string): Element | null | undefined =>
		Array.from(el.shadowRoot?.querySelectorAll(".chip") ?? []).find((c) => c.querySelector("input")?.getAttribute("aria-label") === id);

	it("toggles the chip when its checkbox is pressed, without opening it", async () => {
		const { el, toggled } = await offering();
		chipOf(el, "Email")?.querySelector("input")?.click();
		await el.updateComplete;
		expect(toggled).toEqual([["Email", false]]);
		expect(el.open).toBeNull();
	});

	it("opens the chip's controls when its body is pressed and closes them when it is pressed again, one chip's at a time, without toggling it", async () => {
		const { el, toggled } = await offering();
		const body = (id: string): HTMLButtonElement | null | undefined => chipOf(el, id)?.querySelector("button.body");
		body("Email")?.click();
		await el.updateComplete;
		expect(el.open).toBe("Email");
		expect(body("Email")?.getAttribute("aria-expanded")).toBe("true");
		body("Person")?.click();
		await el.updateComplete;
		expect([el.open, body("Email")?.getAttribute("aria-expanded")], "opening another chip closes the first").toEqual(["Person", "false"]);
		body("Person")?.click();
		await el.updateComplete;
		expect(el.open).toBeNull();
		expect(toggled, "pressing a body doesn't toggle").toEqual([]);
	});

	it("marks a chip that offers controls, filled and described by the fields that narrow it, and a chip that offers none carries no marker", async () => {
		const { el } = await offering();
		const marker = (id: string): Element | null | undefined => chipOf(el, id)?.querySelector(".marker");
		expect(marker("Email")?.hasAttribute("data-narrowed")).toBe(false);
		expect([marker("Person")?.hasAttribute("data-narrowed"), marker("Person")?.getAttribute("aria-description")]).toEqual([true, "folder"]);
		expect(marker("Note")).toBeNull();
		expect(chipOf(el, "Note")?.querySelector("button.body")).toBeNull();
	});
});
