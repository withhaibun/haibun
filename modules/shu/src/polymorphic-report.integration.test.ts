// @vitest-environment node
// What a report carries, driven through the real writer and read back out of the compressed payload it embeds.
// A report is the page with the actuality it reports held inside it: actuality in the client cache, the site's declarations
// beside it, and the component bundles of the views that were open. It doesn't carry the responses a live page happened to
// receive, since every read a view makes is served from what the page holds.
import { describe, it, expect } from "vitest";
import { chromium } from "playwright";
import { SHU_TAG } from "./domains/elements.js";
import type { IStepperCycles, TFeatureStep } from "@haibun/core/lib/astepper.js";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getDefaultWorld } from "@haibun/core/lib/test/lib.js";
import { registerDomains } from "@haibun/core/lib/domains/domains.js";
import { openRunRegistry } from "@haibun/core/lib/step-registry.js";
import { RUN_AUTHORITY, runAuthorizedWith } from "@haibun/core/lib/domains/capability-context.js";
import { SHOW_STEP_DEFINITIONS_METHOD } from "@haibun/core/lib/step-discovery.js";
import { DOMAIN_GRAPH_QUERY } from "@haibun/core/lib/quad-types.js";
import { QuadStore, newStoreChain } from "@haibun/core/lib/quad-store.js";
import { SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { TEST_LEVELS } from "@haibun/core/lib/test/declared-types.js";
import MonitorStepper from "./monitor-stepper.js";
import StorageMem from "@haibun/storage-mem/storage-mem-stepper.js";
import ShuStepper from "./shu-stepper.js";

const GRAPH_VIEW = "shu-polymorphic-graph-view";

/** Pull the inlined component scripts back out of the report's compressed payload. */
function reportScripts(html: string): string[] {
	const b64 = html.match(/<script[^>]*id="shu-payload"[^>]*>([^<]+)<\/script>/)?.[1];
	if (!b64) throw new Error("shu-payload script not found in report HTML");
	const { scripts } = JSON.parse(gunzipSync(Buffer.from(b64, "base64")).toString("utf-8")) as { scripts: string[] };
	return scripts;
}

/** What the report holds of actuality, read back out of the payload: the client cache and the replay beside it. */
function reportHydration(html: string): { cache: { registry?: { steps?: unknown[] } }; viewProducts: Record<string, unknown> } {
	const b64 = html.match(/<script[^>]*id="shu-payload"[^>]*>([^<]+)<\/script>/)?.[1];
	if (!b64) throw new Error("shu-payload script not found in report HTML");
	const { hydration } = JSON.parse(gunzipSync(Buffer.from(b64, "base64")).toString("utf-8")) as { hydration: string };
	return JSON.parse(hydration);
}

/** A step that ran a graph query, as actuality records one: the argument it took carries the graph-query domain and the
 *  type the query named, whichever step serves a deployment's queries. */
const queryEvent = (stepperName: string, label: string) => ({
	id: "0.2",
	timestamp: 0,
	kind: "lifecycle",
	type: "step",
	stage: "start",
	level: "trace",
	in: "graph query",
	stepperName,
	actionName: "graphQuery",
	stepValuesMap: { query: { term: JSON.stringify({ label }), value: { label }, origin: 3, domain: DOMAIN_GRAPH_QUERY } },
});

/** Returns the file of the report of the views `shown`. */
const reportPath = (shown: readonly string[]): string => join(tmpdir(), `polymorphic-report-${process.pid}-${shown.join("_") || "none"}.html`);

/** Generate a report of actuality whose steps showed `shown` (domain keys) in order, using the real GraphStepper domains.
 *  `writes` is how many reports the same run writes, since a run writes one on each request and one at its end. */
async function generateReport(shown: readonly string[], writes = 1, queries: Array<Record<string, unknown>> = []): Promise<string> {
	const world = getDefaultWorld();
	const shu = new ShuStepper();
	const monitor = new MonitorStepper();
	const storage = new StorageMem(); // satisfies MonitorStepper.setWorld's storage lookup; the report itself writes to fixedPath
	const steppers = [shu, monitor, storage];
	registerDomains(
		world,
		steppers.map((s) => (s as { cycles?: IStepperCycles }).cycles?.getConcerns?.().domains ?? []).filter((d) => d.length > 0),
	);
	// The report reads what its views showed from actuality's records.
	const store = new QuadStore(newStoreChain(), TEST_LEVELS);
	(world.shared as unknown as { getStore: () => unknown }).getStore = () => store;
	for (const s of steppers) await s.setWorld(world, steppers);
	world.runtime.steppers = steppers;
	openRunRegistry(world, steppers);
	// Each step that showed a view, as actuality records it: what the report reads to determine which columns were open.
	for (const [at, view] of shown.entries())
		await store.merge({
			"@type": SEQ_PATH_LABEL,
			id: `1700000000000-1.0.${at + 1}`,
			stepText: "show it",
			actionStatus: "passed",
			level: "info",
			generatedAtTime: new Date(1000 + at).toISOString(),
			showed: view,
		});
	for (const q of queries) await monitor.cycles.onEvent?.(q as unknown as Parameters<NonNullable<typeof monitor.cycles.onEvent>>[0]);
	const out = reportPath(shown);
	// Actuality writes its report as itself, as its feature line and its end do.
	const line = { in: `saves shu to "${out}"` } as TFeatureStep;
	for (let i = 0; i < writes; i++) await runAuthorizedWith(RUN_AUTHORITY, async () => monitor.steps.savesShuTo.action({ where: out }, line));
	return readFileSync(out, "utf-8");
}

describe("serialized report bundles an external component's JS iff its view is used", () => {
	it("EMBEDS the real graph view's bundle when the polymorphic view is the final view", async () => {
		const scripts = reportScripts(await generateReport([GRAPH_VIEW]));
		const viewScript = scripts.find((s) => s.includes(GRAPH_VIEW));
		expect(viewScript).toBeDefined();
		expect((viewScript ?? "").length).toBeGreaterThan(100_000); // the actual bundle, not a stray reference
	});

	it("embeds the bundle once where the graph view is shown before another view the same bundle defines", async () => {
		const scripts = reportScripts(await generateReport([GRAPH_VIEW, SHU_TAG.CLASS_BROWSER]));
		expect(scripts.filter((s) => s.includes(GRAPH_VIEW))).toHaveLength(1);
	});

	it("OMITS the graph view's bundle when a polymorphic view isn't shown", async () => {
		const scripts = reportScripts(await generateReport([]));
		expect(scripts.some((s) => s.includes(GRAPH_VIEW))).toBe(false);
	});
});

describe("a report opened from its file", () => {
	it("draws the graph view where the graph view isn't the report's last view, without a page error", { timeout: 60_000 }, async () => {
		const shown = [GRAPH_VIEW, SHU_TAG.CLASS_BROWSER];
		await generateReport(shown);
		const browser = await chromium.launch();
		try {
			const page = await browser.newPage();
			const errors: string[] = [];
			page.on("pageerror", (error) => errors.push(error.message));
			await page.goto(`file://${reportPath(shown)}`);
			await page.waitForFunction((tag) => (document.querySelector(`${tag} a-scene`) as (Element & { hasLoaded?: boolean }) | null)?.hasLoaded === true, GRAPH_VIEW);
			const panes = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>("[data-column-key]")].map((pane) => pane.dataset.columnKey));
			expect(panes.indexOf(GRAPH_VIEW), "the graph view opens before the class browser").toBeLessThan(panes.indexOf(SHU_TAG.CLASS_BROWSER));
			expect(errors).toEqual([]);
		} finally {
			await browser.close();
		}
	});
});

