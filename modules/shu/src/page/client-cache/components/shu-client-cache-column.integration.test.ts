// @vitest-environment jsdom
// The client cache view is THE reading of what the page holds of an actuality: each source's extent, the rows it holds and the
// cursor's row in it, the live stream by level, and the actualities this device holds; every value under its own test
// id, so a feature reads what the page holds from here with the generic steps. It doesn't make a source of its own.
import { declareGraphSpec, declareRegistry, GRAPH_READ_STEPS } from "../../../test/catalog-fixture.js";
import { buildConcernCatalog } from "@haibun/core/lib/domains/hypermedia.js";
import { mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import { ServerUnreachable } from "@haibun/core/lib/rpc-wire.js";
import "fake-indexeddb/auto";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { SEQ_PATH_LABEL, Access } from "@haibun/core/lib/domains/resources.js";
import { actualityOf } from "@haibun/core/lib/seq-path.js";
import { EVENT_TYPE } from "@haibun/core/lib/domains/protocol.js";
import {
	ShuClientCacheColumn,
	CURSOR_LIVE_EDGE,
	DELETE_CONFIRM,
	NO_ACTUALITY_STORED,
	NO_EVENT_SINCE_OPENED,
	NO_VIEW_READ_YET,
	SINCE_VIEW_OPENED,
	THE_HELD_ACTUALITIES,
	actualityRecordsSaid,
	actualityRef,
	deleteFailedSaid,
} from "./shu-client-cache-column.js";
import { readAgainSaid } from "../../components/shu-refusal.js";
import "../../components/shu-monitor-column.js";
import { CLIENT_CACHE_SECTION, SHU_TAG } from "../../../domains/elements.js";
import { clearStoredFields, setupShuTest, stepsShown, type TShuTestHandle } from "../../../test/setup.js";
import { pagePreferences } from "../../root.js";
import { ACTUALITY_DOMAIN_DEFINITIONS, ACTUALITY_RELS, actualityStore, cachedGraphOver } from "../actuality-store.test-fake.js";
import { timeCursor } from "../../controllers/page-cell-controller.js";
import { currentActualityFeature, deviceGraph, installGraph } from "../controllers/device-controller.js";
import { servedDatabase } from "../root.js";
import { GRAPH_BOUND } from "../ports.js";
import { graphActualitySource } from "../controllers/actuality-controller.js";
import { endPage } from "../../adapters/page-held.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";
import { SHU_TARGETS } from "../../../domains/concern-targets.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";

/** Where a case sets it, the error that fails the device's deletion of an actuality. */
const deletion = vi.hoisted((): { fails: Error | undefined } => ({ fails: undefined }));
/** How often the view has read what the device holds, which a read again of the device raises by one. */
const deviceReads = vi.hoisted((): { count: number } => ({ count: 0 }));
vi.mock("../controllers/held-actualities-controller.js", async (importOriginal) => {
	const original = await importOriginal<typeof import("../controllers/held-actualities-controller.js")>();
	return {
		...original,
		deleteActuality: (held: Parameters<typeof original.deleteActuality>[0]) => (deletion.fails === undefined ? original.deleteActuality(held) : Promise.reject(deletion.fails)),
		actualitiesHeld: () => {
			deviceReads.count++;
			return original.actualitiesHeld();
		},
	};
});

const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 30));
/** Long enough for what the device holds to have been read again after a change. */
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 600));
const iso = (n: number): string => new Date(n).toISOString();
const RUN = "1700000000000-1";
const EARLIER = "1600000000000-1";
/** The row of the actuality whose feature is `feature`, or the value or control `part` of the row. */
const actualityTarget = (feature: string, part?: string): string =>
	SHU_TARGETS["client-cache-actuality"](part === undefined ? actualityOf(feature) : `${actualityOf(feature)}-${part}`);

/** A step of an actuality feature, as its record. */
const step = (actualityFeature: string, i: number, over: Record<string, unknown> = {}): Record<string, unknown> => ({
	id: `${actualityFeature}.0.${i}`,
	stepText: `step ${i}`,
	called: "TestStepper.aStep",
	actionStatus: "passed",
	accessLevel: "private",
	level: "info",
	generatedAtTime: iso(1000 + i),
	...over,
});

