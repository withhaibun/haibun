// @vitest-environment jsdom
/** A wait draws what it waits for in the centre of a graph of its loads, each by where it is, and states how long it has lasted. */
import { html, render } from "lit";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as z from "zod";
import { DELEGATIONS_READ_METHOD } from "@haibun/core/lib/domains/authority-types.js";
import { SHOW_STEP_DEFINITIONS_METHOD } from "@haibun/core/lib/step-discovery.js";
import { StepMethodSchema } from "@haibun/core/lib/steps/domains/step-method.js";
import { REF_DENOTES } from "@haibun/core/lib/domains/references.js";
import { declareSpec } from "../../test/catalog-fixture.js";
import { pageLoads } from "../root.js";
import { SHU_TAG } from "../../domains/elements.js";
import { movedPageClock, newPage, setupShuTest, type TManualClock, type TShuTestHandle } from "../../test/setup.js";
import { conduit } from "../controllers/conduit-controller.js";
import { reads } from "../domains/links.js";
import { stageSaid } from "../derivations/stages.js";
import { LOAD_SAID, STAGE_SAID, STAGE_STATUS, type TStage } from "../domains/stage.js";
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

	it("draws the loads of its view's read, each with a link to its step, and no load of another view or one that is done for every read, where the page can't tell the data it reads", async () => {
		await read(DELEGATIONS_READ_METHOD);
		await read(SHOW_STEP_DEFINITIONS_METHOD);
		const { signal } = new AbortController();
		void read(READS, signal);
		void read(READS, new AbortController().signal);
		const waiting = await wait(signal);
		expect(marks(waiting)).toEqual([said(WHY, STAGE_STATUS.running)]);
		expect(names(waiting)).toEqual(["showLanes"]);
		expect(waiting.shadowRoot?.querySelector(".branch a")?.getAttribute("href")).toBe(refHref({ kind: "step", target: { method: StepMethodSchema.parse(READS) } }));
	});

	it("draws the data its read returns in place of its loads: a mark for each type, which links to it and states where its records are", async () => {
		declareSpec({ types: ["Lane", "Swimmer"], edgeRanges: { Lane: { heldBy: ["Swimmer"] } } });
		const { signal } = new AbortController();
		pageLoads().reads(signal, ["Lane", "Swimmer"]);
		void read(READS, signal);
		const waiting = await wait(signal);
		const links = [...(waiting.shadowRoot?.querySelectorAll(".read a") ?? [])];
		expect(links.map((link) => link.getAttribute("aria-label")).sort()).toEqual(["Lane", "Swimmer"].map((label) => `${label}: ${STAGE_SAID[STAGE_STATUS.running]}`));
		expect(links.map((link) => link.getAttribute("href")).sort()).toEqual(["Lane", "Swimmer"].map((domain) => refHref({ kind: REF_DENOTES.type, target: { domain } })).sort());
		expect([waiting.shadowRoot?.querySelectorAll(".read line").length, marks(waiting)]).toEqual([1, []]);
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
