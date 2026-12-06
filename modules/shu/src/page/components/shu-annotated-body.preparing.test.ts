// @vitest-environment jsdom
/**
 * Rendering a body inline blocks the thread, markdown, sanitizing, and anchoring all run synchronously, and lit paints
 * only once they return. A large body therefore renders behind a "preparing" indicator painted a frame earlier, in place
 * of the blank view a reader would otherwise sit in front of; a small body renders inline without an indicator to flash.
 *
 * jsdom doesn't do layout, so this covers the lifecycle (what is shown, what is deferred, what is cancelled), not the
 * placement of highlights or cards: those need a real browser and are covered by the e2e suites.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { ShuAnnotatedBody } from "./shu-annotated-body.js";
import { provideLayout } from "../../test/jsdom-layout.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";

const HEAVY = "a passage of prose. ".repeat(1200); // over the size that shows the indicator
/** Past both deferred frames. The timers are the test's own, so a frame runs when the test advances to it. */
const frames = (): void => {
	vi.advanceTimersByTime(80);
};

const preparing = (el: ShuAnnotatedBody): boolean => !!el.querySelector(targetSelector(SHU_TARGETS["annotation-preparing"]));
const rendered = (el: ShuAnnotatedBody): string => el.querySelector(targetSelector(SHU_TARGETS["annotated-content"]))?.textContent ?? "";

const mount = (content: string): ShuAnnotatedBody => {
	const el = new ShuAnnotatedBody();
	el.content = content;
	el.mediaType = "text/plain";
	el.sourceId = "f1";
	el.sourceLabel = "File";
	document.body.appendChild(el);
	return el;
};

describe("shu-annotated-body preparing indicator", () => {
	let el: ShuAnnotatedBody | undefined;
	beforeEach(() => {
		provideLayout();
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"] });
	});
	// The text annotator's destroy() leaves its debounced redraws pending, so they run here, while the document they draw in exists.
	afterEach(() => {
		el?.remove();
		el = undefined;
		vi.runAllTimers();
		vi.useRealTimers();
	});

	it("scrolls its content in a region of its own whose native scrollbar is hidden, so its rail is the one scroll control", async () => {
		el = mount("Anyone up for hiking this weekend?");
		await el.updateComplete;
		const styles = el.querySelector("style")?.textContent;
		expect(styles).toMatch(/\.annotated-scroll \{[^}]*overflow-y: auto; scrollbar-width: none;/);
		expect(styles).toMatch(/\.annotated-scroll::-webkit-scrollbar \{ width: 0; height: 0; \}/);
		expect(el.querySelector(".annotated-scroll")).not.toBeNull();
	});

	it("renders a small body inline at once, without an indicator to flash", async () => {
		el = mount("Anyone up for hiking this weekend?");
		await el.updateComplete;
		expect(preparing(el)).toBe(false);
		expect(rendered(el)).toContain("hiking this weekend");
	});

	it("shows the indicator in place of a blank view while a large body is still to render", async () => {
		el = mount(HEAVY);
		await el.updateComplete;
		expect(preparing(el)).toBe(true);
		expect(rendered(el)).toBe(""); // deferred: the blocking render has not run yet, so the indicator is what shows
	});

	it("replaces the indicator with the body once the deferred render runs", async () => {
		el = mount(HEAVY);
		await el.updateComplete;
		frames();
		await el.updateComplete;
		expect(preparing(el)).toBe(false);
		expect(rendered(el)).toContain("a passage of prose");
	});

	it("cancels the deferred render when the body is taken off the page before it runs", async () => {
		el = mount(HEAVY);
		await el.updateComplete;
		const content = el.querySelector(targetSelector(SHU_TARGETS["annotated-content"]));
		el.remove();
		frames();
		expect(content?.textContent).toBe(""); // never mounted onto content the reader is no longer looking at
	});
});
