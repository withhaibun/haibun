// @vitest-environment jsdom
/** A wait names what it waits for, draws the loads of its view's read and those they waited for, and states how long it has lasted. */
import { html, render } from "lit";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as z from "zod";
import { DELEGATIONS_READ_METHOD } from "@haibun/core/lib/domains/authority-types.js";
import { SHOW_STEP_DEFINITIONS_METHOD } from "@haibun/core/lib/step-discovery.js";
import { SHU_TAG } from "../../domains/elements.js";
import { movedPageClock, newPage, setupShuTest, type TManualClock, type TShuTestHandle } from "../../test/setup.js";
import { conduit } from "../controllers/conduit-controller.js";
import { reads } from "../domains/links.js";
import { stageSaid } from "../derivations/stages.js";
import { STAGE_STATUS, type TStage } from "../domains/stage.js";
import { waitingTpl } from "./empty-state.js";
import { FIGURE_AFTER_MS } from "../controllers/wait-controller.js";
import type { ShuWaiting } from "./shu-waiting.js";

const READS = "Pool-showLanes";
const [WORDS, LANES] = ["Reading the lanes of <a@b>…", new Promise<never>(() => undefined)];

describe("<shu-waiting>", () => {
	let time: TManualClock;
	let handle: TShuTestHandle;
	beforeEach(() => {
		newPage();
		time = movedPageClock();
		handle = setupShuTest({ dispatch: (method) => (method === READS ? LANES : {}) });
	});
	afterEach(() => handle.teardown());

	const read = (method: string, signal?: AbortSignal) => conduit().follow(reads(method), "a test's read", z.unknown(), signal);
	const wait = async (reading?: AbortSignal): Promise<ShuWaiting> => {
		const at = document.body.appendChild(document.createElement("div"));
		render(waitingTpl(html`${WORDS}`, reading), at);
		const waiting = at.querySelector<ShuWaiting>(SHU_TAG.WAITING);
		if (waiting === null) throw new Error("the wait draws no <shu-waiting>");
		await waiting.updateComplete;
		return waiting;
	};
	const after = async (waiting: ShuWaiting, ms: number): Promise<void> => {
		time.advance(ms);
		await waiting.updateComplete;
	};
	const marks = (waiting: ShuWaiting): string[] => [...(waiting.shadowRoot?.querySelectorAll("title") ?? [])].map(({ textContent }) => textContent);
	const said = (what: string, status: TStage["status"]): string => stageSaid({ what, status, after: [] });

	it("states its words at once as text, and its figure once it has lasted", async () => {
		const waiting = await wait();
		expect(waiting.textContent).toBe(WORDS);
		expect(waiting.children).toHaveLength(0);
		expect(waiting.shadowRoot?.querySelector("svg")).toBeNull();
		await after(waiting, FIGURE_AFTER_MS);
		expect(marks(waiting)).toEqual([said(WORDS, STAGE_STATUS.running)]);
	});

	it("draws the loads of its view's read after those that every read waits for, each with where it is", async () => {
		await read(DELEGATIONS_READ_METHOD);
		await read(SHOW_STEP_DEFINITIONS_METHOD);
		const { signal } = new AbortController();
		void read(READS, signal);
		void read(READS, new AbortController().signal);
		const waiting = await wait(signal);
		await after(waiting, FIGURE_AFTER_MS);
		expect(marks(waiting)).toEqual([
			said(DELEGATIONS_READ_METHOD, STAGE_STATUS.completed),
			said(SHOW_STEP_DEFINITIONS_METHOD, STAGE_STATUS.completed),
			said(READS, STAGE_STATUS.running),
		]);
		expect(waiting.shadowRoot?.querySelectorAll("line"), "a line from each to what waited for it").toHaveLength(2);
	});

	it("states how long it has lasted from its first second", async () => {
		const waiting = await wait();
		const waited = () => waiting.shadowRoot?.querySelector(".waited")?.textContent;
		await after(waiting, 900);
		expect(waited()).toBeUndefined();
		await after(waiting, 2500);
		expect(waited()).toBe("3s");
	});

	it("moves nothing by itself", async () => {
		const waiting = await wait();
		await after(waiting, FIGURE_AFTER_MS);
		const styles = [...(waiting.shadowRoot?.adoptedStyleSheets ?? [])].flatMap(({ cssRules }) => [...cssRules].map(({ cssText }) => cssText)).join("\n");
		expect(styles).not.toMatch(/@keyframes|animation: (?!none)/);
	});
});
