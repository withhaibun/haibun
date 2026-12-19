// @vitest-environment jsdom
// The views of a run, over the records it wrote. A run is in the graph: a step is one record carrying how it went, and
// what it logged and produced point back at it. So a step is one row rather than a start paired with an end, and a
// heading is the step that declared the feature or the scenario.
import { declareGraphSpec } from "../../test/catalog-fixture.js";
import { ServerUnreachable } from "@haibun/core/lib/rpc-wire.js";
import { describe, it, expect, beforeEach, afterEach, onTestFinished } from "vitest";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { ShuMonitorColumn } from "./shu-monitor-column.js";
import { ShuDocumentColumn } from "./shu-document-column.js";
import type { ShuArtifactFrame } from "./shu-artifact-frame.js";
import { FORGET_CACHED_LABEL, type ShuRefusal } from "./shu-refusal.js";
import { recordTimeRefusal } from "../client-cache/derivations/actuality-rows.js";
import { FORGET_CACHED } from "../domains/refusal.js";
import { WINDOW_CHANGED, ShuVirtualColumn } from "./shu-virtual-column.js";
import { SCROLL_TO_INDEX } from "./shu-scrollbar.js";
import type { WindowedSource } from "../derivations/windowed-source.js";
import { html } from "lit";
import { timeCursor } from "../controllers/page-cell-controller.js";
import { setupShuTest, storeFields, type TShuTestHandle } from "../../test/setup.js";
import { PAGE_SETTING_KEY } from "../domains/settings.js";
import { ACTUALITY_RELS, actualityStore, cachedGraphOver } from "../client-cache/actuality-store.test-fake.js";
import { SHU_TAG } from "../../domains/elements.js";
import { SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { LOG_MESSAGE_LABEL } from "@haibun/core/lib/domains/log-message.js";
import { RUN_ARTIFACT_LABEL } from "@haibun/core/lib/domains/run-artifact.js";
import { installGraph } from "../client-cache/controllers/device-controller.js";

import { pagePreferences } from "../root.js";
import { ICON_LOG_INFO, ICON_LOG_WARN, ICON_STEP_COMPLETED } from "@haibun/core/lib/domains/protocol.js";
import { endPage } from "../adapters/page-held.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";

const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 30));
const iso = (n: number): string => new Date(n).toISOString();

/** A step actuality recorded: what it requested, what it called, how it went, and when. */
const stepRecord = (i: number, over: Record<string, unknown> = {}): Record<string, unknown> => ({
	id: `0.${i}`,
	stepText: `step ${i}`,
	called: "TestStepper.aStep",
	actionStatus: "passed",
	accessLevel: "private",
	ranVia: "local",
	level: "info",
	generatedAtTime: iso(i),
	endedAtTime: iso(i),
	...over,
});

/** Something a step produced: what it is, where it is, and the step that produced it. */
const producedRecord = (i: number, over: Record<string, unknown> = {}): Record<string, unknown> => ({
	id: `0.${i}@0`,
	isPartOf: `0.${i}`,
	artifactType: "image",
	featureRelativePath: `./image/event-0.${i}.png`,
	path: `/tmp/image/event-0.${i}.png`,
	mediaType: "image/png",
	level: "info",
	generatedAtTime: iso(i),
	...over,
});

/** Actuality in the graph, without a server to call: the views read the records. */
/** A step record opens in the step detail, as core's SeqPath domain declares. */
const SEQ_PATH_OPENS = { [SEQ_PATH_LABEL]: { component: SHU_TAG.STEP_DETAIL } };