describe("a report carries actuality and the site's declarations, and doesn't carry a captured response", () => {
	it("carries actuality's declarations, as a page reads them, and still does when actuality writes a second report", async () => {
		const declared = (html: string) => (reportHydration(html).cache.registry as { steps: Array<{ method: string }> }).steps.map((step) => step.method);
		expect(declared(await generateReport([])), "the first report").toContain("MonitorStepper-savesShuTo");
		expect(declared(await generateReport([], 2)), "and the one written when actuality ends").toContain("MonitorStepper-savesShuTo");
	});

	it("carries what its views showed, and doesn't carry a response a live page received", async () => {
		const carried = Object.keys(reportHydration(await generateReport([])).viewProducts);
		expect(
			carried.filter((k) => k.includes("graphQuery")),
			"the rows a query returned are the graph, which rides in the cache",
		).toEqual([]);
		expect(carried.includes(SHOW_STEP_DEFINITIONS_METHOD), "and the declarations ride in the cache, not beside it").toBe(false);
	});
});

describe("a report opens on the type the reader was looking at", () => {
	// Switching type in the actions bar runs a graph query, and actuality records that step. The type is read from the
	// argument's domain, so a deployment serving queries through its own step is read the same way as the inherent one.
	const viewHash = (html: string): string | undefined => (reportHydration(html) as unknown as { viewHash?: string }).viewHash;

	it("opens on the type the last query named, whichever step served it", async () => {
		expect(viewHash(await generateReport([], 1, [queryEvent("MonitorStepper", "Note")]))).toContain("label=Note");
		expect(viewHash(await generateReport([], 1, [queryEvent("GraphStepper", "Email")]))).toContain("label=Email");
	});

	it("opens on the type switched to, not the one switched away from", async () => {
		expect(viewHash(await generateReport([], 1, [queryEvent("GraphStepper", "Email"), queryEvent("GraphStepper", "Person")]))).toContain("label=Person");
	});

	it("doesn't state a hash to open at when actuality never queried a type", async () => {
		expect(viewHash(await generateReport([]))).toBeUndefined();
	});
});
