// @vitest-environment node
// What a report carries, driven through the real writer and read back out of the compressed payload it embeds.
// A report is the page with the actuality it reports held inside it: actuality in the client cache, the site's declarations
// beside it, and the one bundle that defines the page and the views that were open. It doesn't carry the responses a live page happened to
// receive, since every read a view makes is served from what the page holds.
import { MADE_HERE } from "@haibun/core/lib/domains/record-identity.js";
import { BUILT_IN_SCENE, FACT_LABEL } from "@haibun/core/lib/domains/record-labels.js";
import { describe, it, expect, beforeAll } from "vitest";
import type { Page } from "playwright";
import * as z from "zod";
import { SETTINGS_GROUP, SHU_ATTR, SHU_TAG } from "./domains/elements.js";
import type { IStepperCycles, TFeatureStep } from "@haibun/core/lib/astepper.js";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DEF_PROTO_OPTIONS, getDefaultWorld, getTestWorldWithOptions, reachingFiles, testWithWorld } from "@haibun/core/lib/test/lib.js";
import TestSteps from "@haibun/core/lib/test/TestSteps.js";
import FakeAuthorityStepper from "@haibun/core/lib/test/fake-authority.js";
import { EVERY_ACTION } from "@haibun/core/lib/domains/actions.js";
import { LOG_MESSAGE_FIELD } from "@haibun/core/lib/domains/log-message.js";
import AuthorityStepper from "@haibun/core/steps/authority-stepper.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import ResourcesStepper from "@haibun/core/steps/resources-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import WayfareStepper from "@haibun/core/steps/wayfare-stepper.js";
import { AStepper, declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import { writeEarlAssertions } from "@haibun/core/lib/records/pipelines/earl-assertions.js";
import { OK, VERDICT } from "@haibun/core/lib/domains/protocol.js";
import type { TQuad } from "@haibun/core/lib/quad-types.js";
import { EARL_LABEL, waypointAssertions } from "@haibun/core/lib/domains/earl.js";
import { SEQ_PATH_EDGE, SEQ_PATH_FIELD } from "@haibun/core/lib/seq-path.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import WebServerStepper from "@haibun/web-server-hono/web-server-stepper.js";
import { DOMAIN_LINK, registerDomains } from "@haibun/core/lib/domains/domains.js";
import { openRunRegistry } from "@haibun/core/lib/step-registry.js";
import { RUN_AUTHORITY, runAsInstance, runAuthorizedWith } from "@haibun/core/lib/domains/capability-context.js";
import { SHOW_STEP_DEFINITIONS_METHOD } from "@haibun/core/lib/step-discovery.js";
import { DOMAIN_GRAPH_QUERY } from "@haibun/core/lib/quad-types.js";
import { QuadStore, newStoreChain } from "@haibun/core/lib/quad-store.js";
import {
	Access,
	CONTEXT_DOCUMENT,
	contextDocumentAddress,
	HAIBUN_NS,
	LinkRelations,
	PersistedVertexSchema,
	SCENE_LABEL,
	SEQ_PATH_LABEL,
	type TDomainDefinition,
} from "@haibun/core/lib/domains/resources.js";
import { referenceTo, type TNode } from "@haibun/core/lib/records/domains/unit.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";
import { TEST_LEVELS } from "@haibun/core/lib/test/declared-types.js";
import { SCHEMA_ACTIVE_ACTION_STATUS, SCHEMA_DAYS_OF_WEEK, SCHEMA_POTENTIAL_ACTION_STATUS } from "@haibun/core/lib/domains/vocabularies.js";
import { CalendarTimeSchema, ScheduleFieldsSchema } from "@haibun/core/lib/domains/schedule.js";
import { READ_STATE, VIEW } from "./page/graph/domains/views.js";
import { hashWithColumns } from "./page/derivations/address.js";
import { SCENE_PARAM } from "./page/domains/route.js";
import { DEFAULT_PER_TYPE_LIMIT } from "./page/graph/domains/snapshot.js";
import { PAGE_ADDRESS_BLIP } from "./domains/blips.js";
import { SHU_CONCERNS, choiceKeyOf } from "./domains/concern-targets.js";
import { concernSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { bundlesTestedBy, ensureBuilt } from "@haibun/tooling/bundles.js";
import { measureResponse, SHARED_DOCUMENTS, statedAgainst } from "@haibun/core/lib/test/response-size.js";
import { INLINED_BUNDLES_ATTRIBUTE } from "@haibun/core/lib/domains/digest.js";
import { inSavedReport } from "./test/saved-report.js";
import { SHU_BUNDLES, SHU_ROOT } from "../scripts/bundles.ts";
import { BUNDLE_NAMES, bundleFileName } from "./domains/bundle-files.js";
import { BUNDLE_DIRS } from "./ports.js";
import MonitorStepper from "./monitor-stepper.js";
import StorageMem from "@haibun/storage-mem/storage-mem-stepper.js";
import ShuStepper from "./shu-stepper.js";
import ClientCacheStepper from "./client-cache-stepper.js";
import GraphSourceStepper from "./graph-source-stepper.js";
import { DOMAIN_LOGIC_VIEW } from "@haibun/core/lib/records/domains/axioms.js";
import { fileURLToPath } from "node:url";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";

const SAVES_SHU_TO = stepMethodName("MonitorStepper", "savesShuTo");

const GRAPH_VIEW = "shu-polymorphic-graph-view";

/** The time a bundle build takes when a source it read has changed: a build isn't a unit check. */
const BUNDLE_BUILD_TIMEOUT_MS = 60_000;

// A test of a built bundle builds what it reads first: every report inlines the bundles `scripts/bundles.ts` names this file among its
// `testedBy`, so a source that changed since they were built is read here as the bytes its own build writes, never an earlier build's.
beforeAll(async () => {
	await ensureBuilt(SHU_ROOT, bundlesTestedBy(SHU_ROOT, SHU_BUNDLES, fileURLToPath(import.meta.url)));
}, BUNDLE_BUILD_TIMEOUT_MS);

/** The report's payload: the bundle and hydration it carries, read back out of the file's compressed envelope. */
function reportPayload<T>(html: string): T {
	const text = html.match(/<script[^>]*id="shu-payload"[^>]*>([^<]+)<\/script>/)?.[1];
	if (!text) throw new Error("shu-payload script not found in report HTML");
	return JSON.parse(text.startsWith("{") ? text : gunzipSync(Buffer.from(text, "base64")).toString("utf-8")) as T;
}

/** The name of the one bundle whose file the report states and whose code its payload holds. */
function reportBundle(html: string): string {
	const stated = html.match(new RegExp(`${INLINED_BUNDLES_ATTRIBUTE}="([^"]*)"`))?.[1];
	const name = Object.values(BUNDLE_NAMES).find((bundle) => bundleFileName(bundle) === stated);
	if (name === undefined) throw new Error(`the report states "${stated}" as its bundle, which isn't one of ${Object.values(BUNDLE_NAMES).join(", ")}`);
	const built = readFileSync(join(SHU_ROOT, BUNDLE_DIRS.whole, bundleFileName(name)), "utf-8");
	expect(reportPayload<{ bundle: string }>(html).bundle === built, `the payload holds the code of ${stated}`).toBe(true);
	return name;
}

/** What the report holds of actuality, read back out of the payload: the client cache and the replay beside it. */
function reportHydration(html: string): { cache: { registry?: { steps?: unknown[] } }; viewProducts: Record<string, unknown> } {
	return JSON.parse(reportPayload<{ hydration: string }>(html).hydration);
}

/** The name this site serves its context document under, which is the name an address has to carry for a reader to hold a document there. */
const CONTEXT_FILE_NAME = CONTEXT_DOCUMENT.namespace.slice(CONTEXT_DOCUMENT.namespace.lastIndexOf("/") + 1);

/** Whether an address names a context document a reader has to hold, rather than a vocabulary's own document, whose terms ride inside the context documents that bind its prefix. */
const namesAContextDocument = (address: string): boolean => address.endsWith(`/${CONTEXT_FILE_NAME}`);

/** The `@context` addresses the report's carried data states, read off it as a page reads a record's context: each string the
 *  data holds under an `@context` key, at any depth. */
function contextAddressesIn(data: unknown, out: string[] = []): string[] {
	if (typeof data !== "object" || data === null) return out;
	for (const [key, child] of Object.entries(data)) {
		if (key !== "@context") contextAddressesIn(child, out);
		else for (const address of Array.isArray(child) ? child : [child]) if (typeof address === "string") out.push(address);
	}
	return out;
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

const navigationEvent = (url: string) => ({
	id: "0.3",
	timestamp: 0,
	kind: "lifecycle",
	type: "step",
	stage: "start",
	level: "trace",
	in: "go to webpage",
	stepperName: "WebPlaywright",
	actionName: "goToPlace",
	stepValuesMap: { place: { term: url, origin: 3, domain: DOMAIN_LINK } },
});

const SCHEDULED_TASK_LABEL = "ScheduledTask";
const scheduledTaskDomain: TDomainDefinition = declareDomain({
	selectors: ["scheduled-task"],
	description: "A scheduled task",
	schema: PersistedVertexSchema.extend({
		id: z.string().min(1),
		name: z.string(),
		actionStatus: z.enum([SCHEMA_POTENTIAL_ACTION_STATUS, SCHEMA_ACTIVE_ACTION_STATUS]),
		startTime: z.string(),
		endTime: z.string(),
		generatedAtTime: z.string(),
	}),
	topology: {
		persistedAs: SCHEDULED_TASK_LABEL,
		identity: MADE_HERE,
		edges: { isPartOf: { rel: LinkRelations.PART_OF.rel, range: SCHEDULED_TASK_LABEL } },
		id: "id",
		displayLabel: "name",
		accessLevel: Access.confidential,
		properties: {
			id: LinkRelations.IDENTIFIER.rel,
			name: LinkRelations.NAME.rel,
			actionStatus: LinkRelations.ACTION_STATUS.rel,
			startTime: LinkRelations.STARTED_AT_TIME.rel,
			endTime: LinkRelations.ENDED_AT_TIME.rel,
			generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel,
		},
	},
});

const MEETING = { label: "Meeting", schedule: "MeetingSchedule" } as const;
/** An event that repeats, and the schedule it repeats by, as a deployment's calendar types declare them. */
const meetingDomains: TDomainDefinition[] = [
	declareDomain({
		selectors: ["meeting"],
		description: "A meeting",
		schema: PersistedVertexSchema.extend({ id: z.string().min(1), name: z.string(), startDate: CalendarTimeSchema, endDate: CalendarTimeSchema, generatedAtTime: z.string() }),
		topology: {
			persistedAs: MEETING.label,
			identity: MADE_HERE,
			edges: { eventSchedule: { rel: LinkRelations.EVENT_SCHEDULE.rel, range: MEETING.schedule } },
			id: "id",
			displayLabel: "name",
			accessLevel: Access.confidential,
			properties: {
				id: LinkRelations.IDENTIFIER.rel,
				name: LinkRelations.NAME.rel,
				startDate: LinkRelations.START_DATE.rel,
				endDate: LinkRelations.END_DATE.rel,
				generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel,
			},
		},
	}),
	declareDomain({
		selectors: ["meeting-schedule"],
		description: "The schedule a meeting repeats by",
		schema: PersistedVertexSchema.extend({
			id: z.string().min(1),
			...ScheduleFieldsSchema.pick({ repeatFrequency: true, repeatCount: true, byDay: true }).shape,
			generatedAtTime: z.string(),
		}),
		topology: {
			persistedAs: MEETING.schedule,
			identity: MADE_HERE,
			id: "id",
			accessLevel: Access.confidential,
			properties: {
				id: LinkRelations.IDENTIFIER.rel,
				repeatFrequency: LinkRelations.REPEAT_FREQUENCY.rel,
				repeatCount: LinkRelations.REPEAT_COUNT.rel,
				byDay: LinkRelations.BY_DAY.rel,
				generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel,
			},
		},
	}),
];

/** Returns the file of the report of the views `shown`. */
const reportPath = (key: string): string => join(tmpdir(), `polymorphic-report-${process.pid}-${key || "none"}.html`);

/** Generate a report of actuality whose steps showed `shown` (domain keys) in order, using the real GraphStepper domains.
 *  `writes` is how many reports the same run writes, since a run writes one on each request and one at its end. */
async function generateReport(
	shown: readonly string[],
	writes = 1,
	queries: Array<Record<string, unknown>> = [],
	scenes: Array<{ id: string; at: string }> = [],
	extraDomains: TDomainDefinition[] = [],
	records: TNode[] = [],
	fileKey = shown.join("_"),
	pageHash?: string,
): Promise<string> {
	const world = getDefaultWorld();
	const shu = new ShuStepper();
	const monitor = new MonitorStepper();
	const storage = new StorageMem(); // satisfies MonitorStepper.setWorld's storage lookup; the report itself writes to fixedPath
	const steppers = [shu, monitor, storage];
	registerDomains(world, [
		...steppers.map((s) => (s as { cycles?: IStepperCycles }).cycles?.getConcerns?.().domains ?? []).filter((d) => d.length > 0),
		...(extraDomains.length > 0 ? [extraDomains] : []),
	]);
	// The report reads what its views showed from actuality's records.
	const store = new QuadStore(newStoreChain(), TEST_LEVELS);
	(world.shared as unknown as { getStore: () => unknown }).getStore = () => store;
	for (const s of steppers) await s.setWorld(world, steppers);
	world.runtime.steppers = steppers;
	openRunRegistry(world, steppers);
	// Each step that showed a view, as actuality records it: what the report reads to determine which columns were open.
	for (const [at, view] of shown.entries())
		await store.merge({
			accessLevel: Access.confidential,
			"@type": SEQ_PATH_LABEL,
			id: `1700000000000-1.0.${at + 1}`,
			stepText: "show it",
			actionStatus: "passed",
			level: "info",
			generatedAtTime: new Date(1000 + at).toISOString(),
			showed: view,
		});
	for (const scene of scenes)
		await store.merge({
			"@type": SCENE_LABEL,
			id: scene.id,
			generatedAtTime: scene.at,
			accessLevel: Access.confidential,
			state: JSON.stringify({ [GRAPH_VIEW]: { viewType: "gantt" } }),
		});
	for (const rec of records) await store.merge(rec);
	for (const q of queries) await monitor.cycles.onEvent?.(q as unknown as Parameters<NonNullable<typeof monitor.cycles.onEvent>>[0]);
	const out = reportPath(fileKey);
	// Actuality writes its report as itself, as its feature line and its end do.
	const line = { in: `saves shu to "${out}"`, action: {} } as TFeatureStep;
	// The actuality's page states each address it holds in its blips.
	if (pageHash !== undefined)
		await runAuthorizedWith(RUN_AUTHORITY, async () =>
			monitor.steps.recordClientBlips.action({ batch: { blips: [{ name: PAGE_ADDRESS_BLIP, attributes: { hash: pageHash }, at: 0 }], dropped: 0 } }, line),
		);
	for (let i = 0; i < writes; i++) await runAuthorizedWith(RUN_AUTHORITY, async () => monitor.steps.savesShuTo.action({ where: out }, line));
	return readFileSync(out, "utf-8");
}

describe("a report inlines one bundle, which defines the page and each view it shows", () => {
	it("inlines the page's bundle with the graph's views where it shows a view that the graph's bundle defines", async () => {
		for (const shown of [[GRAPH_VIEW], [SHU_TAG.CLASS_BROWSER], [GRAPH_VIEW, SHU_TAG.CLASS_BROWSER]])
			expect(reportBundle(await generateReport(shown)), shown.join(" and ")).toBe(BUNDLE_NAMES.reportWithGraph);
		const axioms = new GraphSourceStepper().cycles.getConcerns?.().domains;
		expect(reportBundle(await generateReport([DOMAIN_LOGIC_VIEW], 1, [], [], axioms)), DOMAIN_LOGIC_VIEW).toBe(BUNDLE_NAMES.reportWithGraph);
	});

	it("inlines the page's bundle alone where it doesn't show one of the graph's views", async () => {
		expect(reportBundle(await generateReport([]))).toBe(BUNDLE_NAMES.report);
	});
});

describe("a report opened from its file", () => {
	it("draws the graph view where the graph view isn't the report's last view, and its pane states the view's schema and summary", { timeout: 60_000 }, async () => {
		const shown = [GRAPH_VIEW, SHU_TAG.CLASS_BROWSER];
		await generateReport(shown);
		await inSavedReport(reportPath(shown.join("_")), async (page) => {
			await page.waitForFunction((tag) => (document.querySelector(`${tag} a-scene`) as (Element & { hasLoaded?: boolean }) | null)?.hasLoaded === true, GRAPH_VIEW);
			const panes = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>("[data-column-key]")].map((pane) => pane.dataset.columnKey));
			expect(panes.indexOf(GRAPH_VIEW), "the graph view opens before the class browser").toBeLessThan(panes.indexOf(SHU_TAG.CLASS_BROWSER));
			// A pane reads what its view states of itself where the view is of the page's own copy of the element's class.
			const pane = page.locator(`[data-column-key="${GRAPH_VIEW}"]`);
			await pane.evaluate((element) => (element as HTMLElement & { applyTapAction: (action: string) => void }).applyTapAction("inspect"));
			await pane.locator(concernSelector({ concern: SHU_CONCERNS["pane-declaration-tag"] })).waitFor();
			for (const stated of ["pane-declaration-schema", "pane-declaration-summary"] as const)
				expect(await pane.locator(concernSelector({ concern: SHU_CONCERNS[stated] })).count(), stated).toBe(1);
		});
	});
});

describe("a report of a feature's own actuality, opened from its file", () => {
	it("shows the monitor's rows and the client cache that actuality had open, from the records the report carries", { timeout: 60_000 }, async () => {
		const path = reportPath("monitor-and-client-cache");
		const lines = ['show view "Monitor"', 'show view "Client cache"', ...Array.from({ length: 8 }, (_, i) => `given reportedEvent${i} as "r${i}"`), `saves shu to "${path}"`];
		const world = getTestWorldWithOptions({ ...DEF_PROTO_OPTIONS, options: reachingFiles({ write: [dirname(path)] }) });
		const steppers = [Haibun, VariablesStepper, ResourcesStepper, WebServerStepper, ShuStepper, GraphSourceStepper, MonitorStepper, ClientCacheStepper, StorageMem];
		const { ok, failure } = await testWithWorld(world, lines.join("\n"), steppers);
		expect(ok, JSON.stringify(failure)).toBe(true);
		await inSavedReport(path, async (page) => {
			await page.locator(concernSelector({ concern: SHU_CONCERNS["monitor-log-stream"] })).waitFor({ state: "attached" });
			await page.getByText("reportedEvent7").first().waitFor();
			const cache = page.locator(concernSelector({ concern: SHU_CONCERNS["client-cache-view"] }));
			await cache.getByText("Actualities held (1)").waitFor();
			await cache.getByText("Server has not responded").waitFor();
		});
	});
});

describe("a report carries actuality and the site's declarations, and doesn't carry a captured response", () => {
	it("carries actuality's declarations, as a page reads them, and still does when actuality writes a second report", async () => {
		const declared = (html: string) => (reportHydration(html).cache.registry as { steps: Array<{ method: string }> }).steps.map((step) => step.method);
		expect(declared(await generateReport([])), "the first report").toContain(SAVES_SHU_TO);
		expect(declared(await generateReport([], 2)), "and the one written when actuality ends").toContain(SAVES_SHU_TO);
	});

	// A report is the file a reader opens: the page's bundles, the record of actuality it reports held, and what its views showed.
	// The file bound reflects the 2026-12-29 measurement of ~2,921,031 bytes with the ELK layout worker inlined into
	// `shu-report-graph-bundle.js` (~15% headroom; bundle splitting is deferred). The carried actuality bound is unchanged at
	// 1,000,000 bytes. Neither states a shared document: each vocabulary rides once inside the bundle, and the suite above counts
	// the bundles it embeds.
	const REPORT_BOUND = { bytes: 3_400_000, repeats: 0 };
	const REPORT_ACTUALITY_BOUND = { bytes: 1_000_000, repeats: 0 };

	it("states its bytes and the shared documents its carried actuality repeats, within its bound", async () => {
		const report = await ryeReport("bound", [], 2);
		// The file is what a reader opens; the actuality inside it is the record of what the page did.
		const carried = statedAgainst("the report's carried actuality", measureResponse(reportHydration(report)), REPORT_ACTUALITY_BOUND);
		expect(
			Buffer.byteLength(report, "utf8"),
			`the report file is ${Buffer.byteLength(report, "utf8")} bytes and its bound is ${REPORT_BOUND.bytes}; ${carried.message}`,
		).toBeLessThanOrEqual(REPORT_BOUND.bytes);
		expect(carried.bytes, carried.message).toBeLessThanOrEqual(REPORT_ACTUALITY_BOUND.bytes);
		expect(carried.repeats, carried.message).toBeLessThanOrEqual(REPORT_ACTUALITY_BOUND.repeats);
	});

	// Every record the file carries names its context document by address, and a page opened from the file has no site to read
	// that address from, so the file holds each shared document once, keyed by that address. What a built report carries, counted
	// by content hash over every `@context` body of its decompressed payload (the row's design measurement of 2026-12-12):
	// exactly one shared document rides in its data, the context document this site serves (21,767 B), inside which each of the nine
	// type-scoped contexts (`SeqPath`, `facts`, `variables`, `Class`, `Property`, `Domain`, `LogMessage`, `Artifact`,
	// `ScheduledTask`), every one of the twenty standard prefix bindings and the `@graph` ontology occurs once, while no carried
	// record, quad or view product embeds a context of its own. The readings below hold that footing for every shared document: the
	// hold's keys are exactly the documents the carried data names beside this actuality's own, no standard vocabulary's document
	// rides as a body, and each held body occurs once in the payload and nowhere else in the file. The bounds above are unchanged,
	// since the hold rides outside the carried actuality, which still states no shared document.
	it("holds each shared document once, under its address, and holds no document body outside the hold", async () => {
		const payload = reportPayload<{ hydration: string; documents: Record<string, { "@context": Record<string, unknown> }> }>(await ryeReport("shared-documents", [], 2));
		const held = payload.documents;
		const served = contextDocumentAddress(HAIBUN_NS);
		// Every address the data names under an `@context` key names a document a reader of this file has to hold, which is what
		// keeps a document off every record: a context embedded beside one record leaves the address that record names unheld. A
		// foreign vocabulary's own document is named but never held, since this site builds no document at its namespace.
		const named = [...new Set(contextAddressesIn(JSON.parse(payload.hydration)))].filter(namesAContextDocument);
		expect(
			Object.keys(held).sort(),
			`the hold keys the context document this site serves (${served}) beside every context document the data names (${named.join(", ") || "none"})`,
		).toEqual([...new Set([served, ...named])].sort());
		expect(
			Object.keys(held).filter((address) => SHARED_DOCUMENTS.includes(address)),
			`only this site's context documents ride as bodies, since a standard vocabulary's document is its publisher's to serve; the hold keys ${Object.keys(held).join(", ") || "nothing"}`,
		).toEqual([]);
		// The hold is a surface of its own: it rides outside the carried actuality and outside the bundles, so its own bound keeps a
		// report from starting to carry whole vocabularies it has no business holding. The context document this site serves measures
		// 21,767 bytes, so the bound is that document with room for one more namespace's document beside it.
		const REPORT_DOCUMENTS_BOUND = 60_000;
		const holdBytes = Buffer.byteLength(JSON.stringify(held), "utf8");
		expect(
			holdBytes,
			`the report holds ${Object.keys(held).length} shared document(s) (${Object.keys(held).join(", ")}) in ${holdBytes} bytes; its bound is ${REPORT_DOCUMENTS_BOUND}`,
		).toBeLessThanOrEqual(REPORT_DOCUMENTS_BOUND);
		const heldDocument = held[served];
		if (heldDocument === undefined) throw new Error(`the report holds no context document under ${served}`);
		const terms = heldDocument["@context"];
		expect(terms.hbn, "the held document binds haibun's own vocabulary, so a field's term resolves offline").toBe(HAIBUN_NS);
		expect(terms, "the held document states the type the report's graph carries").toHaveProperty(SCHEDULED_TASK_LABEL);
		// The file beside its hold, read as the payload with its `documents` element emptied: a copy of a held body elsewhere shows here.
		const besideTheHold = JSON.stringify({ ...payload, documents: {} });
		const whole = JSON.stringify(payload);
		for (const [address, document] of Object.entries(held)) {
			const body = JSON.stringify(document);
			expect(besideTheHold.split(body).length - 1, `${address} rides nowhere in the file beside the hold's own entry`).toBe(0);
			expect(whole.split(body).length - 1, `${address} rides exactly once in the file, under its address`).toBe(1);
		}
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

/** The rye-bread tasks a report carries: the bread, and milling its flour, mixing its dough and `proofs` batches of proofing, each part of it.
 *  More proofs than a graph's first page reads leave the bars past that page to the chart's read of the rest. */
const BAKE = { id: "https://example.org/tasks/bake", name: "Bake the rye bread" };
const [MILL, DOUGH] = ["Mill the rye flour", "Mix the rye dough"];
const RYE_BARS = [MILL, DOUGH];
const proofName = (batch: number): string => `Proof batch ${batch}`;
/** Writes a report of the rye tasks under `fileKey`, opened at `navigated`, the addresses a page opened, with `proofs` proofing tasks,
 *  where the actuality's page held `pageHash` last. */
const ryeReport = (fileKey: string, navigated: ReturnType<typeof navigationEvent>[], proofs = 0, pageHash?: string, shown: readonly string[] = [GRAPH_VIEW]) => {
	const partOfBake = { isPartOf: referenceTo(SCHEDULED_TASK_LABEL, BAKE.id) };
	const task = (id: string, name: string, actionStatus: typeof SCHEMA_POTENTIAL_ACTION_STATUS | typeof SCHEMA_ACTIVE_ACTION_STATUS, start: string, end: string) => ({
		"@type": SCHEDULED_TASK_LABEL,
		id,
		name,
		actionStatus,
		startTime: `2026-12-07T${start}:00.000Z`,
		endTime: `2026-12-07T${end}:00.000Z`,
		generatedAtTime: "2026-12-06T09:00:00.000Z",
		accessLevel: Access.confidential,
	});
	const proofing = Array.from({ length: proofs }, (_, batch) => ({
		...task(`https://example.org/tasks/proof-${batch}`, proofName(batch), SCHEMA_POTENTIAL_ACTION_STATUS, "12:00", "13:00"),
		...partOfBake,
	}));
	return generateReport(
		shown,
		1,
		navigated,
		[],
		[scheduledTaskDomain],
		[
			task(BAKE.id, BAKE.name, SCHEMA_POTENTIAL_ACTION_STATUS, "06:00", "14:00"),
			{ ...task("https://example.org/tasks/mill", MILL, SCHEMA_ACTIVE_ACTION_STATUS, "06:00", "08:00"), ...partOfBake },
			{ ...task("https://example.org/tasks/dough", DOUGH, SCHEMA_POTENTIAL_ACTION_STATUS, "09:00", "12:00"), ...partOfBake },
			...proofing,
		],
		fileKey,
		pageHash,
	);
};

describe("a saved report holds what the call that named its path reads", () => {
	const PROVED = "Names are read";
	/** Asserts the waypoint's verdict as a supervisor's run does, with a result that names a confidential value. */
	class AssertsTheWaypoint extends AStepper {
		description = TEST_STEP;
		steps = declareSteps({
			assertsWaypoint: {
				description: TEST_STEP,
				exact: "assert the waypoint",
				action: async (_args, { seqPath }) => {
					const world = this.getWorld();
					const asserted = {
						step: seqPath.join("."),
						outcome: PROVED,
						verdict: VERDICT.refuted,
						info: "Ada isn't one",
						used: [],
						accessLevel: Access.confidential,
						testCaseLevel: Access.confidential,
					};
					const { store, at } = { store: world.shared.getStore(), at: new Date(world.clock.now()).toISOString() };
					await runAsInstance(() => writeEarlAssertions(store, waypointAssertions({ id: "urn:haibun:test:assertor", name: "assertor" }, { id: "the run" }, asserted), at));
					return OK;
				},
			},
		});
	}
	/** Every stepper that writes what a proof records, beside those that write the report. */
	const STEPPERS = [
		Haibun,
		TestSteps,
		VariablesStepper,
		ResourcesStepper,
		AuthorityStepper,
		LogicStepper,
		WayfareStepper,
		AssertsTheWaypoint,
		WebServerStepper,
		ShuStepper,
		GraphSourceStepper,
		MonitorStepper,
		StorageMem,
	];
	const OPENED = hashWithColumns([GRAPH_VIEW], { [SCENE_PARAM]: "letter-of-ada" });
	/** The type of each fact `html` carries, and the text of everything it carries of actuality but the label font. */
	const carriedBy = (html: string) => {
		const { labelFont: _font, ...held } = reportHydration(html) as ReturnType<typeof reportHydration> & { labelFont: unknown; cache: { quads: TQuad[] } };
		const { quads } = held.cache;
		const named = (predicate: string) => quads.filter((quad) => quad.predicate === predicate);
		return { quads, named, types: new Set(quads.map(({ namedGraph }) => namedGraph)), text: JSON.stringify([held, reportPayload<{ documents: unknown }>(html).documents]) };
	};

	it("at the call and once its feature ended, for a proof that read confidential values and an address a confidential call opened", { timeout: 60_000 }, async () => {
		const [atTheCall, atTheEnd, whole] = [reportPath("reader-at-the-call"), reportPath("reader-at-the-end"), reportPath("whole")];
		const proved = `Wayfare: Read
waypoint ${PROVED} with every name in names is variable count is "one"

given count as "one"
given names as "Ada" and "Grace"
given opened as "http://localhost/app${OPENED}"
ensure ${PROVED}
assert the waypoint
every name in names is reading at "unrestricted", passes
saves shu to "${whole}"
reading at "unrestricted", saves shu to "${atTheEnd}"
reading at "unrestricted", saves shu uncompressed to "${atTheCall}"
passes`;
		const { ok, failure } = await testWithWorld(getTestWorldWithOptions({ ...DEF_PROTO_OPTIONS, options: reachingFiles({ write: [dirname(whole)] }) }), proved, STEPPERS);
		expect(ok, JSON.stringify(failure)).toBe(true);

		for (const path of [atTheCall, atTheEnd]) {
			const reader = carriedBy(readFileSync(path, "utf-8"));
			expect(
				reader.named(SEQ_PATH_FIELD.stepText).map(({ object }) => object),
				"the public steps",
			).toContain("passes");
			expect(reader.quads.filter(({ accessLevel }) => accessLevel !== Access.unrestricted)).toEqual([]);
			expect(reader.text).not.toMatch(/Ada|Grace|letter-of-ada/);
			expect(reader.named(SEQ_PATH_FIELD.bindings)).toEqual([]);
			const carried = new Set(reader.quads.map(({ subject }) => subject));
			expect(
				reader.named(SEQ_PATH_EDGE.premises).filter(({ object }) => !carried.has(String(object))),
				"a premise the reader doesn't read",
			).toEqual([]);
			expect(
				[EARL_LABEL.assertion, EARL_LABEL.testResult].filter((type) => reader.types.has(type)),
				"the confidential results",
			).toEqual([]);
		}

		const instance = carriedBy(readFileSync(whole, "utf-8"));
		for (const type of [EARL_LABEL.assertion, EARL_LABEL.testResult, FACT_LABEL, SEQ_PATH_LABEL]) expect([...instance.types], "the instance reads each").toContain(type);
		for (const field of [SEQ_PATH_FIELD.bindings, SEQ_PATH_EDGE.premises]) expect(instance.named(field).length, `the instance reads the ${field} of a step`).toBeGreaterThan(0);
		expect(instance.text).toMatch(/Ada.*Grace/);
		expect(instance.text).toContain(OPENED);
	});

	it("reads the unification under the capability its call holds, and what the feature recorded as it ended", { timeout: 60_000 }, async () => {
		const [ENDED, HOLDER] = ["recorded as the feature ends", "did:example:reader"];
		class RecordsAtTheEnd extends AStepper {
			description = TEST_STEP;
			cycles: IStepperCycles = { endFeature: async () => void (await Promise.resolve(this.getWorld().eventLogger.info(ENDED))) };
			steps = declareSteps({});
		}
		const saved = reportPath("under-a-capability");
		const capability = JSON.stringify({
			id: "urn:zcap:reader",
			controller: HOLDER,
			invocationTarget: "urn:res:1",
			allowedAction: [EVERY_ACTION],
			parentCapability: "urn:zcap:root:res:1",
			proof: { type: "DataIntegrityProof" },
		});
		const line = `accept authority from "${HOLDER}" for "${EVERY_ACTION}"
given cap as ${capability}
holding capability cap over "urn:res:1", saves shu to "${saved}"
passes`;
		const world = getTestWorldWithOptions({ ...DEF_PROTO_OPTIONS, options: reachingFiles({ write: [dirname(saved)] }) });
		const { ok, failure } = await testWithWorld(world, line, [...STEPPERS, FakeAuthorityStepper, RecordsAtTheEnd]);
		expect(ok, JSON.stringify(failure)).toBe(true);
		const html = readFileSync(saved, "utf-8");
		expect(Object.keys(reportHydration(html).viewProducts)).toContain(stepMethodName("LogicStepper", "showUnification"));
		expect(
			carriedBy(html)
				.named(LOG_MESSAGE_FIELD.message)
				.map(({ object }) => object),
		).toContain(ENDED);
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

	it("doesn't state a hash to open at when actuality never queried a type or saved a scene", async () => {
		expect(viewHash(await generateReport([]))).toBeUndefined();
	});

	it("opens on the newest saved Scene when the polymorphic graph view was shown", async () => {
		const html = await generateReport(
			[GRAPH_VIEW],
			1,
			[],
			[
				{ id: "older", at: "2026-12-06T00:00:00.000Z" },
				{ id: "rye-tasks-gantt", at: "2026-12-07T00:00:00.000Z" },
			],
		);
		expect(viewHash(html)).toBe("#?scene=rye-tasks-gantt");
	});

	it("opens on the scene from a navigation address when no Scene record was saved, and lets a saved Scene win over it", async () => {
		const withoutSaved = await generateReport([GRAPH_VIEW], 1, [navigationEvent(`http://localhost:1234/app?scene=${BUILT_IN_SCENE.tasksGantt}`)], []);
		expect(viewHash(withoutSaved)).toBe(`#?scene=${BUILT_IN_SCENE.tasksGantt}`);
		const withSaved = await generateReport(
			[GRAPH_VIEW],
			1,
			[navigationEvent(`http://localhost:1234/app?scene=${BUILT_IN_SCENE.tasksGantt}`)],
			[{ id: "rye-tasks-gantt", at: "2026-12-07T00:00:00.000Z" }],
		);
		expect(viewHash(withSaved)).toBe("#?scene=rye-tasks-gantt");
	});

	it("opens offline directly into the gantt scene, whose reading heads each task with the task it is part of and names each bar", { timeout: 60_000 }, async () => {
		const fileKey = "offline-tasks-gantt";
		await ryeReport(fileKey, [navigationEvent(`http://localhost:1234/app?scene=${BUILT_IN_SCENE.tasksGantt}`)]);
		await readsRyeGantt(fileKey, async () => undefined);
	});

	it("opens offline at the address a navigation step opened, with each view it names, where no step showed the view and the page didn't state its address", {
		timeout: 60_000,
	}, async () => {
		const fileKey = "offline-tasks-gantt-navigated";
		const opened = hashWithColumns([GRAPH_VIEW], { [SCENE_PARAM]: BUILT_IN_SCENE.tasksGantt });
		const html = await ryeReport(fileKey, [navigationEvent(`http://localhost:1234/app${opened}`)], 0, undefined, []);
		expect(viewHash(html)).toBe(opened);
		expect(reportBundle(html)).toBe(BUNDLE_NAMES.reportWithGraph);
		await readsRyeGantt(fileKey, async () => undefined);
	});

	it("draws the same gantt scene where a reader picks it from the graph's go-to menu", { timeout: 60_000 }, async () => {
		const fileKey = "offline-tasks-gantt-menu";
		await ryeReport(fileKey, []);
		await readsRyeGantt(fileKey, pickGantt);
	});

	it("opens where the actuality's page ended, and draws every task of a graph larger than its first page, by default and from the menu", { timeout: 90_000 }, async () => {
		const proofs = DEFAULT_PER_TYPE_LIMIT;
		const opened = "offline-tasks-gantt-paged";
		expect(viewHash(await ryeReport(opened, [], proofs, `#?scene=${BUILT_IN_SCENE.tasksGantt}`))).toBe(`#?scene=${BUILT_IN_SCENE.tasksGantt}`);
		await readsRyeGantt(opened, async () => undefined, proofs);
		const picked = "offline-tasks-gantt-paged-menu";
		await ryeReport(picked, [], proofs);
		await readsRyeGantt(picked, pickGantt, proofs);
	});

	it("draws the gantt scene's tasks as a calendar, each bar on its day in the row of its week, where a reader picks the calendar view", { timeout: 60_000 }, async () => {
		const fileKey = "offline-tasks-calendar";
		await ryeReport(fileKey, [navigationEvent(`http://localhost:1234/app?scene=${BUILT_IN_SCENE.tasksGantt}`)]);
		await inSavedReport(reportPath(fileKey), async (page) => {
			expect(await drawnNames(page, 3)).toEqual([BAKE.name, ...RYE_BARS].sort());
			await page.locator(concernSelector({ concern: SHU_CONCERNS["polymorphic-settings"], key: SETTINGS_GROUP.layout })).click();
			await page.locator(concernSelector({ concern: SHU_CONCERNS["polymorphic-view-type"] })).selectOption(VIEW.calendar);
			const drawn = await page.waitForFunction(() => {
				type TCalendar = { places: Map<string, { zExtent?: number }>; ruler: { rows: { label: string }[]; ticks: { label: string }[] } | null };
				const scene = document.querySelector("shu-graph-scene") as (Element & { pipeline?: { intervals?: TCalendar } }) | null;
				const intervals = scene?.pipeline?.intervals;
				// A gantt's ticks are dates, and a calendar's are the days of a week.
				if (!intervals?.ruler?.ticks.some(({ label }) => label === "Mon")) return false;
				return {
					bars: [...intervals.places.values()].filter(({ zExtent }) => zExtent !== undefined).length,
					weeks: intervals.ruler.rows.length,
					days: intervals.ruler.ticks.map(({ label }) => label),
				};
			});
			const { bars, weeks, days } = (await drawn.jsonValue()) as { bars: number; weeks: number; days: string[] };
			expect([bars, days]).toEqual([3, ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]]);
			expect(weeks).toBeGreaterThan(0);
			const reading = await readingAtRest(page);
			for (const bar of RYE_BARS) expect(reading).toContain(bar);
			expect(reading, "the frame holds every bar once the calendar comes to rest").not.toContain(READ_STATE.outsideViewport);
			await page.screenshot({ path: `${reportPath(fileKey)}.png` });
		});
	});
});

/** Opens the graph's accessible reading and returns its text once the scene comes to rest. */
const readingAtRest = async (page: Page): Promise<string> => {
	await page.locator(concernSelector({ concern: SHU_CONCERNS["polymorphic-read"] })).click();
	await page.locator(`${concernSelector({ concern: SHU_CONCERNS["polymorphic-a11y"] })}[${SHU_ATTR.ARIA_BUSY}="false"]`).waitFor();
	return await page.locator(concernSelector({ concern: SHU_CONCERNS["polymorphic-a11y"] })).innerText();
};

describe("a report's calendar of a weekly event", () => {
	it("draws the event on each of its days, in the row of each week it repeats in", { timeout: 60_000 }, async () => {
		const fileKey = "offline-weekly-event";
		const id = "https://example.org/meetings/standup";
		const generatedAtTime = "2026-12-06T09:00:00.000Z";
		const common = { generatedAtTime, accessLevel: Access.confidential };
		const schedule = {
			"@type": MEETING.schedule,
			id: `${id}/schedule`,
			repeatFrequency: "P1W",
			repeatCount: 5,
			byDay: [SCHEMA_DAYS_OF_WEEK[0], SCHEMA_DAYS_OF_WEEK[2]],
			...common,
		};
		const meeting = {
			"@type": MEETING.label,
			id,
			name: "Stand-up",
			startDate: "2026-12-07T09:00:00.000Z",
			endDate: "2026-12-07T10:00:00.000Z",
			eventSchedule: referenceTo(MEETING.schedule, schedule.id),
			...common,
		};
		await generateReport([GRAPH_VIEW], 1, [], [], meetingDomains, [schedule, meeting], fileKey);
		await inSavedReport(reportPath(fileKey), async (page) => {
			await page.locator(concernSelector({ concern: SHU_CONCERNS["polymorphic-settings"], key: SETTINGS_GROUP.layout })).click();
			await page.locator(concernSelector({ concern: SHU_CONCERNS["polymorphic-view-type"] })).selectOption(VIEW.calendar);
			const drawn = await page.waitForFunction((meetingId) => {
				type TPlace = { y: number; z: number; repeats?: { dy: number; dz: number }[] };
				type TCalendar = { places: Map<string, TPlace>; ruler: { rows: { label: string; y: number }[]; ticks: { label: string; z: number }[] } | null };
				const scene = document.querySelector("shu-graph-scene") as (Element & { pipeline?: { intervals?: TCalendar } }) | null;
				const intervals = scene?.pipeline?.intervals;
				const place = intervals?.places.get(meetingId);
				if (place?.repeats === undefined || !intervals?.ruler) return false;
				const { rows, ticks } = intervals.ruler;
				return [{ dy: 0, dz: 0 }, ...place.repeats].map(({ dy, dz }) => [
					rows.find(({ y }) => y === place.y + dy)?.label,
					ticks.filter(({ z }) => z <= place.z + dz).at(-1)?.label,
				]);
			}, id);
			expect(await drawn.jsonValue(), "Mondays and Wednesdays, five times from the first").toEqual([
				["2026-12-07", "Mon"],
				["2026-12-07", "Wed"],
				["2026-12-14", "Mon"],
				["2026-12-14", "Wed"],
				["2026-12-21", "Mon"],
			]);
			const reading = await readingAtRest(page);
			expect(reading).toContain(meeting.name);
			expect(reading, "the frame holds the event once the calendar comes to rest").not.toContain(READ_STATE.outsideViewport);
			await page.screenshot({ path: `${reportPath(fileKey)}.png` });
		});
	});
});

/** Picks the gantt scene from the graph's go-to menu, as a reader does. */
const pickGantt = async (page: Page): Promise<void> => {
	await page.locator(concernSelector({ concern: SHU_CONCERNS["polymorphic-settings"], key: SETTINGS_GROUP.scenes })).click();
	await page.locator(concernSelector({ concern: SHU_CONCERNS["polymorphic-scene-picker"] })).selectOption(BUILT_IN_SCENE.tasksGantt);
};

/** Opens the rye report under `fileKey`, reaches the gantt scene through `goTo`, and reads what a person sees: the scene the graph
 *  states, a bar named for each task, the heading of the task each is part of, the axis legend's count, and no record left out. */
async function readsRyeGantt(fileKey: string, goTo: (page: Page) => Promise<void>, proofs = 0): Promise<void> {
	const tasks = 3 + proofs;
	const named = [BAKE.name, ...RYE_BARS, ...Array.from({ length: proofs }, (_, batch) => proofName(batch))].sort();
	await inSavedReport(reportPath(fileKey), async (page) => {
		await page.locator(concernSelector({ concern: SHU_CONCERNS["polymorphic-graph-view-root"] })).waitFor();
		await goTo(page);
		await page.waitForFunction(
			(expected) => {
				const poly = document.querySelector("shu-polymorphic-graph-view");
				const scene = document.querySelector("shu-graph-scene") as (Element & { nodeMap?: Map<string, { name?: string }> }) | null;
				return poly?.getAttribute("data-scene") === expected.scene && (scene?.nodeMap?.size ?? 0) === expected.tasks;
			},
			{ scene: BUILT_IN_SCENE.tasksGantt, tasks },
			{ timeout: 60_000 },
		);
		const state = await page.evaluate(() => {
			const scene = document.querySelector("shu-graph-scene") as Element & { nodeMap: Map<string, { id: string; name?: string }>; config?: { viewType?: string } };
			return { viewType: scene.config?.viewType, labels: [...scene.nodeMap.values()].map((n) => n.name).sort() };
		});
		expect(state.viewType).toBe("gantt");
		expect(state.labels).toEqual(named);
		expect(await page.locator(concernSelector({ concern: SHU_CONCERNS["polymorphic-axis-legend"] })).innerText()).toContain(`${tasks} records`);
		expect(await page.locator(concernSelector({ concern: SHU_CONCERNS["polymorphic-counts"] })).innerText()).not.toContain("omitted");
		// The reading lists the section heading the chart draws, and a line naming each bar.
		await page.locator(concernSelector({ concern: SHU_CONCERNS["polymorphic-read"] })).click();
		expect(await page.locator(concernSelector({ concern: SHU_CONCERNS["polymorphic-a11y-groups"] })).innerText()).toContain(BAKE.name);
		const reading = await page.locator(concernSelector({ concern: SHU_CONCERNS["polymorphic-a11y"] })).innerText();
		for (const bar of RYE_BARS) expect(reading).toContain(bar);
	});
}

/** The names of the tasks the graph draws, once it draws `count` of them. A type's records the graph leaves out are drawn as one cluster node,
 *  which isn't a task. */
const drawnNames = async (page: Page, count: number): Promise<string[]> => {
	const drawn = await page.waitForFunction((expected) => {
		const scene = document.querySelector("shu-graph-scene") as (Element & { nodeMap?: Map<string, { name?: string; isCluster?: boolean }> }) | null;
		const names = [...(scene?.nodeMap?.values() ?? [])].filter((n) => n.isCluster !== true).map((n) => String(n.name));
		return names.length === expected ? names.sort() : false;
	}, count);
	return (await drawn.jsonValue()) as string[];
};

describe("a chip narrows the graph in a report opened from its file", () => {
	// A report holds actuality's graph, so a chip's field value narrows the graph through the graph the report carries, as a served
	// page narrows it through the site. The graph draws in monochrome and in colour, which a reader chooses, so both are read.
	it.each([true, false])("draws only the tasks a chip's status selects, with monochrome %s", { timeout: 60_000 }, async (monochrome) => {
		const fileKey = `offline-tasks-gantt-narrowed-${monochrome}`;
		await ryeReport(fileKey, [navigationEvent(`http://localhost:1234/app?scene=${BUILT_IN_SCENE.tasksGantt}`)]);
		await inSavedReport(reportPath(fileKey), async (page) => {
			expect(await drawnNames(page, 3)).toEqual([BAKE.name, ...RYE_BARS].sort());
			const settings = (group: string) => page.locator(concernSelector({ concern: SHU_CONCERNS["polymorphic-settings"], key: group }));
			if (!monochrome) {
				await settings(SETTINGS_GROUP.layout).click();
				await page.locator(concernSelector({ concern: SHU_CONCERNS["polymorphic-monochrome"] })).setChecked(false);
			}
			await settings(SETTINGS_GROUP.filters).click();
			// A chip is named by its own text, which carries its count and the words of its states beside the type's name.
			await page.getByRole("button", { name: new RegExp(`^${SCHEDULED_TASK_LABEL}(?:\\s|$)`) }).click();
			const statusKey = `${SCHEDULED_TASK_LABEL}-actionStatus`;
			const status = page.locator(concernSelector({ concern: SHU_CONCERNS["graph-filter-query"], key: statusKey }));
			await status.click();
			const optionOf = (value: string) => page.locator(concernSelector({ concern: SHU_CONCERNS["graph-filter-query-option"], key: choiceKeyOf(statusKey, value) }));
			// The report opens narrowed to one status, so checking a second draws the tasks of both, and clearing the first leaves the second's.
			const choice = optionOf(SCHEMA_ACTIVE_ACTION_STATUS);
			// Both places are read at once, since the list moves to its button after it opens.
			const places = await status.evaluate((element) =>
				[...(element.shadowRoot?.querySelectorAll("label") ?? [])].map((label) => label.getBoundingClientRect()).map(({ x, y }) => [x, y]),
			);
			expect(new Set(places.map(([x]) => x)).size, "the choices stand one to a line, under one another").toBe(1);
			expect(new Set(places.map(([, y]) => y)).size).toBe(places.length);
			await choice.check();
			await optionOf(SCHEMA_POTENTIAL_ACTION_STATUS).uncheck();
			expect(await drawnNames(page, 1)).toEqual([MILL]);
			expect(await choice.isVisible(), "the choices stay open for another one").toBe(true);
			await page.keyboard.press("Escape");
			expect([await choice.isVisible(), (await status.locator("button").textContent())?.trim()], "closed, the control states what is chosen").toEqual([
				false,
				SCHEMA_ACTIVE_ACTION_STATUS,
			]);
			expect(await page.locator("shu-refusal").count(), "the narrowing isn't refused").toBe(0);
		});
	});
});

describe("the records per class setting a reader sets below a class's size", () => {
	// The control the row was raised for: on the plan's graph view, a setting under the count a type's query selected refused the whole read,
	// so a reader could draw the class neither whole nor in part. The read samples a queried type as it samples any other: the view draws the
	// setting's count of the records the query selects, and the type's cluster states what the sample leaves out. The gantt scene reads its
	// tasks whole and pages itself past the setting, so this reads the view a reader left on its own layout.
	it("draws the setting's count of the tasks a query selects, and states the task the sample leaves out", { timeout: 120_000 }, async () => {
		const proofs = 9; // 11 potential tasks stand under the query the reader sets, one more than the least setting the control offers
		const setting = 10; // the slider's least value, which a reader reaches by pressing Home on it
		const all = [BAKE.name, MILL, DOUGH, ...Array.from({ length: proofs }, (_, batch) => proofName(batch))];
		const selected = all.filter((name) => name !== MILL); // MILL is the plan's one active task, which the chosen status leaves out
		const fileKey = "offline-tasks-setting-below-class";
		await ryeReport(fileKey, [], proofs);
		await inSavedReport(reportPath(fileKey), async (page) => {
			await page.locator(concernSelector({ concern: SHU_CONCERNS["polymorphic-graph-view-root"] })).waitFor();
			expect(await drawnNames(page, all.length), "the graph draws every task before the query and the setting narrow it").toEqual([...all].sort());
			const settings = (group: string) => page.locator(concernSelector({ concern: SHU_CONCERNS["polymorphic-settings"], key: group }));
			await settings(SETTINGS_GROUP.filters).click();
			await page.getByRole("button", { name: new RegExp(`^${SCHEDULED_TASK_LABEL}(?:\\s|$)`) }).click();
			const statusKey = `${SCHEDULED_TASK_LABEL}-actionStatus`;
			await page.locator(concernSelector({ concern: SHU_CONCERNS["graph-filter-query"], key: statusKey })).click();
			await page.locator(concernSelector({ concern: SHU_CONCERNS["graph-filter-query-option"], key: choiceKeyOf(statusKey, SCHEMA_POTENTIAL_ACTION_STATUS) })).check();
			await page.keyboard.press("Escape");
			expect(await drawnNames(page, selected.length), "the query draws the potential tasks and leaves the active one out").toEqual([...selected].sort());
			const limit = page.locator(concernSelector({ concern: SHU_CONCERNS["graph-filter-limit"] }));
			await limit.focus();
			await limit.press("Home");
			expect(await page.locator(concernSelector({ concern: SHU_CONCERNS["graph-filter-limit-value"] })).innerText(), "the control states the setting the reader set it to").toBe(
				String(setting),
			);
			const drawn = await drawnNames(page, setting);
			expect(await page.locator("shu-refusal").count(), "a selection wider than the setting isn't refused").toBe(0);
			expect(
				selected.filter((name) => !drawn.includes(name)),
				"one task of the selection is left to the sample's cluster",
			).toHaveLength(1);
			expect(await page.locator(concernSelector({ concern: SHU_CONCERNS["polymorphic-counts"] })).innerText(), "the counts line states the task the sample leaves out").toContain(
				"omitted",
			);
		});
	});
});
