/** A strip and its panes for a test of the page's panes: the elements a pane strip drives, without their layout. */
import { SHU_EVENT, SHU_TAG } from "../domains/elements.js";
import type { TPanePlace } from "../page/domains/entry-places.js";
import type { TPaneElement, TStripElement } from "../page/ports.js";

/** What a pane is set to, by the attribute that states it. */
export const PANE_IS = { minimized: "data-minimized", maximized: "data-maximized", docked: "docked", pinned: "pinned", collapsed: "collapsed" } as const;

class TestPane extends HTMLElement implements TPaneElement {
	get docked(): boolean {
		return this.hasAttribute(PANE_IS.docked);
	}
	awaitView(): void {
		/* a test's pane states no wait */
	}
	setMinimized(minimized: boolean): void {
		this.toggleAttribute(PANE_IS.minimized, minimized);
	}
	setMaximized(maximized: boolean): void {
		if (maximized === this.hasAttribute(PANE_IS.maximized)) return;
		this.toggleAttribute(PANE_IS.maximized, maximized);
		this.dispatchEvent(new CustomEvent(SHU_EVENT.COLUMN_MAXIMIZE, { detail: { maximized }, bubbles: true, composed: true }));
	}
	setDocked(docked: boolean): void {
		this.toggleAttribute(PANE_IS.docked, docked);
	}
	setPinned(pinned: boolean): void {
		this.toggleAttribute(PANE_IS.pinned, pinned);
	}
	get place(): TPanePlace {
		return { set: {}, scrolled: {}, focused: false };
	}
	close(): void {
		this.toggleAttribute(PANE_IS.collapsed, this.docked);
	}
}

class TestStrip extends HTMLElement implements TStripElement {
	get panes(): TPaneElement[] {
		return Array.from(this.querySelectorAll<TestPane>(SHU_TAG.COLUMN_PANE));
	}
	addPane(pane: TPaneElement): void {
		this.append(pane);
	}
	removePane(index: number): void {
		const pane = this.panes[index];
		if (pane === undefined) throw new Error(`the test's strip holds ${this.panes.length} panes, so it doesn't remove the pane at ${index}`);
		pane.remove();
	}
	layoutColumns(): void {
		/* a test's strip has no layout */
	}
	updateAccordion(): void {
		/* a test's strip has no layout */
	}
	applyActive(): void {
		/* a test's strip doesn't draw its active pane */
	}
}

const define = (tag: string, element: CustomElementConstructor): void => {
	if (customElements.get(tag) === undefined) customElements.define(tag, element);
};

/** Defines each view in `tags` as an element that shows nothing, for a test of the panes that hold them. */
export function stubViews(...tags: string[]): void {
	for (const tag of tags) define(tag, class extends HTMLElement {});
}

/** Adds a strip without panes to the document. */
export function aStrip(): TStripElement {
	define(SHU_TAG.COLUMN_PANE, TestPane);
	define(SHU_TAG.COLUMN_STRIP, TestStrip);
	return document.body.appendChild(document.createElement(SHU_TAG.COLUMN_STRIP) as TestStrip);
}