async function anActuality(records: Array<Record<string, unknown>>, said: Array<Record<string, unknown>> = [], produced: Array<Record<string, unknown>> = []): Promise<void> {
	const store = actualityStore();
	for (const record of records) await store.merge({ accessLevel: Access.private, "@type": SEQ_PATH_LABEL, ...record });
	for (const record of said) await store.merge({ accessLevel: Access.private, "@type": LOG_MESSAGE_LABEL, ...record });
	for (const record of produced) await store.merge({ accessLevel: Access.private, "@type": RUN_ARTIFACT_LABEL, ...record });
	installGraph(cachedGraphOver(store));
	declareGraphSpec({ types: [SEQ_PATH_LABEL, LOG_MESSAGE_LABEL, RUN_ARTIFACT_LABEL], rels: ACTUALITY_RELS, ui: SEQ_PATH_OPENS });
}

describe("the views of a run, over the records it wrote", () => {
	let handle: TShuTestHandle;
	beforeEach(async () => {
		endPage();
		// What a reader chose of a view is remembered across reloads, so each case starts from a view that a reader hasn't set.
		pagePreferences().forget(SHU_TAG.MONITOR_COLUMN, "");
		handle = setupShuTest({
			dispatch: () => {
				throw new ServerUnreachable("/rpc", new Error("the views read actuality's records, not a server"));
			},
		});
		await anActuality([stepRecord(1), stepRecord(2)]);
	});
	afterEach(() => handle.teardown());

	const open = async <T extends HTMLElement>(View: new () => T): Promise<T> => {
		const view = document.body.appendChild(new View());
		await flush();
		await flush();
		return view;
	};

	it("shows a record this device holds whose time doesn't read as an instant as a refusal whose remedy deletes the device's cache", async () => {
		await anActuality([stepRecord(1, { generatedAtTime: "not an instant" })]);
		const mon = await open(ShuMonitorColumn);
		const shown = mon.shadowRoot?.querySelector<ShuRefusal>(SHU_TAG.REFUSAL);
		expect(shown?.refusal?.remedy, "the refusal carries the remedy that deletes the cache").toEqual({ do: FORGET_CACHED });
		expect(shown?.refusal?.error).toBe(recordTimeRefusal("0.1", "not an instant"));
		await shown?.updateComplete;
		expect(shown?.shadowRoot?.querySelector("button")?.textContent, "and shows the remedy as its control").toBe(FORGET_CACHED_LABEL);
	});

	it("shows what a step produced on that step's own row, rather than as a row of its own", async () => {
		// The shot was taken by a step of the machinery, under the step a reader is reading. A record names its run, which
		// is how a row determines its own place in it.
		const RUN = "1700000000000-1";
		await anActuality(
			[stepRecord(1, { id: `${RUN}.0.1` }), stepRecord(2, { id: `${RUN}.0.1.-1`, isPartOf: `${RUN}.0.1`, stepText: "take a screenshot", level: "trace" })],
			[],
			[producedRecord(1, { id: `${RUN}.0.1.-1@0`, isPartOf: `${RUN}.0.1.-1` })],
		);
		const mon = await open(ShuMonitorColumn);
		expect(
			mon.rows.map((row) => row.step),
			"actuality's steps, without a row for what one of them produced",
		).toEqual(["step 1"]);
		const shown = itemAt(mon.rows, 0).produced ?? [];
		expect(
			shown.map((one) => one.what),
			"the step a reader sees shows the shot taken during it",
		).toEqual(["image ./image/event-0.1.png"]);
	});

	it("shows the steps run to carry other steps out when a reader asks for them, each naming the step that established it", async () => {
		const RUN = "1700000000000-1";
		await anActuality([stepRecord(1, { id: `${RUN}.0.1` }), stepRecord(2, { id: `${RUN}.0.1.-1`, isPartOf: `${RUN}.0.1`, stepText: "take a screenshot", level: "trace" })]);
		const mon = await open(ShuMonitorColumn);
		expect(
			mon.rows.map((row) => row.step),
			"a reader reading what the feature did is not shown the machinery",
		).toEqual(["step 1"]);
		const asked = mon.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["monitor-substeps"])) as HTMLInputElement;
		asked.checked = true;
		asked.dispatchEvent(new Event("change"));
		await flush();
		await flush();
		expect(
			mon.rows.map((row) => row.step),
			"and a reader asking for it is",
		).toEqual(["step 1", "take a screenshot"]);
		expect(itemAt(mon.rows, 1).partOf, "the substep's row names the step it was run to carry out").toEqual([0, 1]);
		expect(itemAt(mon.rows, 0).partOf, "a step of the feature doesn't name one").toBeUndefined();
		expect(mon.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["monitor-established-by"])), "which a reader reads that step from").toBeTruthy();
	});

	it("carries one glyph per row: how a step went, and the level a message reports at", async () => {
		await anActuality(
			[stepRecord(1), stepRecord(2, { actionStatus: "failed" })],
			[{ id: "0.1@0", isPartOf: "0.1", message: "something to note", level: "warn", generatedAtTime: iso(1) }],
		);
		const mon = await open(ShuMonitorColumn);
		const glyphs = new Map(mon.rows.map((row) => [row.step || row.message, row.icon]));
		expect(glyphs.get("step 1"), "a step that passed").toBe(ICON_STEP_COMPLETED);
		expect(glyphs.get("step 2"), "a step that failed shows it rather than repeating the level every step reports at").not.toBe(ICON_LOG_INFO);
		expect(glyphs.get("something to note"), "a message carries the level it reports at").toBe(ICON_LOG_WARN);
		expect(
			mon.rows.every((row) => !row.message.startsWith(row.icon)),
			"and the row does not show it twice",
		).toBe(true);
	});

	it("shows a step as one row, which is what its record is", async () => {
		const mon = await open(ShuMonitorColumn);
		expect(mon.rows.map((r) => r.step)).toEqual(["step 1", "step 2"]);
	});

	it("states on the row where the step ran and how it went, rather than pairing it with a separate account of the same act", async () => {
		const mon = await open(ShuMonitorColumn);
		expect(mon.rows[0]).toMatchObject({ status: "passed", line: expect.objectContaining({ dispatch: { via: "local" } }) });
	});

	it("shows what a step logged as its own row, under the step it was logged during", async () => {
		await anActuality([stepRecord(1)], [{ id: "0.1@said", message: "it said this", level: "warn", generatedAtTime: iso(1), isPartOf: "0.1" }]);
		const mon = await open(ShuMonitorColumn);
		expect(mon.rows.map((r) => r.message)).toContain("it said this");
	});

	it("does not show a reader the traffic of whoever is reading actuality", async () => {
		await anActuality([stepRecord(1), stepRecord(2, { stepText: "graph query", called: "MonitorStepper.graphQuery", level: "trace" })]);
		const mon = await open(ShuMonitorColumn);
		expect(
			mon.rows.map((r) => r.step),
			"a call made into the instance reports under actuality's own steps",
		).toEqual(["step 1"]);
	});

	it("places the cursor at a row's instant, and at the newest row places it at the live edge so every view follows again", async () => {
		const mon = await open(ShuMonitorColumn);
		const times = Array.from(mon.shadowRoot?.querySelectorAll(".time-group") ?? []) as HTMLElement[];
		expect(times.length).toBe(2);
		timeCursor.set(999);
		itemAt(times, 0).click();
		expect(timeCursor.get(), "the first row: its instant").toBe(1);
		itemAt(times, 1).click();
		expect(timeCursor.get(), "the newest row: the live edge").toBeNull();
	});

	it("renders actuality as blocks, and an update about something else re-renders the same ones", async () => {
		const doc = await open(ShuDocumentColumn);
		const count = () => doc.shadowRoot?.querySelectorAll(".doc-row").length ?? 0;
		const before = count();
		expect(before).toBeGreaterThan(0);
		doc.requestUpdate();
		await flush();
		expect(count()).toBe(before);
	});

	it("scrubs to a document row's own instant, and to the live edge at the newest", async () => {
		const doc = await open(ShuDocumentColumn);
		const rows = (Array.from(doc.shadowRoot?.querySelectorAll(".doc-row[data-raw-time]") ?? []) as HTMLElement[]).sort(
			(a, b) => parseFloat(a.getAttribute("data-raw-time") ?? "0") - parseFloat(b.getAttribute("data-raw-time") ?? "0"),
		);
		expect(rows.length).toBeGreaterThan(1);
		timeCursor.set(123);
		itemAt(rows, rows.length - 1).click();
		expect(timeCursor.get(), "the newest row: the live edge").toBeNull();
		itemAt(rows, 0).click();
		expect(timeCursor.get(), "an earlier row: its own instant").toBe(1);
	});

	it("declares its moments as column items, and scrubs to a focused moment by Enter as a press does", async () => {
		const doc = await open(ShuDocumentColumn);
		const moments = doc.items();
		expect(moments.length).toBeGreaterThan(1);
		expect(
			moments.every((moment) => moment.tabIndex === -1),
			"a moment is reached through the column's one tab stop",
		).toBe(true);
		timeCursor.set(123);
		itemAt(moments, 0).dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }));
		expect(timeCursor.get(), "Enter scrubs to the moment's instant").not.toBe(123);
	});

	it("titles a feature and a scenario by the step that declared them", async () => {
		await anActuality([
			stepRecord(1, { id: "0.1", stepText: "Feature: A run to read", called: "Haibun.feature" }),
			stepRecord(2, { id: "0.2", stepText: "Scenario: Something happens", called: "Haibun.scenario" }),
			stepRecord(3, { id: "0.3", stepText: "A step of it" }),
		]);
		const doc = await open(ShuDocumentColumn);
		const headings = Array.from(doc.shadowRoot?.querySelectorAll(".header-block") ?? []).map((h) => h.textContent.trim());
		expect(headings.some((h) => h.includes("A run to read"))).toBe(true);
		expect(headings.some((h) => h.includes("Something happens"))).toBe(true);
	});

	it("records the step that showed a view, and doesn't open a copy of that view in the manual", async () => {
		await anActuality([stepRecord(1), stepRecord(2, { stepText: "show the graph", called: "TestStepper.showGraph", showed: "test-view" })]);
		declareGraphSpec({ types: [SEQ_PATH_LABEL], rels: ACTUALITY_RELS, ui: { ...SEQ_PATH_OPENS, "test-view": { component: "test-view-element" } } });
		const doc = await open(ShuDocumentColumn);
		expect(doc.shadowRoot?.textContent).toContain("show the graph");
		expect(doc.shadowRoot?.querySelector("shu-product-view"), "a manual records what a step showed; what that view looked like is actuality's own screenshot").toBeNull();
	});

	it("captions an expanded screenshot with the text of the step that produced it, when that step's row is on the previous page", async () => {
		// The step's hidden substep produces one screenshot and the step itself produces another, after a page of steps, so
		// both frames are at the start of the next page.
		const PAGE = 50;
		storeFields(SHU_TAG.WINDOW_SIZE, PAGE_SETTING_KEY, { rows: String(PAGE) });
		onTestFinished(() => pagePreferences().forget(SHU_TAG.WINDOW_SIZE, PAGE_SETTING_KEY));
		const RUN = "1700000000000-1";
		const shooter = `${RUN}.0.${PAGE}`;
		const steps = Array.from({ length: PAGE }, (_, i) => stepRecord(i + 1, { id: `${RUN}.0.${i + 1}` }));
		itemAt(steps, PAGE - 1).stepText = "take a screenshot";
		await anActuality(
			[...steps, stepRecord(PAGE + 1, { id: `${shooter}.-1`, isPartOf: shooter, stepText: "capture the page", level: "trace" })],
			[],
			[producedRecord(PAGE + 2, { id: `${shooter}.-1@0`, isPartOf: `${shooter}.-1` }), producedRecord(PAGE + 3, { id: `${shooter}@0`, isPartOf: shooter })],
		);
		const doc = await open(ShuDocumentColumn);
		const frames = Array.from(doc.shadowRoot?.querySelectorAll<ShuArtifactFrame>(`${SHU_TAG.ARTIFACT_FRAME}.thumb`) ?? []);
		expect(frames.length, "both screenshots are in the document").toBe(2);
		const captions: Array<string | undefined> = [];
		for (const frame of frames) {
			frame.setFullscreen(true);
			await frame.updateComplete;
			captions.push(frame.shadowRoot?.querySelector(".step-caption")?.textContent);
			frame.setFullscreen(false);
		}
		expect(captions).toEqual(["take a screenshot", "take a screenshot"]);
	});

	it("doesn't show a row when actuality hasn't recorded a step, rather than a false one", async () => {
		await anActuality([]);
		const doc = await open(ShuDocumentColumn);
		expect(doc.shadowRoot?.querySelectorAll(".doc-row").length ?? 0).toBe(0);
	});
});

