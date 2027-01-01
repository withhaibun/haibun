// @vitest-environment jsdom
/** A wait names what it waits for, draws by name the loads it still waits for, and states how long it has lasted. */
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
import { LOAD_SAID, STAGE_STATUS, type TStage } from "../domains/stage.js";
import { waitingTpl } from "./empty-state.js";
import type { ShuWaiting } from "./shu-waiting.js";

const READS = "Pool-showLanes";
const [WORDS, LANES] = ["Reading the lanes of <a@b>…", new Promise<never>(() => undefined)];

describe("<shu-waiting>", () => {
	let time: TManualClock;
	let handle: TShuTestHandle;
	/** Whether the read of the permissions stays under way. */
	let held = false;
	beforeEach(() => {
		held = false;
		newPage();
		time = movedPageClock();
		handle = setupShuTest({ dispatch: (method) => (method === READS || (held && method === DELEGATIONS_READ_METHOD) ? LANES : {}) });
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
	const names = (waiting: ShuWaiting): string[] => [...(waiting.shadowRoot?.querySelectorAll("text") ?? [])].map(({ textContent }) => textContent);
	const said = (what: string, status: TStage["status"]): string => stageSaid({ what, status, after: [] });

	it("states its words as text, and draws no figure while the page makes no load for it", async () => {
		const waiting = await wait();
		expect(waiting.textContent).toBe(WORDS);
		expect(waiting.children).toHaveLength(0);
		expect(marks(waiting)).toEqual([]);
	});

	it("draws the load of its view's read once those that every read waits for are done, by its name, and no load of another view", async () => {
		await read(DELEGATIONS_READ_METHOD);
		await read(SHOW_STEP_DEFINITIONS_METHOD);
		const { signal } = new AbortController();
		void read(READS, signal);
		void read(READS, new AbortController().signal);
		const waiting = await wait(signal);
		expect(marks(waiting)).toEqual([said(READS, STAGE_STATUS.running)]);
		expect(names(waiting)).toEqual([READS]);
	});

	it("names the load that every read waits for in words while it is under way, and not by its step", async () => {
		held = true;
		void read(DELEGATIONS_READ_METHOD);
		const waiting = await wait();
		expect(names(waiting)).toEqual([LOAD_SAID.permissions]);
		expect(waiting.shadowRoot?.textContent).not.toContain(DELEGATIONS_READ_METHOD);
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
		const styles = [...(waiting.shadowRoot?.adoptedStyleSheets ?? [])].flatMap(({ cssRules }) => [...cssRules].map(({ cssText }) => cssText)).join("\n");
		expect(styles).not.toMatch(/@keyframes|animation: (?!none)/);
	});
});
