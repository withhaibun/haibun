// @vitest-environment jsdom
/** A wait draws what it waits for in the centre of a graph of its loads, each by where it is, and states how long it has lasted. */
import { html, render } from "lit";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as z from "zod";
import { DELEGATIONS_READ_METHOD } from "@haibun/core/lib/domains/authority-types.js";
import { SHOW_STEP_DEFINITIONS_METHOD } from "@haibun/core/lib/step-discovery.js";
import { StepMethodSchema } from "@haibun/core/lib/steps/domains/step-method.js";
import { SHU_TAG } from "../../domains/elements.js";
import { movedPageClock, newPage, setupShuTest, type TManualClock, type TShuTestHandle } from "../../test/setup.js";
import { conduit } from "../controllers/conduit-controller.js";
import { reads } from "../domains/links.js";
import { stageSaid } from "../derivations/stages.js";
import { LOAD_SAID, STAGE_STATUS, type TStage } from "../domains/stage.js";
import { waitingTpl } from "./empty-state.js";
import { refHref } from "./ref-navigation.js";
import type { ShuWaiting } from "./shu-waiting.js";

const READS = "Pool-showLanes";
/** The words in which a call states why it is made, which its stage states. */
const WHY = "the lanes of the pool";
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

	const read = (method: string, signal?: AbortSignal) => conduit().follow(reads(method), WHY, z.unknown(), signal);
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
	const names = (waiting: ShuWaiting): string[] => [...(waiting.shadowRoot?.querySelectorAll(".stage-name") ?? [])].map(({ textContent }) => textContent);
	const said = (what: string, status: TStage["status"]): string => stageSaid({ what, status, after: [] });
	const needed = (permissions: TStage["status"], steps: TStage["status"]) => [said(LOAD_SAID.permissions, permissions), said(LOAD_SAID.steps, steps)];

	it("states its words as text, and draws it alone while the page makes no load for it", async () => {
		const waiting = await wait();
		expect(waiting.textContent).toBe(WORDS);
		expect(waiting.children).toHaveLength(0);
		expect(marks(waiting)).toEqual([]);
	});

	it("draws what it waits for between the loads that every read needs, done, and its view's own read, which links its step, and no load of another view", async () => {
		await read(DELEGATIONS_READ_METHOD);
		await read(SHOW_STEP_DEFINITIONS_METHOD);
		const { signal } = new AbortController();
		void read(READS, signal);
		void read(READS, new AbortController().signal);
		const waiting = await wait(signal);
		expect(marks(waiting)).toEqual([...needed(STAGE_STATUS.completed, STAGE_STATUS.completed), said(WHY, STAGE_STATUS.running)]);
		expect(names(waiting), "a load that is done keeps its mark alone").toEqual(["showLanes"]);
		expect(waiting.shadowRoot?.querySelector(".branch a")?.getAttribute("href")).toBe(refHref({ kind: "step", target: { method: StepMethodSchema.parse(READS) } }));
		const parts = [...(waiting.shadowRoot?.querySelector(".figure")?.children ?? [])].map(({ className }) => className);
		expect(parts, "what it waits for is in the centre").toEqual(["needs", "focus", "branch"]);
	});

	it("names the load that every read waits for in words while it is under way, and not by its step", async () => {
		held = true;
		void read(DELEGATIONS_READ_METHOD);
		const waiting = await wait();
		expect(names(waiting)).toEqual([LOAD_SAID.permissions, LOAD_SAID.steps]);
		expect(marks(waiting)).toEqual(needed(STAGE_STATUS.running, STAGE_STATUS.pending));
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
