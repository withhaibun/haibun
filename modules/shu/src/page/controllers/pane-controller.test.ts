// @vitest-environment jsdom
/**
 * The page's panes, as the pane controller opens, closes and restores them on a strip.
 *
 * Pinned invariants: idempotency, hash round-trip, dedup-by-derived-id, and
 * malformed col= entries are skipped (never crashed-on).
 */
import { type TCatalogSpec, declareCatalog, declareSpec } from "../../test/catalog-fixture.js";
import { buildConcernCatalog } from "@haibun/core/lib/domains/hypermedia.js";
import { mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import { seqPathDomainDefinition } from "@haibun/core/lib/seq-path.js";
import { SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { SHU_TAG } from "../../domains/elements.js";
import { heldOwnRootActions, requiredActionOf } from "./registry-controller.js";
import { describe, it, expect, beforeEach } from "vitest";
import { FRAGMENT_SPEC } from "@haibun/core/lib/domains/media-fragments.js";
import { getHash, HASH_WRITE, changeHash } from "./hash-controller.js";
import * as Address from "../derivations/address.js";
import { installConduit, installServedConduit, pagePreferences } from "../root.js";
import { TestConduit, newPage, refusalsIn, nextTask } from "../../test/setup.js";
import { IMPORTED_VIEWS } from "../../test/pane-requests.js";
import { aStrip, PANE_IS, stubViews } from "../../test/pane-strip.js";
import type { TStripElement } from "../ports.js";
import { activePane } from "../root.js";
import { LAYOUT_KEY, PANE_CONTEXT, paneOfEntry, activatePane, dismissPane, openStrip, relabelPane, requestPane, requestPaneFrom, restorePanes } from "./pane-controller.js";
import { columnEntryOf, DesiredPaneSchema, paneIdOf, tagOf, labelOf } from "../derivations/pane-kinds.js";
import { OPEN_ADDRESS } from "../domains/refusal.js";
import { pageConcern } from "../../domains/concern-targets.js";
import "../components/shu-refusal.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";
import "../graph/components/shu-graph-source.js";

/** Offline is which TConduit is installed: a serialized one doesn't have a location to mutate, a live one does. */
const offline = () =>
	installConduit(
		new TestConduit(() => {
			throw new Error("the pane controller test doesn't expect a dispatch");
		}),
	);

const emptyMeta = (ui: TCatalogSpec["ui"] = {}): TCatalogSpec => ({ types: [], idFields: {}, rels: {}, edgeRanges: {}, queryable: {}, validTimeFields: {}, ui });

describe("derived helpers", () => {
	it("paneIdOf is unique per variant data", () => {
		expect(paneIdOf({ paneType: "component", tag: SHU_TAG.POLYMORPHIC_GRAPH_VIEW, label: "G" })).toBe(SHU_TAG.POLYMORPHIC_GRAPH_VIEW);
		expect(paneIdOf({ paneType: "entity", id: "msg-1", persistedAs: "Email" })).toBe("e:Email:msg-1");
		expect(paneIdOf({ paneType: "filter-eq", persistedAs: "Email", predicate: "from", value: "a@b" })).toBe("f:Email:from=a@b");
		expect(paneIdOf({ paneType: "thread", persistedAs: "Email", subject: "msg-42" })).toBe("t:Email:msg-42");
		expect(paneIdOf({ paneType: "type", persistedAs: "Issuer" })).toBe("type:Issuer");
	});

	it("an entity pane of a type whose panel is slotted opens the generic entity column", () => {
		// The change requests panel is declared on Proposal with a slot: it mounts in the permissions area and is about the
		// type. Opening one proposal must not mount that panel as the record's column: it doesn't have an `open` to call.
		declareSpec(emptyMeta({ Proposal: { component: "shu-change-requests", slot: "permissions" }, Report: { component: "shu-report-column" } }));
		expect(tagOf({ paneType: "entity", id: "p-1", persistedAs: "Proposal" }, PANE_CONTEXT)).toBe(SHU_TAG.ENTITY_COLUMN);
		expect(tagOf({ paneType: "entity", id: "r-1", persistedAs: "Report" }, PANE_CONTEXT)).toBe("shu-report-column");
		declareSpec(emptyMeta());
	});

	it("opens a step's address as its SeqPath record, in the view SeqPath's declaration names (CA4D9)", () => {
		declareCatalog(buildConcernCatalog(mapDefinitionsToDomains([seqPathDomainDefinition], resolveOrigin), []));
		const step = paneOfEntry("e:SeqPath:1790000000000-1.0.1.2");
		expect(step).toEqual({ paneType: "entity", persistedAs: SEQ_PATH_LABEL, id: "1790000000000-1.0.1.2" });
		expect(step === null ? undefined : tagOf(step, PANE_CONTEXT)).toBe(SHU_TAG.STEP_DETAIL);
		declareSpec(emptyMeta());
	});

	it("tagOf maps each paneType to its column-component, components reuse their tag", () => {
		expect(tagOf({ paneType: "component", tag: SHU_TAG.POLYMORPHIC_GRAPH_VIEW, label: "G" }, PANE_CONTEXT)).toBe(SHU_TAG.POLYMORPHIC_GRAPH_VIEW);
		expect(tagOf({ paneType: "entity", id: "x", persistedAs: "Email" }, PANE_CONTEXT)).toBe(SHU_TAG.ENTITY_COLUMN);
		expect(tagOf({ paneType: "filter-eq", persistedAs: "Email", predicate: "p", value: "v" }, PANE_CONTEXT)).toBe(SHU_TAG.FILTER_COLUMN);
		expect(tagOf({ paneType: "thread", persistedAs: "Email", subject: "s" }, PANE_CONTEXT)).toBe(SHU_TAG.THREAD_COLUMN);
	});

	it("an entity opens its @type's declared column component, defaulting to the generic entity column", () => {
		declareSpec(emptyMeta({ Task: { component: "shu-task-column" } }));
		expect(tagOf({ paneType: "entity", id: "t1", persistedAs: "Task" }, PANE_CONTEXT)).toBe("shu-task-column"); // @type declares its own column
		expect(tagOf({ paneType: "entity", id: "e1", persistedAs: "Email" }, PANE_CONTEXT)).toBe(SHU_TAG.ENTITY_COLUMN); // a column isn't declared → generic
		declareSpec(emptyMeta()); // reset so other tests don't see a per-type ui
	});

	it("labelOf derives a display label per variant", () => {
		expect(labelOf({ paneType: "filter-eq", persistedAs: "Email", predicate: "from", value: "a@b" })).toBe("from=a@b");
		expect(labelOf({ paneType: "entity", id: "msg-1", persistedAs: "Email" })).toBe("msg-1");
		expect(labelOf({ paneType: "entity", id: "msg-1", persistedAs: "Email", label: "Override" })).toBe("Override");
		expect(labelOf({ paneType: "type", persistedAs: "Email" }), "a type's declaration, apart from the index of its records").toBe("Type: Email");
	});
});

describe("a column entry", () => {
	it("round-trips a component pane", () => {
		const d = paneOfEntry(SHU_TAG.POLYMORPHIC_GRAPH_VIEW);
		expect(d?.paneType).toBe("component");
		if (d?.paneType === "component") expect(d.tag).toBe(SHU_TAG.POLYMORPHIC_GRAPH_VIEW);
	});

	it("round-trips an entity pane with a flag", () => {
		const d = paneOfEntry("e:Email:msg-1~max");
		expect(d?.paneType).toBe("entity");
		expect(d?.flag).toBe("max");
		expect(d && paneIdOf(d)).toBe("e:Email:msg-1");
	});

	it("round-trips an entity pane at a part: a passage it quotes, or a page of its media", () => {
		for (const selector of [{ exact: "the back door" }, { conformsTo: FRAGMENT_SPEC.pdf, value: "page=2" }]) {
			const entry = columnEntryOf({ paneType: "entity", persistedAs: "File", id: "f-1", selector });
			const d = paneOfEntry(entry);
			expect(d?.paneType === "entity" && d.selector, entry).toEqual(selector);
			expect(d && paneIdOf(d), "the part isn't the pane's identity").toBe("e:File:f-1");
		}
	});

	it("reads where a pane stands from its entry's endings, in either order", () => {
		for (const raw of ["shu-monitor-column~dock~min", "shu-monitor-column~min~dock"]) {
			const d = paneOfEntry(raw);
			expect(d?.docked, raw).toBe(true);
			expect(d?.flag, raw).toBe("min");
			expect(d && paneIdOf(d), raw).toBe(SHU_TAG.MONITOR_COLUMN);
		}
		expect(paneOfEntry(SHU_TAG.MONITOR_COLUMN)?.docked).toBeUndefined();
	});

	it("round-trips a type pane (survives reload; not mistaken for a `t:` thread or a component tag)", () => {
		const d = paneOfEntry("type:Issuer");
		expect(d?.paneType).toBe("type");
		if (d?.paneType === "type") expect(d.persistedAs).toBe("Issuer");
		expect(d && paneIdOf(d)).toBe("type:Issuer");
	});

	it("returns null for malformed entries", () => {
		expect(paneOfEntry("e:")).toBeNull();
		expect(paneOfEntry("Bad Tag")).toBeNull();
		expect(paneOfEntry("step:not.a.number")).toBeNull();
	});

	it("refuses a record's entry that names an id without its type, with the index and the view of each type the page reads as its remedy", () => {
		declareSpec({ ...emptyMeta(), types: ["Email"] });
		const refused = paneOfEntry("e:m-1");
		if (refused?.paneType !== "refused") throw new Error(`the entry is refused as a pane, and parses as ${JSON.stringify(refused)}`);
		expect(tagOf(refused, PANE_CONTEXT)).toBe(SHU_TAG.REFUSAL);
		expect(refused.refusal.remedy).toEqual({
			do: OPEN_ADDRESS,
			addresses: [
				{ label: "Open the index", href: Address.hashWithColumns([]), concern: pageConcern("address-index") },
				{ label: "Type: Email", href: Address.hashWithColumns([columnEntryOf({ paneType: "type", persistedAs: "Email" })]), concern: pageConcern("address-type", "Email") },
			],
		});
		declareSpec(emptyMeta());
	});

	it("rejects components with uppercase or whitespace", () => {
		expect(paneOfEntry("ShuGraphView")).toBeNull();
		expect(paneOfEntry("shu graph")).toBeNull();
	});

	it("DesiredPaneSchema rejects unknown paneType", () => {
		expect(() => DesiredPaneSchema.parse({ paneType: "unknown" })).toThrow();
	});
});

describe("the page's panes", () => {
	let strip: TStripElement;
	/** A page loaded again: it doesn't hold the last page's panes, boot installs its conduit, and it reads its registry. */
	const reloadPage = () => {
		newPage();
		declareSpec(emptyMeta());
		offline();
		activePane.set(null);
	};
	beforeEach(() => {
		reloadPage();
		activePane.set(null);
		// A case stands alone: the layout a file run earlier in this worker left in the page's cookies would otherwise
		// restore its panes onto this page.
		pagePreferences().forget(SHU_TAG.COLUMN_PANE, LAYOUT_KEY);
		offline();
		changeHash("#?", HASH_WRITE.replacement);
		stubViews(SHU_TAG.UNIFICATION, SHU_TAG.MONITOR_COLUMN, SHU_TAG.POLYMORPHIC_GRAPH_VIEW, SHU_TAG.ENTITY_COLUMN);
		strip = aStrip();
		openStrip(strip, IMPORTED_VIEWS, []);
	});

	/** Waits for a task, by which each microtask of a reconcile, its loads and its views' definitions has run. */

	it("request creates exactly one pane per derived id; re-request is idempotent", async () => {
		requestPane({ paneType: "component", tag: SHU_TAG.UNIFICATION, label: "A" });
		requestPane({ paneType: "component", tag: SHU_TAG.UNIFICATION, label: "A" });
		await nextTask();
		expect(document.querySelectorAll(SHU_TAG.COLUMN_PANE)).toHaveLength(1);
	});

	it("adds one history entry for the panes a reader opens in one activation, and restores Back's address without adding one", async () => {
		restorePanes();
		await nextTask();
		const opened = history.length;
		requestPane({ paneType: "component", tag: SHU_TAG.MONITOR_COLUMN, label: "M" });
		requestPane({ paneType: "component", tag: SHU_TAG.UNIFICATION, label: "A" });
		await nextTask();
		expect(history.length, "the two requests of one task add one entry").toBe(opened + 1);
		const beforeGraph = getHash();
		// The entry of the first activation closes in the task after its write, as a reader's next press arrives in a later task.
		await nextTask();
		requestPane({ paneType: "component", tag: SHU_TAG.POLYMORPHIC_GRAPH_VIEW, label: "G" });
		await nextTask();
		expect(history.length, "a request of a later task adds its own entry").toBe(opened + 2);
		const arrival = new Promise((resolve) => window.addEventListener("hashchange", resolve, { once: true }));
		history.back();
		await arrival;
		await nextTask();
		expect(getHash()).toBe(beforeGraph);
		expect(Array.from(document.querySelectorAll(SHU_TAG.COLUMN_PANE), (p) => (p as HTMLElement).dataset.columnKey)).toEqual([SHU_TAG.MONITOR_COLUMN, SHU_TAG.UNIFICATION]);
		expect(history.length, "the restore replaces the entry Back arrived at").toBe(opened + 2);
	});

	it("dismiss removes the pane and the col= entry from the hash", async () => {
		requestPane({ paneType: "component", tag: SHU_TAG.MONITOR_COLUMN, label: "M" });
		await nextTask();
		expect(document.querySelectorAll(SHU_TAG.COLUMN_PANE)).toHaveLength(1);
		dismissPane(SHU_TAG.MONITOR_COLUMN);
		await nextTask();
		expect(document.querySelectorAll(SHU_TAG.COLUMN_PANE)).toHaveLength(0);
		expect(getHash()).not.toMatch(/col=shu-monitor-column/);
	});

	it("hash round-trip preserves the col= set", async () => {
		changeHash("#?col=shu-polymorphic-graph-view&col=shu-monitor-column&active=shu-monitor-column", HASH_WRITE.replacement);
		restorePanes();
		await nextTask();
		const cols = new URLSearchParams(getHash().slice(2)).getAll("col").sort();
		expect(cols).toEqual([SHU_TAG.MONITOR_COLUMN, SHU_TAG.POLYMORPHIC_GRAPH_VIEW]);
	});

	it("an arrival naming panes keeps them where the saved layout names others (regression)", async () => {
		// The last page left a layout naming the graph and the monitor. This arrival names a pane of its own: a shared
		// link, not a recreated frame. The boot must not queue the saved layout over the panes the address names.
		pagePreferences().write(SHU_TAG.COLUMN_PANE, LAYOUT_KEY, () => ({ hash: "#?col=shu-polymorphic-graph-view&col=shu-monitor-column" }));
		changeHash("#?col=shu-unification", HASH_WRITE.replacement);
		openStrip(aStrip(), IMPORTED_VIEWS, []);
		restorePanes();
		await nextTask();
		const cols = new URLSearchParams(getHash().slice(2)).getAll("col");
		expect(cols).toEqual([SHU_TAG.UNIFICATION]);
		expect(document.querySelector(`${SHU_TAG.COLUMN_PANE} > ${SHU_TAG.UNIFICATION}`)).not.toBeNull();
	});

	it("restores the saved layout's panes onto an arrival that names a type and no pane, and keeps the type", async () => {
		pagePreferences().write(SHU_TAG.COLUMN_PANE, LAYOUT_KEY, () => ({ hash: "#?label=StandingQuery&col=shu-unification&active=shu-unification" }));
		changeHash("#?label=Invalidation", HASH_WRITE.replacement);
		openStrip(aStrip(), IMPORTED_VIEWS, []);
		restorePanes();
		await nextTask();
		const params = new URLSearchParams(getHash().slice(2));
		expect(params.get("label")).toBe("Invalidation");
		expect(params.getAll("col")).toEqual([SHU_TAG.UNIFICATION]);
		expect(params.get("active")).toBe(SHU_TAG.UNIFICATION);
	});

	it("a boot column activation BEFORE fromHash must not strip the restored col= views (regression)", async () => {
		// A reloaded URL carries two restored views and a remembered active pane.
		changeHash("#?col=shu-polymorphic-graph-view&col=shu-unification&active=shu-unification", HASH_WRITE.replacement);
		// The app activates the query column on start (app.ts), which fires setActivePane BEFORE the first fromHash.
		// That write must be suppressed, writing a still-empty `desired` would delete every col= entry.
		activatePane("query");
		expect(new URLSearchParams(getHash().slice(2)).getAll("col").sort()).toEqual([SHU_TAG.POLYMORPHIC_GRAPH_VIEW, SHU_TAG.UNIFICATION]);
		// fromHash then restores both panes (and the remembered active pane), col= intact.
		restorePanes();
		await nextTask();
		const ids = Array.from(document.querySelectorAll(SHU_TAG.COLUMN_PANE))
			.map((p) => (p as HTMLElement).dataset.columnKey)
			.sort();
		expect(ids).toEqual([SHU_TAG.POLYMORPHIC_GRAPH_VIEW, SHU_TAG.UNIFICATION]);
		const cols = new URLSearchParams(getHash().slice(2)).getAll("col").sort();
		expect(cols).toEqual([SHU_TAG.POLYMORPHIC_GRAPH_VIEW, SHU_TAG.UNIFICATION]);
	});

	it("re-request with data updates the live child's products", async () => {
		requestPane({ paneType: "component", tag: SHU_TAG.UNIFICATION, label: "A" });
		await nextTask();
		requestPane({ paneType: "component", tag: SHU_TAG.UNIFICATION, label: "A", data: { satisfiedDomains: [], forward: [], goals: [] } });
		await nextTask();
		const child = document.querySelector(`${SHU_TAG.COLUMN_PANE} > *`) as HTMLElement & { products?: Record<string, unknown> };
		expect(child.products).toEqual({ satisfiedDomains: [], forward: [], goals: [] });
	});

	it("a pane requested again from the pane before it keeps its place and takes the data the request carries", async () => {
		requestPane({ paneType: "component", tag: SHU_TAG.POLYMORPHIC_GRAPH_VIEW, label: "G" });
		requestPane({ paneType: "component", tag: SHU_TAG.UNIFICATION, label: "A", data: { goals: ["first"] } });
		await nextTask();
		const graphPane = document.querySelector(`${SHU_TAG.COLUMN_PANE}[data-column-key="shu-polymorphic-graph-view"]`) as HTMLElement;
		requestPaneFrom(graphPane, { paneType: "component", tag: SHU_TAG.UNIFICATION, label: "A", data: { goals: ["second"] } }, false);
		await nextTask();
		const child = document.querySelector(`${SHU_TAG.COLUMN_PANE}[data-column-key="shu-unification"] > *`) as HTMLElement & { products?: Record<string, unknown> };
		expect(child.products).toEqual({ goals: ["second"] });
	});

	it("malformed col= entries are skipped, not crashed-on", async () => {
		changeHash("#?col=Bad+Tag&col=shu-polymorphic-graph-view", HASH_WRITE.replacement);
		restorePanes();
		await nextTask();
		const cols = new URLSearchParams(getHash().slice(2)).getAll("col");
		expect(cols).toEqual([SHU_TAG.POLYMORPHIC_GRAPH_VIEW]);
	});

	it("shows a record's entry that names an id without its type as its refusal, which keeps the entry in the address", async () => {
		changeHash("#?col=e:m-1", HASH_WRITE.replacement);
		restorePanes();
		await nextTask();
		expect(refusalsIn(document.body), "the refusal's view is given the refusal and its remedy").toMatchObject([{ remedy: { do: OPEN_ADDRESS } }]);
		expect(new URLSearchParams(getHash().slice(2)).getAll("col")).toEqual(["e:m-1"]);
	});

	it("dismiss after open rewrites the hash so the closed pane's col= entry is gone", async () => {
		restorePanes(); // hydrate, production reads the reloaded hash on boot before any runtime open (changeHash is gated until then)
		requestPane({ paneType: "component", tag: SHU_TAG.POLYMORPHIC_GRAPH_VIEW, label: "G" });
		requestPane({ paneType: "component", tag: SHU_TAG.MONITOR_COLUMN, label: "M" });
		await nextTask();
		expect(new URLSearchParams(getHash().slice(2)).getAll("col").sort()).toEqual([SHU_TAG.MONITOR_COLUMN, SHU_TAG.POLYMORPHIC_GRAPH_VIEW]);
		dismissPane(SHU_TAG.POLYMORPHIC_GRAPH_VIEW);
		await nextTask();
		expect(new URLSearchParams(getHash().slice(2)).getAll("col")).toEqual([SHU_TAG.MONITOR_COLUMN]);
		expect(document.querySelectorAll(SHU_TAG.COLUMN_PANE)).toHaveLength(1);
	});

	it("rapid concurrent requests never duplicate a pane (race regression)", async () => {
		// Reconcile is async (awaits ensureLoaded / afterAttach). Until the in-flight
		// pass settles, more requests must NOT start a parallel reconcile.
		for (let i = 0; i < 6; i++) {
			requestPane({ paneType: "component", tag: SHU_TAG.POLYMORPHIC_GRAPH_VIEW, label: "G" });
			requestPane({ paneType: "component", tag: SHU_TAG.MONITOR_COLUMN, label: "M" });
		}
		await nextTask();
		const panes = Array.from(document.querySelectorAll(SHU_TAG.COLUMN_PANE)) as HTMLElement[];
		expect(panes).toHaveLength(2);
		expect(panes.map((p) => p.dataset.columnKey).sort()).toEqual([SHU_TAG.MONITOR_COLUMN, SHU_TAG.POLYMORPHIC_GRAPH_VIEW]);
	});

	it("reload-style fromHash with many col= entries never creates duplicates", async () => {
		changeHash("#?col=shu-polymorphic-graph-view&col=shu-monitor-column&col=shu-unification&col=shu-polymorphic-graph-view&col=shu-monitor-column", HASH_WRITE.replacement);
		restorePanes();
		await nextTask();
		const panes = Array.from(document.querySelectorAll(SHU_TAG.COLUMN_PANE)) as HTMLElement[];
		const ids = panes.map((p) => p.dataset.columnKey).sort();
		expect(ids).toEqual([SHU_TAG.MONITOR_COLUMN, SHU_TAG.POLYMORPHIC_GRAPH_VIEW, SHU_TAG.UNIFICATION]);
	});

	// Reload restore (the shu-self-test 13.3 Unification view failure): on reload an early view request (a step's products arriving before the hash is read) and
	// re-`request()`s the open view-panes (app.ts) BEFORE the boot `fromHash` reads the reloaded URL. The restore must
	// be deterministic regardless of that interleave: every col= entry in the reloaded hash mounts, and the restore doesn't drop one.
	const liveIds = () => Array.from(document.querySelectorAll(SHU_TAG.COLUMN_PANE)).map((p) => (p as HTMLElement).dataset.columnKey);
	const reloadInto = (hash: string): void => {
		reloadPage();
		document.body.innerHTML = "";
		changeHash(hash, HASH_WRITE.replacement); // the reloaded URL carries the hash from the start
		strip = aStrip();
		openStrip(strip, IMPORTED_VIEWS, []);
	};

	it("reload restores the Unification view from the hash it was written into during the session (13.3)", async () => {
		restorePanes(); // boot hydration on the empty initial URL
		requestPane({ paneType: "component", tag: SHU_TAG.MONITOR_COLUMN, label: "M" });
		requestPane({ paneType: "component", tag: SHU_TAG.UNIFICATION, label: "A" });
		await nextTask();
		const reloadedHash = getHash();
		expect(new URLSearchParams(reloadedHash.slice(2)).getAll("col")).toContain(SHU_TAG.UNIFICATION); // session hash carries it

		reloadInto(reloadedHash);
		restorePanes();
		await nextTask();
		expect(liveIds()).toContain(SHU_TAG.UNIFICATION);
	});

	it("reload boot order: an early view request re-requests view-panes BEFORE the boot fromHash: all hash panes still mount without a drop", async () => {
		const reloadedHash = "#?col=shu-monitor-column&col=shu-polymorphic-graph-view&col=shu-unification&col=shu-views-picker";
		reloadInto(reloadedHash);
		// the early request fires first, re-opening the same view-panes (app.ts eventStream handler) while hydrated is still false
		requestPane({ paneType: "component", tag: SHU_TAG.MONITOR_COLUMN, label: "M" });
		requestPane({ paneType: "component", tag: SHU_TAG.POLYMORPHIC_GRAPH_VIEW, label: "G" });
		requestPane({ paneType: "component", tag: SHU_TAG.UNIFICATION, label: "A" });
		requestPane({ paneType: "component", tag: SHU_TAG.VIEWS_PICKER, label: "V" });
		await nextTask();
		restorePanes(); // then the boot fromHash reads the reloaded URL
		await nextTask();
		const ids = liveIds().sort();
		expect(ids).toEqual([SHU_TAG.MONITOR_COLUMN, SHU_TAG.POLYMORPHIC_GRAPH_VIEW, SHU_TAG.UNIFICATION, SHU_TAG.VIEWS_PICKER]);
		expect(liveIds().filter((i) => i === SHU_TAG.UNIFICATION)).toHaveLength(1); // exactly one, without a dup
	});

	it("reload re-feed: an event re-requesting an already-restored pane after fromHash keeps it (without a remove/dup)", async () => {
		const reloadedHash = "#?col=shu-monitor-column&col=shu-unification";
		reloadInto(reloadedHash);
		restorePanes(); // boot restores from the hash first
		await nextTask();
		expect(liveIds()).toContain(SHU_TAG.UNIFICATION);
		// the event lands afterwards and re-feeds the live pane
		requestPane({ paneType: "component", tag: SHU_TAG.UNIFICATION, label: "A", data: { satisfiedDomains: [], forward: [], goals: [] } });
		await nextTask();
		expect(liveIds().filter((i) => i === SHU_TAG.UNIFICATION)).toHaveLength(1);
	});

	it("entity pane request → derived id, fires afterAttach hook", async () => {
		let opened: { id: string; label: string } | null = null;
		openStrip(
			strip,
			{
				load: () => Promise.resolve(),
				attach: {
					entity: (d) => {
						opened = { id: d.id, label: d.persistedAs };
					},
				},
			},
			[],
		);
		requestPane({ paneType: "entity", persistedAs: "Email", id: "msg-1" });
		await nextTask();
		expect(opened).toEqual({ id: "msg-1", label: "Email" });
		const pane = document.querySelector(SHU_TAG.COLUMN_PANE) as HTMLElement | null;
		expect(pane?.dataset.columnKey).toBe("e:Email:msg-1");
	});

	it("titles a record's pane by its record's title, leaving the active pane and the address as they are", async () => {
		requestPane({ paneType: "entity", persistedAs: "File", id: "677eba34" });
		requestPane({ paneType: "component", tag: SHU_TAG.MONITOR_COLUMN, label: "M" });
		await nextTask();
		const address = getHash();
		const pane = document.querySelector(`${SHU_TAG.COLUMN_PANE}[data-column-key="e:File:677eba34"]`);
		if (pane === null) throw new Error("the record's pane isn't open");
		relabelPane(pane, "invoice-jan2026.txt");
		await nextTask();
		expect(pane.getAttribute("label")).toBe("invoice-jan2026.txt");
		expect(activePane.get()).toBe(SHU_TAG.MONITOR_COLUMN);
		expect(getHash()).toBe(address);
	});

	it("requestFrom prunes every non-pinned pane to the right of the source (pane tracked + hash updated)", async () => {
		restorePanes(); // hydrate, production reads the reloaded hash on boot before any runtime open (changeHash is gated until then)
		requestPane({ paneType: "component", tag: SHU_TAG.POLYMORPHIC_GRAPH_VIEW, label: "G" });
		requestPane({ paneType: "component", tag: SHU_TAG.MONITOR_COLUMN, label: "M" });
		requestPane({ paneType: "component", tag: SHU_TAG.UNIFICATION, label: "A" });
		await nextTask();
		expect(document.querySelectorAll(SHU_TAG.COLUMN_PANE)).toHaveLength(3);
		const graphPane = Array.from(document.querySelectorAll(SHU_TAG.COLUMN_PANE)).find(
			(p) => (p as HTMLElement).dataset.columnKey === SHU_TAG.POLYMORPHIC_GRAPH_VIEW,
		) as HTMLElement;
		// Pass the source pane element directly. This is the path the app uses when it can hand the originating row/button to the pane controller, closest("shu-column-pane") resolves synchronously without depending on Event.composedPath validity.
		requestPaneFrom(graphPane, { paneType: "entity", persistedAs: "Email", id: "msg-1" }, false);
		await nextTask();
		const ids = Array.from(document.querySelectorAll(SHU_TAG.COLUMN_PANE)).map((p) => (p as HTMLElement).dataset.columnKey);
		expect(ids).toEqual([SHU_TAG.POLYMORPHIC_GRAPH_VIEW, "e:Email:msg-1"]);
		// And the URL hash (single source of truth for cross-reload column state) reflects the pruned set.
		const cols = new URLSearchParams(getHash().slice(2)).getAll("col");
		expect(cols).toEqual([SHU_TAG.POLYMORPHIC_GRAPH_VIEW, "e:Email:msg-1"]);
	});

	it("requestFrom from a child element inside the source pane prunes via element.closest", async () => {
		requestPane({ paneType: "component", tag: SHU_TAG.POLYMORPHIC_GRAPH_VIEW, label: "G" });
		requestPane({ paneType: "component", tag: SHU_TAG.MONITOR_COLUMN, label: "M" });
		await nextTask();
		const graphPane = Array.from(document.querySelectorAll(SHU_TAG.COLUMN_PANE)).find(
			(p) => (p as HTMLElement).dataset.columnKey === SHU_TAG.POLYMORPHIC_GRAPH_VIEW,
		) as HTMLElement;
		const inner = document.createElement("button");
		graphPane.appendChild(inner);
		requestPaneFrom(inner, { paneType: "entity", persistedAs: "Email", id: "msg-x" }, false);
		await nextTask();
		const ids = Array.from(document.querySelectorAll(SHU_TAG.COLUMN_PANE)).map((p) => (p as HTMLElement).dataset.columnKey);
		expect(ids).toEqual([SHU_TAG.POLYMORPHIC_GRAPH_VIEW, "e:Email:msg-x"]);
	});

	it("requestFrom from an element in a view's shadow root, nested twice, prunes every unpinned pane to the right of the view's pane", async () => {
		restorePanes();
		requestPane({ paneType: "component", tag: SHU_TAG.POLYMORPHIC_GRAPH_VIEW, label: "G" });
		requestPane({ paneType: "component", tag: SHU_TAG.MONITOR_COLUMN, label: "M" });
		requestPane({ paneType: "component", tag: SHU_TAG.UNIFICATION, label: "A" });
		await nextTask();
		const paneOf = (key: string) => {
			const pane = Array.from(document.querySelectorAll<HTMLElement>(SHU_TAG.COLUMN_PANE)).find((p) => p.dataset.columnKey === key);
			if (pane === undefined) throw new Error(`the strip doesn't hold the pane ${key}`);
			return pane;
		};
		paneOf(SHU_TAG.UNIFICATION).setAttribute("pinned", "true");
		// A link inside a card inside the index, as a press on a record of a view reaches the strip: two shadow roots deep.
		const view = document.createElement("div");
		paneOf(SHU_TAG.POLYMORPHIC_GRAPH_VIEW).appendChild(view);
		const card = document.createElement("div");
		view.attachShadow({ mode: "open" }).appendChild(card);
		const link = document.createElement("a");
		card.attachShadow({ mode: "open" }).appendChild(link);
		requestPaneFrom(link, { paneType: "entity", persistedAs: "Email", id: "msg-deep" }, false);
		await nextTask();
		const ids = () => Array.from(document.querySelectorAll<HTMLElement>(SHU_TAG.COLUMN_PANE)).map((p) => p.dataset.columnKey);
		expect(ids(), "the unpinned pane to the right closes, the pinned one stays").toEqual([SHU_TAG.POLYMORPHIC_GRAPH_VIEW, SHU_TAG.UNIFICATION, "e:Email:msg-deep"]);
		// A second press from the same view replaces the record's column, so the strip holds one column per press.
		requestPaneFrom(link, { paneType: "entity", persistedAs: "Email", id: "msg-next" }, false);
		await nextTask();
		expect(ids()).toEqual([SHU_TAG.POLYMORPHIC_GRAPH_VIEW, SHU_TAG.UNIFICATION, "e:Email:msg-next"]);
		expect(new URLSearchParams(getHash().slice(2)).getAll("col")).toEqual([SHU_TAG.POLYMORPHIC_GRAPH_VIEW, SHU_TAG.UNIFICATION, "e:Email:msg-next"]);
	});

	it("requestFrom honours pinned panes and addToSelection skips the prune (hash kept in sync)", async () => {
		restorePanes(); // hydrate, production reads the reloaded hash on boot before any runtime open (changeHash is gated until then)
		requestPane({ paneType: "component", tag: SHU_TAG.POLYMORPHIC_GRAPH_VIEW, label: "G" });
		requestPane({ paneType: "component", tag: SHU_TAG.MONITOR_COLUMN, label: "M" });
		requestPane({ paneType: "component", tag: SHU_TAG.UNIFICATION, label: "A" });
		await nextTask();
		const monitor = Array.from(document.querySelectorAll(SHU_TAG.COLUMN_PANE)).find((p) => (p as HTMLElement).dataset.columnKey === SHU_TAG.MONITOR_COLUMN) as HTMLElement;
		monitor.setAttribute("pinned", "true");
		const graphPane = Array.from(document.querySelectorAll(SHU_TAG.COLUMN_PANE)).find(
			(p) => (p as HTMLElement).dataset.columnKey === SHU_TAG.POLYMORPHIC_GRAPH_VIEW,
		) as HTMLElement;

		requestPaneFrom(graphPane, { paneType: "entity", persistedAs: "Email", id: "msg-2" }, false);
		await nextTask();
		const ids = Array.from(document.querySelectorAll(SHU_TAG.COLUMN_PANE)).map((p) => (p as HTMLElement).dataset.columnKey);
		// Pinned monitor survives; non-pinned Unification view that was to the right is dismissed.
		expect(ids).toContain(SHU_TAG.POLYMORPHIC_GRAPH_VIEW);
		expect(ids).toContain(SHU_TAG.MONITOR_COLUMN);
		expect(ids).toContain("e:Email:msg-2");
		expect(ids).not.toContain(SHU_TAG.UNIFICATION);
		const cols = new URLSearchParams(getHash().slice(2)).getAll("col");
		expect(cols).not.toContain(SHU_TAG.UNIFICATION);
		expect(cols).toContain(SHU_TAG.MONITOR_COLUMN);
		expect(cols).toContain("e:Email:msg-2");

		// addToSelection: do NOT prune anything; the existing entity column survives alongside the new one.
		requestPaneFrom(graphPane, { paneType: "entity", persistedAs: "Email", id: "msg-3" }, true);
		await nextTask();
		const afterAdd = Array.from(document.querySelectorAll(SHU_TAG.COLUMN_PANE)).map((p) => (p as HTMLElement).dataset.columnKey);
		expect(afterAdd).toContain("e:Email:msg-2");
		expect(afterAdd).toContain("e:Email:msg-3");
	});

	it("requestFrom keeps the axioms pane open, since it follows the active record a record's column makes", async () => {
		restorePanes();
		requestPane({ paneType: "component", tag: SHU_TAG.POLYMORPHIC_GRAPH_VIEW, label: "G" });
		requestPane({ paneType: "component", tag: SHU_TAG.GRAPH_SOURCE, label: "axioms" });
		await nextTask();
		const graphPane = Array.from(document.querySelectorAll(SHU_TAG.COLUMN_PANE)).find(
			(p) => (p as HTMLElement).dataset.columnKey === SHU_TAG.POLYMORPHIC_GRAPH_VIEW,
		) as HTMLElement;
		requestPaneFrom(graphPane, { paneType: "entity", persistedAs: "Email", id: "msg-4" }, false);
		await nextTask();
		expect(Array.from(document.querySelectorAll(SHU_TAG.COLUMN_PANE)).map((p) => (p as HTMLElement).dataset.columnKey)).toEqual([
			SHU_TAG.POLYMORPHIC_GRAPH_VIEW,
			SHU_TAG.GRAPH_SOURCE,
			"e:Email:msg-4",
		]);
	});

	const paneKeyed = (key: string) => Array.from(document.querySelectorAll(SHU_TAG.COLUMN_PANE)).find((p) => (p as HTMLElement).dataset.columnKey === key) as HTMLElement;
	const cols = () => new URLSearchParams(getHash().slice(2)).getAll("col");
	const dock = (key: string, docked: boolean) => paneKeyed(key).dispatchEvent(new CustomEvent("column-dock", { detail: { docked }, bubbles: true, composed: true }));

	/** A page with the Unification view as its pane, docked as declared and labelled Actions. */
	const withPagePane = () => {
		reloadPage();
		openStrip(strip, IMPORTED_VIEWS, [{ paneType: "component", tag: SHU_TAG.UNIFICATION, label: "Actions", docked: true }]);
	};

	it("docks a pane in the address, and docking another returns the first to the strip", async () => {
		restorePanes();
		requestPane({ paneType: "component", tag: SHU_TAG.MONITOR_COLUMN, label: "M" });
		requestPane({ paneType: "component", tag: SHU_TAG.POLYMORPHIC_GRAPH_VIEW, label: "G" });
		await nextTask();
		dock(SHU_TAG.MONITOR_COLUMN, true);
		await nextTask();
		expect(cols()).toEqual(["shu-monitor-column~dock", SHU_TAG.POLYMORPHIC_GRAPH_VIEW]);
		expect(paneKeyed(SHU_TAG.MONITOR_COLUMN).hasAttribute(PANE_IS.docked)).toBe(true);
		dock(SHU_TAG.POLYMORPHIC_GRAPH_VIEW, true);
		await nextTask();
		expect(cols(), "one pane is docked at a time").toEqual([SHU_TAG.MONITOR_COLUMN, "shu-polymorphic-graph-view~dock"]);
		expect(paneKeyed(SHU_TAG.MONITOR_COLUMN).hasAttribute(PANE_IS.docked), "the first pane is back in the strip").toBe(false);
		expect(paneKeyed(SHU_TAG.POLYMORPHIC_GRAPH_VIEW).hasAttribute(PANE_IS.docked)).toBe(true);
	});

	it("keeps a pane a reload names docked docked, and a re-request leaves it docked", async () => {
		changeHash("#?col=shu-monitor-column~dock", HASH_WRITE.replacement);
		restorePanes();
		await nextTask();
		expect(paneKeyed(SHU_TAG.MONITOR_COLUMN).hasAttribute(PANE_IS.docked)).toBe(true);
		requestPane({ paneType: "component", tag: SHU_TAG.MONITOR_COLUMN, label: "M" });
		await nextTask();
		expect(cols()).toEqual(["shu-monitor-column~dock"]);
	});

	it("holds a page pane as declared where the address doesn't name it, and names it in the address only where it stands otherwise", async () => {
		reloadPage();
		openStrip(strip, IMPORTED_VIEWS, [{ paneType: "component", tag: SHU_TAG.UNIFICATION, label: "Actions", docked: true }]);
		restorePanes();
		await nextTask();
		const page = paneKeyed(SHU_TAG.UNIFICATION);
		expect(page.hasAttribute(PANE_IS.docked), "docked, as declared").toBe(true);
		expect(page.getAttribute("closable"), "and it doesn't offer a close, since the page holds it either way").toBe("false");
		expect(cols(), "the address doesn't name a page pane that stands as declared").toEqual([]);
		dock(SHU_TAG.UNIFICATION, false);
		await nextTask();
		expect(cols(), "a page pane returned to the strip is named").toEqual([SHU_TAG.UNIFICATION]);
		changeHash("#?", HASH_WRITE.replacement);
		restorePanes();
		await nextTask();
		expect(paneKeyed(SHU_TAG.UNIFICATION).hasAttribute(PANE_IS.docked), "an address that doesn't name it docks it again").toBe(true);
	});

	it("doesn't make a page pane active, at a reload or when the active pane closes", async () => {
		withPagePane();
		changeHash("#?col=shu-monitor-column", HASH_WRITE.replacement);
		restorePanes();
		await nextTask();
		expect(activePane.get()).toBe(SHU_TAG.MONITOR_COLUMN);
		dismissPane(SHU_TAG.MONITOR_COLUMN);
		await nextTask();
		expect(activePane.get(), "the page pane isn't the pane left active").toBeNull();
	});

	it("a prune leaves a docked pane, and returns a page pane it closes to its place", async () => {
		withPagePane();
		changeHash("#?col=shu-polymorphic-graph-view&col=shu-monitor-column&col=shu-unification", HASH_WRITE.replacement);
		restorePanes();
		await nextTask();
		dock(SHU_TAG.MONITOR_COLUMN, true);
		await nextTask();
		requestPaneFrom(paneKeyed(SHU_TAG.POLYMORPHIC_GRAPH_VIEW), { paneType: "entity", persistedAs: "Email", id: "msg-4" }, false);
		await nextTask();
		const ids = Array.from(document.querySelectorAll(SHU_TAG.COLUMN_PANE)).map((p) => (p as HTMLElement).dataset.columnKey);
		expect(ids).toEqual([SHU_TAG.POLYMORPHIC_GRAPH_VIEW, SHU_TAG.MONITOR_COLUMN, SHU_TAG.UNIFICATION, "e:Email:msg-4"]);
		expect(paneKeyed(SHU_TAG.UNIFICATION).hasAttribute(PANE_IS.docked), "the page pane is docked again").toBe(true);
		expect(paneKeyed(SHU_TAG.MONITOR_COLUMN).hasAttribute(PANE_IS.docked), "and the pane docked before it is back in the strip").toBe(false);
	});

	it("returns a page pane the page closes to where it declares it, closed and unpinned, and returns the pane docked there to the strip", async () => {
		withPagePane();
		changeHash("#?col=shu-monitor-column&col=shu-unification", HASH_WRITE.replacement);
		restorePanes();
		await nextTask();
		const page = paneKeyed(SHU_TAG.UNIFICATION);
		expect(page.getAttribute("label"), "an address that names a page pane keeps the label the page declares").toBe("Actions");
		dock(SHU_TAG.MONITOR_COLUMN, true);
		await nextTask();
		page.toggleAttribute("pinned", true);
		dismissPane(SHU_TAG.UNIFICATION);
		await nextTask();
		expect(page.isConnected, "it stays in the page").toBe(true);
		expect(page.hasAttribute(PANE_IS.docked), "docked, as declared").toBe(true);
		expect(page.hasAttribute("pinned"), "and unpinned").toBe(false);
		expect(paneKeyed(SHU_TAG.MONITOR_COLUMN).hasAttribute(PANE_IS.docked), "the pane docked before it returns to the strip").toBe(false);
		expect(cols(), "the address doesn't name the page pane").toEqual([SHU_TAG.MONITOR_COLUMN]);
		page.toggleAttribute(PANE_IS.collapsed, false);
		dismissPane(SHU_TAG.UNIFICATION);
		await nextTask();
		expect(page.hasAttribute(PANE_IS.collapsed), "a page pane closed where it docks closes to its strip").toBe(true);
	});

	it("an open= link adds its pane to the live state instead of replacing it (a document's view link)", async () => {
		// Online: the arrival path is a real location change, canonicalized by view-hash's ingress listener
		// (registered at import, so it runs before the pane controller's) before any consumer reads the hash.
		reloadPage();
		installServedConduit("", requiredActionOf, heldOwnRootActions);
		changeHash("#?label=File&sort=dateModified&col=shu-monitor-column&active=shu-monitor-column", HASH_WRITE.replacement);
		restorePanes();
		await nextTask();

		// A document link doesn't hold the live state, so it names only the pane it opens. replaceState +
		// a dispatched hashchange is the arrival without jsdom's own async echo.
		history.replaceState(null, "", "#?open=shu-polymorphic-graph-view");
		window.dispatchEvent(new HashChangeEvent("hashchange"));
		await nextTask();

		const params = Address.hashParams(getHash());
		expect(params.get("label")).toBe("File"); // the query state survives the link
		expect(params.get("sort")).toBe("dateModified");
		expect(params.getAll("col").sort()).toEqual([SHU_TAG.MONITOR_COLUMN, SHU_TAG.POLYMORPHIC_GRAPH_VIEW]);
		expect(params.get("active")).toBe(SHU_TAG.POLYMORPHIC_GRAPH_VIEW); // the linked view is what the reader asked for
		expect(params.get("open")).toBeNull(); // canonicalized away
		reloadPage();
		offline();
	});
});