describe("the virtual column over a paged source", () => {
	// A source that pages actuality in is requested the rows the column shows: every row in the headless fallback (which
	// renders them all), and, as a strip, the rows the rail is dragged to, and the strip reports where its window went.
	type TSpy = WindowedSource<number> & { requested: Array<[number, number]> };
	const spy = (total: number): TSpy => {
		const requested: Array<[number, number]> = [];
		return {
			requested,
			count: () => total,
			rowAt: (i) => i,
			ensureRange: (a, b) => {
				requested.push([a, b]);
				return Promise.resolve();
			},
			subscribe: () => () => undefined,
			markers: () => [],
		};
	};

	it("as a strip that has never shown rows, a following column's rail is placed at the live edge, not at row one", async () => {
		const col = document.createElement("shu-virtual-column") as ShuVirtualColumn;
		col.source = spy(100);
		col.follow = true;
		col.spine = true;
		col.renderRow = (_i, row) => html`<div class="r">${String(row)}</div>`;
		document.body.appendChild(col);
		await col.updateComplete;
		const rail = col.querySelector("shu-scrollbar") as unknown as { window: { first: number; visible: number }; total: number };
		expect(rail.total).toBe(100);
		expect(rail.window, "the last row: where a following column is").toEqual({ first: 99, visible: 1 });
	});

	it("requests from the source for every row it renders in the headless fallback", async () => {
		const src = spy(7);
		const col = document.createElement("shu-virtual-column") as ShuVirtualColumn;
		col.source = src;
		col.renderRow = (_i, row) => html`<div class="r">${String(row)}</div>`;
		document.body.appendChild(col);
		await col.updateComplete;
		expect(src.requested.at(0), "all seven, since all seven are painted").toEqual([0, 7]);
		expect(col.querySelectorAll(".r").length).toBe(7);
	});

	it("as a strip, a rail seek requests the rows the rail was dragged to and reports where its window went", async () => {
		const src = spy(1000);
		const col = document.createElement("shu-virtual-column") as ShuVirtualColumn;
		col.source = src;
		col.spine = true;
		col.renderRow = (_i, row) => html`<div class="r">${String(row)}</div>`;
		const moves: Array<{ first: number; total: number }> = [];
		col.addEventListener(WINDOW_CHANGED, (e) => moves.push((e as CustomEvent<{ first: number; total: number }>).detail));
		document.body.appendChild(col);
		await col.updateComplete;
		src.requested.length = 0;
		col.dispatchEvent(new CustomEvent(SCROLL_TO_INDEX, { detail: { index: 400, by: "press" }, bubbles: true, composed: true }));
		await col.updateComplete;
		expect(src.requested.at(-1)?.[0], "the rows from where the rail was dragged to").toBe(400);
		expect(moves.at(-1), "and the strip reports where its window moved, over all of actuality").toMatchObject({ first: 400, total: 1000 });
	});
});
