// @vitest-environment jsdom
/**
 * The tooltip shows an element's description beside it as markdown: the description's links are the page's link component, pressable
 * and reachable with the keyboard, and the box shows while a pointer rests on the element or a link in the box holds focus. The
 * element it describes is slotted into the component, outside the box, so its links can be pressed.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { html, render } from "lit";
import { newPage } from "../../test/setup.js";
import { declareSpec } from "../../test/catalog-fixture.js";
import { rendererLoaded } from "../controllers/markdown-renderer-controller.js";
import { SHU_TAG } from "../../domains/elements.js";
import type { ShuMarkdown } from "./shu-markdown.js";
import { ShuTooltip } from "./shu-tooltip.js";
import "./shu-ref-element.js";

/** A description as the import stores it: a code span, and a link to the File its path names. */
const STORED = "Source: [reactions-and-tags.md](#File:docs%2Freactions-and-tags.md) step 5, as a `Create` does.";

describe("shu-tooltip", () => {
	beforeEach(() => {
		newPage();
		// The markdown renderer resolves the description's `#File:` links against the catalog, as a running page's does.
		declareSpec({ types: ["File"] });
	});
	afterEach(() => {
		document.body.innerHTML = "";
	});

	it("shows the slotted element's description as markdown, with its link as the link component and its code span as code", async () => {
		const host = document.body.appendChild(document.createElement("div"));
		render(html`<shu-tooltip .text=${STORED}><button type="button">Press</button></shu-tooltip>`, host);
		await rendererLoaded();
		const tooltip = host.querySelector<ShuTooltip>(SHU_TAG.TOOLTIP);
		if (tooltip === null) throw new Error("the tooltip didn't render");
		await tooltip.updateComplete;
		// The element it describes is slotted into the component, outside the box, so its links can be pressed.
		expect(tooltip.shadowRoot?.querySelector("button")).toBeNull();
		expect(tooltip.textContent).toContain("Press");
		const box = tooltip.shadowRoot?.querySelector(".tooltip-box");
		if (box == null) throw new Error("the tooltip doesn't hold a box for the description");
		expect(box.getAttribute("role")).toBe("tooltip");
		const [markdown] = [...box.querySelectorAll<ShuMarkdown>(SHU_TAG.MARKDOWN)];
		if (markdown === undefined) throw new Error("the tooltip doesn't show the description through <shu-markdown>");
		await markdown.updateComplete;
		const shown = markdown.shadowRoot?.innerHTML ?? "";
		expect(shown).toContain('<shu-ref kind="entity"');
		expect(shown).toContain("<code>Create</code>");
		expect(markdown.shadowRoot?.textContent).not.toContain("#File:");
		// The description's link is the page's link component, and the anchor it holds takes focus, so a keyboard reaches it.
		const ref = markdown.shadowRoot?.querySelector("shu-ref");
		if (ref == null) throw new Error("the description's link isn't the page's link component");
		const link = ref.shadowRoot?.querySelector("a");
		if (link == null) throw new Error("the link component doesn't hold an anchor, which the keyboard reaches");
		link.focus();
		expect(ref.shadowRoot?.activeElement).toBe(link);
		// The anchor holds a href of its own, in the shadow box rather than the slotted button, so following it doesn't act on the button.
		expect(link.getAttribute("href")).not.toBe("");
		const button = tooltip.querySelector("button");
		if (button == null) throw new Error("the tooltip doesn't hold the slotted button");
		expect(button.contains(link)).toBe(false);
		// With the anchor focused the box is shown: the host is :focus-within, and the component's styles show the box on :focus-within.
		expect(tooltip.matches(":focus-within")).toBe(true);
		expect(ShuTooltip.styles.map((style) => style.cssText).join(" ")).toContain(":host(:focus-within) .tooltip-box");
	});

	it("closes the box once the slotted element is pressed, so the box covers nothing beside a pressed element, and opens it on the next hover", async () => {
		const host = document.body.appendChild(document.createElement("div"));
		render(html`<shu-tooltip .text=${STORED}><button type="button">Press</button></shu-tooltip>`, host);
		const tooltip = host.querySelector<ShuTooltip>(SHU_TAG.TOOLTIP);
		const button = tooltip?.querySelector("button");
		if (tooltip == null || button == null) throw new Error("the tooltip doesn't hold the slotted button");
		await tooltip.updateComplete;
		button.click();
		await tooltip.updateComplete;
		expect(tooltip.hasAttribute("dismissed")).toBe(true);
		tooltip.dispatchEvent(new Event("pointerenter"));
		await tooltip.updateComplete;
		expect(tooltip.hasAttribute("dismissed")).toBe(false);
		expect(ShuTooltip.styles.map((style) => style.cssText).join(" ")).toContain(":host([dismissed]) .tooltip-box");
	});
});