describe("the client cache view", () => {
	let handle: TShuTestHandle;
	const STEPS = 70;
	beforeEach(async () => {
		endPage();
		handle = setupShuTest({
			dispatch: () => {
				throw new ServerUnreachable("/rpc", new Error("the views read actuality's records"));
			},
		});
		clearStoredFields(SHU_TAG.CLIENT_CACHE_COLUMN);
		// The actuality feature being recorded, and an earlier actuality's this device still holds, each named by the feature it ran.
		const store = actualityStore();
		await store.merge({
			accessLevel: Access.private,
			"@type": SEQ_PATH_LABEL,
			...step(EARLIER, 0, { stepText: "An earlier actuality", actualityLevel: EVENT_TYPE.feature, generatedAtTime: iso(500) }),
		});
		await store.merge({ accessLevel: Access.private, "@type": SEQ_PATH_LABEL, ...step(RUN, 0, { stepText: "The actuality being recorded", actualityLevel: EVENT_TYPE.feature }) });
		for (let i = 1; i < STEPS; i++) await store.merge({ accessLevel: Access.private, "@type": SEQ_PATH_LABEL, ...step(RUN, i) });
		installGraph(cachedGraphOver(store));
	});
	afterEach(() => {
		handle.teardown();
		timeCursor.set(null);
		document.body.innerHTML = "";
	});

	/** A view reading actuality at info, which is what this view reports on: the source, not whoever opened it. The view
	 *  reads after the page reads actuality's steps. */
	const readingTheActuality = async (): Promise<void> => {
		declareGraphSpec({ types: [SEQ_PATH_LABEL], rels: ACTUALITY_RELS });
		await graphActualitySource("info", false).ready();
		await flush();
	};

	const open = async (): Promise<ShuClientCacheColumn> => {
		const view = document.body.appendChild(new ShuClientCacheColumn());
		await flush();
		return view;
	};
	const value = (view: ShuClientCacheColumn, id: string): string | undefined => (view.shadowRoot as ShadowRoot).querySelector(targetSelector(id))?.textContent.trim();
	const text = (view: ShuClientCacheColumn): string => view.shadowRoot?.textContent.replace(/\s+/g, " ").trim() ?? "";

	it("starts with compact diagnostics and restores only the sections the reader opened", async () => {
		const view = document.body.appendChild(new ShuClientCacheColumn());
		await view.updateComplete;
		const sections = [...(view.shadowRoot?.querySelectorAll<HTMLDetailsElement>("details.shu-disclosure") ?? [])];
		expect(sections).toHaveLength(8);
		expect(sections.every((section) => !section.open)).toBe(true);
		expect(value(view, SHU_TARGETS["client-cache-status"])).toContain(`Cursor ${CURSOR_LIVE_EDGE}`);
		const sources = view.shadowRoot?.querySelector<HTMLDetailsElement>(targetSelector(SHU_TARGETS["client-cache-section"](CLIENT_CACHE_SECTION.sources)));
		if (!sources) throw new Error("the cache view doesn't have its source section");
		sources.open = true;
		sources.dispatchEvent(new Event("toggle"));
		await view.updateComplete;
		pagePreferences().flush();
		view.remove();
		const reopened = document.body.appendChild(new ShuClientCacheColumn());
		await reopened.updateComplete;
		expect(reopened.shadowRoot?.querySelector<HTMLDetailsElement>(targetSelector(SHU_TARGETS["client-cache-section"](CLIENT_CACHE_SECTION.sources)))?.open).toBe(true);
		expect(reopened.shadowRoot?.querySelector<HTMLDetailsElement>(targetSelector(SHU_TARGETS["client-cache-section"](CLIENT_CACHE_SECTION.graph)))?.open).toBe(false);
	});

	it("reports what it hasn't read as pending, never as absent", async () => {
		installGraph(cachedGraphOver(actualityStore()));
		const view = document.body.appendChild(new ShuClientCacheColumn());
		await view.updateComplete; // before what the device holds has been read once
		expect(text(view), "what this device holds has not been read yet, so the view doesn't make a claim about it").toContain(`Reading ${THE_HELD_ACTUALITIES}…`);
		expect(text(view)).not.toContain(NO_ACTUALITY_STORED);
		await settle();
		expect(text(view), "read, and now empty").toContain(NO_ACTUALITY_STORED);
	});

	it("doesn't list a source until a view has read actuality, and doesn't make one itself", async () => {
		const view = await open();
		expect(text(view)).toContain(NO_VIEW_READ_YET);
		expect(value(view, SHU_TARGETS["client-cache-cursor"])).toBe("live edge");
		expect(value(view, SHU_TARGETS["client-cache-registry"]), "a step list hasn't been requested in this page").toBe("pending");
	});

	it("reads a source's extent, the rows it holds and its state, each under its id", async () => {
		await readingTheActuality();
		const view = await open();
		await settle();
		expect(value(view, SHU_TARGETS["client-cache-source"]("info-events")), "actuality's extent at info").toBe(String(STEPS));
		expect(value(view, SHU_TARGETS["client-cache-source"]("info-cached")), "the window a reader is looking at").toBe(`0..${STEPS - 1}`);
		expect(value(view, SHU_TARGETS["client-cache-source"]("info-cached-rows"))).toBe(String(STEPS));
		expect(value(view, SHU_TARGETS["client-cache-source"]("info-cursor")), "the source doesn't have a cursor: it reads the live edge rather than a row").toBe("");
		expect(
			value(view, SHU_TARGETS["client-cache-source"]("info-loaded")),
			"what the source is doing is its own id, so a reader waits for the state rather than for a cell about to change",
		).toBe("loaded");
	});

	it("shows every change at once: a source made after it opened, the cursor's row in it, and the live stream by level", async () => {
		const view = await open();
		expect(text(view)).toContain(NO_EVENT_SINCE_OPENED);
		expect(text(view), "what the live counts are measured from: the device's time when the view opened").toMatch(
			new RegExp(`${SINCE_VIEW_OPENED} \\(device time \\d\\d:\\d\\d:\\d\\d\\.\\d\\d\\d\\)`),
		);
		await readingTheActuality(); // a source made after this view opened
		expect(value(view, SHU_TARGETS["client-cache-source"]("info-events")), "listed from the moment it exists").toBe(String(STEPS));
		timeCursor.set(1010);
		await view.updateComplete;
		expect(value(view, SHU_TARGETS["client-cache-cursor"])).toContain("00:00:01.010");
		expect(value(view, SHU_TARGETS["client-cache-source"]("info-cursor")), "the cursor at 1010 is on row 10, shown without waiting for the device").toBe("10");
		handle.emit({ id: "0.1", timestamp: 2000, kind: "log", level: "info", message: "actuality logs something" });
		handle.emit({ id: "0.2", timestamp: 2000, kind: "log", level: "debug", message: "below every open view's level" });
		await flush();
		expect(value(view, SHU_TARGETS["client-cache-live"]("info")), "the live stream by level: one at info").toBe("1");
		expect(value(view, SHU_TARGETS["client-cache-live"]("debug")), "and one at debug, which the open views don't show").toBe("1");
	});

	it("lists the actualities this device holds and reads the one a reader chooses", async () => {
		await readingTheActuality();
		const view = await open();
		await settle();
		const row = (view.shadowRoot as ShadowRoot).querySelector(targetSelector(actualityTarget(EARLIER))) as HTMLElement;
		expect(row, "the earlier actuality is listed").not.toBeNull();
		expect(value(view, actualityTarget(RUN, "reading")), "the actuality the sources read shows it").toBe("reading");
		(row.querySelector(targetSelector(actualityTarget(EARLIER, "read"))) as HTMLButtonElement).click();
		await flush();
		await settle();
		expect(currentActualityFeature(), "the reader's actuality is read from its newest actuality feature").toBe(EARLIER);
		expect(value(view, actualityTarget(EARLIER, "reading"))).toBe("reading");
		expect(value(view, actualityTarget(EARLIER, "features")), "an actuality is presented by the features it ran").toBe("An earlier actuality");
	});

	it("deletes an actuality only once a reader confirms it, keeps it where the reader cancels, and states a failed deletion with its remedy", async () => {
		await readingTheActuality();
		const view = await open();
		await settle();
		const press = async (target: string): Promise<void> => {
			const control = view.shadowRoot?.querySelector<HTMLButtonElement>(targetSelector(target));
			if (control === null || control === undefined) throw new Error(`the view doesn't show ${target}`);
			control.click();
			await view.updateComplete;
		};
		const remove = actualityTarget(EARLIER, "delete");
		await press(remove);
		expect(value(view, actualityTarget(EARLIER, "confirming")), "a press shows the confirmation").toContain(DELETE_CONFIRM);
		expect(view.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["client-cache-delete-confirm"]))?.getAttribute("aria-label")).toBe(
			`delete ${actualityRecordsSaid(actualityOf(EARLIER))}`,
		);
		await press(SHU_TARGETS["client-cache-delete-cancel"]);
		expect(view.shadowRoot?.querySelector(targetSelector(remove)), "a cancel keeps the actuality and its control").not.toBeNull();
		deletion.fails = new Error("the database is closed");
		try {
			await press(remove);
			await press(SHU_TARGETS["client-cache-delete-confirm"]);
			await flush();
			const refused = view.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["client-cache-delete-refused"])) as HTMLElement & { refusal: { error: string; remedy?: unknown } };
			expect(refused.refusal).toEqual({
				error: deleteFailedSaid(actualityOf(EARLIER), "the database is closed"),
				remedy: { do: "read-again", reads: { said: THE_HELD_ACTUALITIES } },
			});
			expect(view.shadowRoot?.querySelector(targetSelector(actualityTarget(EARLIER))), "the actuality stays listed").not.toBeNull();
			// A deletion that stopped part way leaves what the device holds unknown, so its remedy reads the device again.
			const readDevice = refused.shadowRoot?.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["refusal-remedy"]));
			if (readDevice === null || readDevice === undefined) throw new Error("the failed deletion states no control that reads the device again");
			expect(readDevice.textContent).toBe(readAgainSaid(THE_HELD_ACTUALITIES));
			const readBefore = deviceReads.count;
			readDevice.click();
			await view.updateComplete;
			expect(deviceReads.count, "pressing the remedy reads the device again").toBe(readBefore + 1);
		} finally {
			deletion.fails = undefined;
		}
		await press(remove);
		await press(SHU_TARGETS["client-cache-delete-confirm"]);
		await settle();
		expect(value(view, SHU_TARGETS["client-cache-deleted"])).toContain(actualityRef(actualityOf(EARLIER)));
		expect(view.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["client-cache-delete-refused"])), "a deletion that succeeds clears the failure").toBeNull();
	});

	it("every instant it reports is clickable: clicking one scrubs every view to that moment, and the live edge is one click away", async () => {
		await readingTheActuality();
		const view = await open();
		await settle();
		const button = (id: string): HTMLButtonElement | null => (view.shadowRoot as ShadowRoot).querySelector(`${targetSelector(id)} button`);
		expect(button(SHU_TARGETS["client-cache-source"]("info-first")), "actuality's first instant is a control").not.toBeNull();
		button(SHU_TARGETS["client-cache-source"]("info-first"))?.click();
		expect(timeCursor.get(), "the first instant of the actuality being read, which is not the earlier one this device also holds").toBe(1000);
		await view.updateComplete;
		button(SHU_TARGETS["client-cache-source"]("info-newest"))?.click();
		expect(timeCursor.get(), "its newest instant is the live edge, so every view follows again").toBeNull();
		timeCursor.set(999);
		button(SHU_TARGETS["client-cache-source"]("info-cached"))?.click();
		expect(timeCursor.get(), "a span scrubs to the first row it holds").toBe(1000);
		const toLive = (view.shadowRoot as ShadowRoot).querySelector(`${targetSelector(SHU_TARGETS["client-cache-cursor"])} button`) as HTMLButtonElement;
		toLive.click();
		expect(timeCursor.get(), "back to the live edge").toBeNull();
	});
});

