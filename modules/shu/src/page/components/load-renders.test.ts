// @vitest-environment jsdom
/**
 * Every view draws a read through `loadTpl`, or its refusal alone through `loadRefusalTpl`, so each view states the same of a wait, of a refusal,
 * and of a read again that was refused: a reader is told that what the view still shows is what an earlier read returned, and why.
 */
import { PAGE_AGAIN } from "../domains/refusal.js";
import { html, LitElement, render, type TemplateResult } from "lit";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SHU_TAG } from "../../domains/elements.js";
import { newPage } from "../../test/setup.js";
import { LoadController } from "../controllers/load-controller.js";
import type { TCallOutcome } from "../pipelines/call-step.js";
import { loadRefusalTpl, loadTpl, READ_EARLIER } from "./load-renders.js";

class TestReadingHost extends LitElement {}
if (!customElements.get("test-reading-host")) customElements.define("test-reading-host", TestReadingHost);

const [READING, RETURNED, REFUSED] = ["Reading the notes", "two notes", "the site refuses the notes"];

describe("what a view draws of a read", () => {
	/** What the next read returns, which a case sets. */
	let outcome: Promise<TCallOutcome<string>>;
	let load: LoadController<string>;
	/** Returns the text and the refusals `drawn` shows, in the order a reader meets them. */
	const shown = (drawn: TemplateResult | unknown): string => {
		const root = document.createElement("div");
		render(drawn, root);
		for (const refusal of root.querySelectorAll<HTMLElement & { refusal: { error: string } }>(SHU_TAG.REFUSAL)) refusal.replaceWith(refusal.refusal.error);
		return root.textContent.replace(/\s+/g, " ").trim();
	};
	const drawn = () => [shown(loadTpl(load, html`${READING}`, (page) => html`<p>${page}</p>`)), shown(loadRefusalTpl(load))];

	beforeEach(() => {
		newPage();
		load = new LoadController(new TestReadingHost(), () => outcome);
	});
	afterEach(() => load.stop());

	it("states what it reads while the read is under way, what the read returned, and a refusal in its place", async () => {
		const reading = Promise.withResolvers<TCallOutcome<string>>();
		outcome = reading.promise;
		const read = load.run();
		expect(drawn()).toEqual([`${READING}…`, ""]);
		reading.resolve({ ok: true, value: RETURNED });
		await read;
		expect(drawn()).toEqual([RETURNED, ""]);
		outcome = Promise.resolve({ ok: false, refusal: { error: REFUSED, remedy: PAGE_AGAIN } });
		await load.run();
		expect(drawn()).toEqual([REFUSED, REFUSED]);
	});

	it("states a refused read again above what an earlier read returned, until a read again completes", async () => {
		outcome = Promise.resolve({ ok: true, value: RETURNED });
		await load.run();
		outcome = Promise.resolve({ ok: false, refusal: { error: REFUSED, remedy: PAGE_AGAIN } });
		await load.refresh();
		expect(drawn()).toEqual([`${READ_EARLIER} ${REFUSED}${RETURNED}`, `${READ_EARLIER} ${REFUSED}`]);
		outcome = Promise.resolve({ ok: true, value: RETURNED });
		await load.refresh();
		expect(drawn()).toEqual([RETURNED, ""]);
	});
});