describe("the graph the device holds", () => {
	let handle: TShuTestHandle;
	beforeEach(() => {
		endPage();
		handle = setupShuTest({
			dispatch: () => {
				throw new ServerUnreachable("/rpc", new Error("the view reads the device"));
			},
		});
	});
	afterEach(() => {
		handle.teardown();
		document.body.innerHTML = "";
	});

	it("states how full each database's graph is, its bound, and how many quads it dropped to keep within it", async () => {
		// The site's declarations of an actuality's types, which state how the device's graph reads an actuality's records.
		declareRegistry(stepsShown(GRAPH_READ_STEPS, {}, buildConcernCatalog(mapDefinitionsToDomains(ACTUALITY_DOMAIN_DEFINITIONS, resolveOrigin), [])));
		const database = servedDatabase();
		await deviceGraph(database).setMany([{ accessLevel: Access.private, subject: "c1", predicate: "content", object: "hello", namedGraph: "Note", timestamp: 1 }]);
		const view = document.body.appendChild(new ShuClientCacheColumn());
		await new Promise((r) => setTimeout(r, 300));
		const value = (id: string): string | undefined => (view.shadowRoot as ShadowRoot).querySelector(targetSelector(id))?.textContent.trim();
		expect(value(SHU_TARGETS["client-cache-graph"](`${database}-held`))).toBe("1");
		expect(value(SHU_TARGETS["client-cache-graph"](`${database}-bound`))).toBe(String(GRAPH_BOUND));
		expect(value(SHU_TARGETS["client-cache-graph"](`${database}-dropped`))).toBe("0");
	});
});
