// @vitest-environment jsdom
/**
 * shu-graph-query owns the query through the hash-backed viewQuery store. Its Index settings write the type, the sub-searches, the
 * class expression, the layout and the order to the store and the URL hash, a change of type keeps what the new type declares, and
 * the summary above the records states the type, the sub-searches and the order outside the settings, across layouts.
 */
import type { LitElement } from "lit";
import type { ShuChoices } from "./shu-choices.js";
import { declaringSteps, manualClock, newPage, persistedTypeDefinition, rowsDrawn, serveThePage, setupShuTest, stepsShown } from "../../test/setup.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TGraphQueryResult } from "@haibun/core/lib/quad-types.js";
import { QueryController } from "../controllers/query-controller.js";
import { selectAccessLevel, viewQuery } from "../controllers/view-query-controller.js";
import { HASH_WRITE } from "../controllers/hash-controller.js";
import { ViewQuerySchema } from "../domains/view-query.js";
import { installClock } from "../root.js";
import { READ_EARLIER } from "./load-renders.js";
import { ShuGraphQuery } from "./shu-graph-query.js";
import { buildConcernCatalog } from "@haibun/core/lib/domains/hypermedia.js";
import { mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import { SHU_TAG } from "../../domains/elements.js";
import { LinkRelations, Access, AccessQuery, type AccessLevel } from "@haibun/core/lib/domains/resources.js";
import { ORDER_DIRECTION } from "../derivations/index-query.js";
import { ServerUnreachable } from "@haibun/core/lib/rpc-wire.js";
import { CARD_KEY } from "@haibun/core/lib/steps/domains/card-projection.js";
import { quadObservation } from "@haibun/core/lib/steps/domains/quad-types.js";
import { recordIri } from "@haibun/core/lib/records/derivations/record-iri.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { callAgainSaid } from "./shu-refusal.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";

const make = () => new ShuGraphQuery();
/** The page of a search that finds the one file `id`. */
const onePage = (id: string): TGraphQueryResult => ({ vertices: [{ "@type": "File", "@id": recordIri("File", id), id }], total: 1, saturated: false });

/** Runs `test` with an index on a page whose actuality declares no type. */
async function withIndex(test: (el: ShuGraphQuery) => Promise<void>): Promise<void> {
	const services = setupShuTest({ dispatch: declaringSteps(() => stepsShown([], {}, buildConcernCatalog({}, []))) });
	const el = document.body.appendChild(make());
	try {
		await test(el);
	} finally {
		el.remove();
		services.teardown();
	}
}

describe("shu-graph-query → viewQuery", () => {
	beforeEach(() => {
		newPage();
		window.location.hash = "";
		viewQuery.hydrate("");
	});

	it("reads once at the level a reader chooses", async () => {
		const read = vi.spyOn(QueryController.prototype, "run").mockResolvedValue(onePage("door-note"));
		viewQuery.set({ q: "door" }, HASH_WRITE.replacement);
		await withIndex(async () => {
			await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
			selectAccessLevel(Access.private);
			await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
			await new Promise((turn) => setTimeout(turn));
			expect(read.mock.calls.map(([payload]) => payload.accessLevel)).toEqual([AccessQuery.all, Access.private]);
		});
	});

	it("drops the rows of the previous search while the next search is in flight", async () => {
		const page = (id: string) => ({ vertices: [{ "@type": "File", id }], total: 1, saturated: false }) as unknown as TGraphQueryResult;
		const next = Promise.withResolvers<TGraphQueryResult>();
		vi.spyOn(QueryController.prototype, "run").mockResolvedValueOnce(page("door-note")).mockReturnValueOnce(next.promise);
		const el = make();
		const rows = () => (el as unknown as { results: Array<{ id: string }> }).results.map(({ id }) => id);
		viewQuery.set({ q: "door" }, HASH_WRITE.replacement);
		await el.executeQuery();
		expect(rows()).toEqual(["door-note"]);
		viewQuery.set({ q: "invoice" }, HASH_WRITE.replacement);
		const searched = el.executeQuery();
		await vi.waitFor(() => expect(rows(), "a row of the search for door isn't listed while the search for invoice is in flight").toEqual([]));
		next.resolve(page("invoice"));
		await searched;
		expect(rows()).toEqual(["invoice"]);
	});

	it("gives its table the dropped rows while the next search is in flight, so a row of the previous search isn't pressed", async () => {
		const catalog = buildConcernCatalog(mapDefinitionsToDomains([persistedTypeDefinition("Memo")], resolveOrigin), []);
		const services = setupShuTest({ dispatch: declaringSteps(() => stepsShown([], {}, catalog)) });
		const page = { vertices: [{ "@type": "Memo", id: "door-note" }], total: 1, saturated: false } as unknown as TGraphQueryResult;
		vi.spyOn(QueryController.prototype, "run")
			.mockResolvedValueOnce(page)
			.mockReturnValueOnce(new Promise(() => undefined));
		viewQuery.set({ q: "door" }, HASH_WRITE.replacement);
		const el = document.body.appendChild(make());
		try {
			await el.loadMetadata();
			await el.executeQuery();
			await el.updateComplete;
			const table = el.shadowRoot?.querySelector(SHU_TAG.RESULT_TABLE) as (LitElement & { setSource(source: unknown): void }) | null;
			if (table === null) throw new Error("the index doesn't hold its table");
			await rowsDrawn(table);
			const given = vi.spyOn(table, "setSource");
			viewQuery.set({ q: "invoice" }, HASH_WRITE.replacement);
			void el.executeQuery();
			await vi.waitFor(() => expect(given, "the table is given the rows of the search for invoice, none yet").toHaveBeenCalledTimes(1));
			await rowsDrawn(table);
		} finally {
			el.remove();
			services.teardown();
		}
	});

	it("leaves its rows as they are where a reader chooses the level it already reads at", async () => {
		const read = vi.spyOn(QueryController.prototype, "run").mockResolvedValue(onePage("door-note"));
		viewQuery.set({ q: "door", access: Access.public }, HASH_WRITE.replacement);
		await withIndex(async () => {
			await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
			selectAccessLevel(Access.public);
			await new Promise((turn) => setTimeout(turn));
			expect(read, "the query is read once").toHaveBeenCalledTimes(1);
		});
	});

	it("reads a level stated while the query is being read at another, and drops that read's rows", async () => {
		const first = Promise.withResolvers<TGraphQueryResult>();
		const read = vi.spyOn(QueryController.prototype, "run").mockReturnValueOnce(first.promise).mockResolvedValueOnce(onePage("kept-privately"));
		viewQuery.set({ q: "door", access: Access.public }, HASH_WRITE.replacement);
		await withIndex(async (el) => {
			const rows = () => (el as unknown as { results: Array<{ id: string }> }).results.map(({ id }) => id);
			await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
			selectAccessLevel(Access.private);
			await vi.waitFor(() => expect(read.mock.calls.map(([payload]) => payload.accessLevel)).toEqual([Access.public, Access.private]));
			first.resolve(onePage("open"));
			await vi.waitFor(() => expect(rows()).toEqual(["kept-privately"]));
		});
	});

	it("doesn't show the rows of a query read while the address stops naming a type or a search", async () => {
		const first = Promise.withResolvers<TGraphQueryResult>();
		const read = vi.spyOn(QueryController.prototype, "run").mockReturnValueOnce(first.promise);
		const el = make();
		viewQuery.set({ q: "door" }, HASH_WRITE.replacement);
		void el.executeQuery();
		await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
		viewQuery.set({ q: null }, HASH_WRITE.replacement);
		await el.executeQuery();
		first.resolve({ vertices: [{ "@type": "File", id: "door-note" }], total: 1, saturated: false } as unknown as TGraphQueryResult);
		await new Promise((turn) => setTimeout(turn));
		expect((el as unknown as { results: unknown[] }).results).toEqual([]);
	});

	it("restoring a recorded search sets the store to its query", () => {
		const el = make();
		el.restoreSearch(ViewQuerySchema.parse({ q: "INBOX", label: "Email" }));
		expect([viewQuery.current.q, viewQuery.current.label]).toEqual(["INBOX", "Email"]);
	});

	it("keeps layout controls in its column's settings, which stay shown when a query is refused", async () => {
		const catalog = buildConcernCatalog(mapDefinitionsToDomains([persistedTypeDefinition("Memo")], resolveOrigin), []);
		const services = setupShuTest({ dispatch: declaringSteps(() => stepsShown([], {}, catalog)) });
		const read = vi.spyOn(QueryController.prototype, "run").mockResolvedValue({ vertices: [], total: 0, saturated: false });
		viewQuery.set({ label: "Memo" }, HASH_WRITE.replacement);
		const el = document.body.appendChild(make());
		const layout = (shown: string) => el.shadowRoot?.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["query-layout"](shown))) ?? undefined;
		try {
			await el.loadMetadata();
			await el.executeQuery();
			await el.updateComplete;
			expect(el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["index-settings"]))).toBeNull();
			el.applyTapAction("settings");
			await el.updateComplete;
			layout("cards")?.click();
			await el.executeQuery();
			await vi.waitFor(() => expect(customElements.get(SHU_TAG.RECORD_STREAM)).toBeDefined());
			await el.updateComplete;
			expect(viewQuery.current.layout).toBe("cards");
			expect(layout("cards")?.getAttribute("aria-pressed")).toBe("true");
			read.mockRejectedValueOnce(new Error("the query was refused"));
			layout("table")?.click();
			await el.executeQuery();
			await el.updateComplete;
			await vi.waitFor(() => expect(el.shadowRoot?.querySelector(SHU_TAG.REFUSAL)?.shadowRoot?.textContent).toContain("the query was refused"));
			expect(layout("table")?.getAttribute("aria-pressed")).toBe("true");
		} finally {
			el.remove();
			services.teardown();
		}
	});

	it("keeps a refusal in place while a change reads the same query again, and shows the rows that read returns", async () => {
		const catalog = buildConcernCatalog(mapDefinitionsToDomains([persistedTypeDefinition("Memo")], resolveOrigin), []);
		const services = setupShuTest({ dispatch: declaringSteps(() => stepsShown([], {}, catalog)) });
		const next = Promise.withResolvers<TGraphQueryResult>();
		const read = vi.spyOn(QueryController.prototype, "run").mockRejectedValueOnce(new Error("the tasks form a cycle")).mockReturnValueOnce(next.promise);
		viewQuery.set({ q: "door" }, HASH_WRITE.replacement);
		const el = document.body.appendChild(make());
		const refusal = () => el.shadowRoot?.querySelector(SHU_TAG.REFUSAL);
		try {
			await el.loadMetadata();
			await el.executeQuery();
			await el.updateComplete;
			const refused = refusal();
			expect(refused).toBeInstanceOf(HTMLElement);
			const again = el.executeQuery();
			await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
			await el.updateComplete;
			expect(refusal(), "the same refusal shows while the read is under way").toBe(refused);
			next.resolve({ vertices: [{ "@type": "Memo", id: "door-note" }], total: 1, saturated: false } as unknown as TGraphQueryResult);
			await again;
			await el.updateComplete;
			expect(refusal()).toBeNull();
		} finally {
			el.remove();
			services.teardown();
		}
	});

	it("keeps its rows under the refusal of a read a change made, and shows what the read after the stream opens again returns", async () => {
		const catalog = buildConcernCatalog(mapDefinitionsToDomains([persistedTypeDefinition("Memo")], resolveOrigin), []);
		const time = manualClock(0);
		installClock(time.clock);
		const services = setupShuTest({ dispatch: declaringSteps(() => stepsShown([], {}, catalog)) });
		const page = (...ids: string[]) => ({ vertices: ids.map((id) => ({ "@type": "Memo", id })), total: ids.length, saturated: false }) as unknown as TGraphQueryResult;
		vi.spyOn(QueryController.prototype, "run")
			.mockResolvedValueOnce(page("door-note"))
			.mockRejectedValueOnce(new Error("the store is closed"))
			.mockResolvedValueOnce(page("door-note", "window-note"));
		viewQuery.set({ label: "Memo" }, HASH_WRITE.replacement);
		const el = document.body.appendChild(make());
		const shown = () => ({
			rows: (el as unknown as { results: Array<{ id: string }> }).results.map(({ id }) => id),
			earlier: el.shadowRoot?.textContent.includes(READ_EARLIER),
			refusal: el.shadowRoot?.querySelector<HTMLElement & { refusal: { error: string } }>(SHU_TAG.REFUSAL)?.refusal.error,
			table: el.shadowRoot?.querySelector(SHU_TAG.RESULT_TABLE) !== null,
		});
		const readAgain = async (): Promise<void> => {
			await time.idle();
			await el.updateComplete;
		};
		try {
			await el.loadMetadata();
			await el.executeQuery();
			await readAgain();
			expect(shown()).toEqual({ rows: ["door-note"], earlier: false, refusal: undefined, table: true });
			services.emit(quadObservation("q-memo", 1, [{ accessLevel: Access.private, subject: "window-note", predicate: "name", object: "x", namedGraph: "Memo", timestamp: 1 }]));
			await readAgain();
			expect(shown(), "the rows of the read before").toEqual({ rows: ["door-note"], earlier: true, refusal: "the store is closed", table: true });
			services.eventStream.disconnect();
			services.eventStream.reconnect();
			await readAgain();
			expect(shown()).toEqual({ rows: ["door-note", "window-note"], earlier: false, refusal: undefined, table: true });
		} finally {
			el.remove();
			services.teardown();
		}
	});

	it("reads its rows again where a record it shows moves to a level its query doesn't select, and never shows the record at that level", async () => {
		const catalog = buildConcernCatalog(mapDefinitionsToDomains([persistedTypeDefinition("Memo")], resolveOrigin), []);
		const time = manualClock(0);
		installClock(time.clock);
		const services = setupShuTest({ dispatch: declaringSteps(() => stepsShown([], {}, catalog)) });
		const page = (...rows: Record<string, unknown>[]) =>
			({ vertices: rows.map((row) => ({ "@type": "Memo", ...row })), total: rows.length, saturated: false }) as unknown as TGraphQueryResult;
		const read = vi.spyOn(QueryController.prototype, "run").mockResolvedValueOnce(page({ id: "door-note", name: "a door" }, { id: "open-note", name: "a window" }));
		viewQuery.set({ label: "Memo", access: Access.public }, HASH_WRITE.replacement);
		const el = document.body.appendChild(make());
		const names = () => (el as unknown as { results: Array<{ name: string }> }).results.map(({ name }) => name);
		const states = (subject: string, accessLevel: AccessLevel, name: string) =>
			services.emit(quadObservation(`q-${subject}-${name}`, 1, [{ accessLevel, subject, predicate: "name", object: name, namedGraph: "Memo", timestamp: 1 }]));
		try {
			await el.loadMetadata();
			await el.executeQuery();
			expect(names()).toEqual(["a door", "a window"]);
			states("open-note", Access.public, "a wide window");
			states("kept-note", Access.private, "a record it doesn't show");
			await time.idle();
			expect(names(), "a record at the query's level changes in place").toEqual(["a door", "a wide window"]);
			expect(read, "a record at another level that it doesn't show leaves its rows as they are").toHaveBeenCalledTimes(1);
			const again = Promise.withResolvers<TGraphQueryResult>();
			read.mockReturnValueOnce(again.promise);
			states("door-note", Access.private, "a private word");
			await vi.waitFor(async () => {
				await time.idle();
				expect(read).toHaveBeenCalledTimes(2);
			});
			expect(names(), "while the rows are read again").toEqual(["a door", "a wide window"]);
			expect(JSON.stringify(el.summarizeForContext()), "what a model is told of the view").not.toContain("a private word");
			expect(el.summaryLevel).toBe(Access.public);
			again.resolve(page({ id: "open-note", name: "a wide window" }));
			await vi.waitFor(() => expect(names()).toEqual(["a wide window"]));
		} finally {
			el.remove();
			services.teardown();
		}
	});

	it("names the failed graphQuery call in its read again and re-runs the query when pressed", async () => {
		vi.restoreAllMocks();
		const GRAPH_QUERY = { method: "GraphStepper-graphQuery", stepperName: "GraphStepper", stepName: "graphQuery", pattern: "graphQuery" };
		const catalog = buildConcernCatalog(mapDefinitionsToDomains([persistedTypeDefinition("Email")], resolveOrigin), []);
		const shown = declaringSteps(() => stepsShown([GRAPH_QUERY], {}, catalog));
		let queries = 0;
		const row = { "@type": "Email", id: "m1", generatedAtTime: "2026-12-01T10:00:00.000Z", accessLevel: "private" };
		const services = setupShuTest({
			dispatch: (method, params, link) => {
				if (method !== GRAPH_QUERY.method) return shown(method, params, link);
				queries++;
				if (queries === 1) throw new ServerUnreachable(`/rpc/${method}`, new TypeError("Failed to fetch"));
				return { vertices: [row], total: 1, saturated: false };
			},
		});
		serveThePage();
		viewQuery.set({ q: "door" }, HASH_WRITE.replacement);
		const el = document.body.appendChild(make());
		try {
			await el.loadMetadata();
			await el.executeQuery();
			await el.updateComplete;
			const refusal = el.shadowRoot?.querySelector(SHU_TAG.REFUSAL) as (Element & { updateComplete: Promise<unknown> }) | null;
			if (refusal === null) throw new Error("expected a refusal after the first query failed");
			await refusal.updateComplete;
			const control = refusal.shadowRoot?.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["refusal-remedy"]));
			expect(control?.tagName).toBe("BUTTON");
			expect(control?.textContent).toBe(callAgainSaid(GRAPH_QUERY.method));
			control?.click();
			await vi.waitFor(() => {
				expect(queries).toBe(2);
				expect(el.shadowRoot?.querySelector(SHU_TAG.REFUSAL)).toBeNull();
			});
			expect((el as unknown as { results: Array<{ id: string }> }).results.map(({ id }) => id)).toEqual(["m1"]);
		} finally {
			el.remove();
			services.teardown();
		}
	});

	describe("an address that names neither a type nor a search", () => {
		/** The types of the catalog, with the second marked as instrumentation, which the index hides behind a chip. */
		const held = buildConcernCatalog(mapDefinitionsToDomains([persistedTypeDefinition("Memo"), persistedTypeDefinition("Audit")], resolveOrigin), []);
		const catalog = {
			...held,
			persisted: Object.fromEntries(Object.entries(held.persisted).map(([label, concern]) => [label, { ...concern, instrumentation: label === "Audit" }])),
		};

		it("lists the types as links to them, hides the instrumentation group behind a chip, and doesn't refuse", async () => {
			const services = setupShuTest({ dispatch: declaringSteps(() => stepsShown([], {}, catalog)) });
			const read = vi.spyOn(QueryController.prototype, "run");
			viewQuery.hydrate("#?");
			const el = document.body.appendChild(make());
			const listed = () =>
				[...(el.shadowRoot?.querySelectorAll(targetSelector(SHU_TARGETS["address-type"]("Memo")) + "," + targetSelector(SHU_TARGETS["address-type"]("Audit"))) ?? [])].map((link) =>
					link.getAttribute("data-concern-key"),
				);
			try {
				await el.loadMetadata();
				await el.executeQuery();
				await el.updateComplete;
				expect(read, "no query is sent").not.toHaveBeenCalled();
				expect(el.shadowRoot?.querySelector(SHU_TAG.REFUSAL), "the index doesn't refuse").toBeNull();
				expect(listed()).toEqual(["Memo"]);
				const chips = el.shadowRoot?.querySelector(SHU_TAG.CHIP_GROUP) as (HTMLElement & { updateComplete: Promise<unknown> }) | null;
				await chips?.updateComplete;
				const box = chips?.shadowRoot?.querySelector<HTMLInputElement>(targetSelector(SHU_TARGETS["index-type-group"]("instrumentation")));
				expect(box?.checked, "the group's box is unticked until a reader shows its types").toBe(false);
				box?.click();
				await el.updateComplete;
				expect(listed()).toEqual(["Memo", "Audit"]);
			} finally {
				el.remove();
				services.teardown();
			}
		});
	});

	describe("its Index settings", () => {
		/** The folder each record is filed in, whose values the sub-searches offer, and a subject a written expression names. */
		const FILED = { folder: LinkRelations.CONTEXT.rel, subject: LinkRelations.NAME.rel };
		const SELECT_VALUES = { method: "GraphSourceStepper-getSelectValues", stepperName: "GraphSourceStepper", stepName: "getSelectValues", pattern: "getSelectValues" };
		const catalog = buildConcernCatalog(mapDefinitionsToDomains([persistedTypeDefinition("Email", { properties: FILED }), persistedTypeDefinition("Memo")], resolveOrigin), []);
		/** How many times the index read the values its sub-searches offer. */
		let valueReads = 0;
		const byTarget = <T extends Element>(el: ShuGraphQuery, target: string) => el.shadowRoot?.querySelector<T>(targetSelector(target)) ?? undefined;

		/** The index of `hash`, read and with its settings shown. */
		async function anIndex(hash: string) {
			const shown = declaringSteps(() => stepsShown([SELECT_VALUES], {}, catalog));
			const services = setupShuTest({
				dispatch: (method, params, link) => {
					if (method !== SELECT_VALUES.method) return shown(method, params, link);
					valueReads++;
					return { values: { folder: ["INBOX", "Sent"].map((folder) => ({ value: folder, label: folder })) } };
				},
			});
			// A card page holds one private email, and a table page is empty, so a table doesn't render a row after the page's teardown.
			const card = { "@type": "Email", id: "m1", generatedAtTime: "2026-12-01T10:00:00.000Z", accessLevel: "private", [CARD_KEY]: { refs: {} } };
			serveThePage();
			vi.spyOn(QueryController.prototype, "run").mockImplementation(
				async (payload) => (payload.present === undefined ? { vertices: [], total: 0, saturated: false } : { vertices: [card], total: 1, saturated: false }) as TGraphQueryResult,
			);
			window.location.hash = hash;
			viewQuery.hydrate(hash);
			const el = document.body.appendChild(make());
			await el.loadMetadata();
			await el.executeQuery();
			el.applyTapAction("settings");
			await vi.waitFor(() => expect(byTarget(el, SHU_TARGETS["sub-search"]("folder"))).toBeDefined());
			/** Ends the index once its last read and render settle, so a render doesn't follow the page's teardown. */
			const done = async (): Promise<void> => {
				await el.executeQuery();
				await el.updateComplete;
				el.remove();
				services.teardown();
			};
			return { el, done, services };
		}
		const summary = (el: ShuGraphQuery) => byTarget(el, SHU_TARGETS["query-summary"])?.textContent.replace(/\s+/g, " ").trim();

		it("states a count being read within the summary's line, so the settings under it keep their place", async () => {
			const { el, done } = await anIndex("#?label=Email");
			const next = Promise.withResolvers<TGraphQueryResult>();
			vi.spyOn(QueryController.prototype, "run").mockReturnValue(next.promise);
			try {
				viewQuery.set({ q: "door" }, HASH_WRITE.replacement);
				const searched = el.executeQuery();
				await vi.waitFor(() => expect(summary(el)).toContain("Reading the records…"));
				expect(byTarget(el, SHU_TARGETS["query-summary"])?.querySelector("div"), "a block in the line").toBeNull();
				next.resolve({ vertices: [], total: 0, saturated: false });
				await searched;
			} finally {
				next.resolve({ vertices: [], total: 0, saturated: false });
				await done();
			}
		});

		it("offers the type's declared sortable fields, writes the order and its direction, and states them in the summary in every layout", async () => {
			const { el, done } = await anIndex("#?label=Email");
			try {
				const sort = byTarget<HTMLSelectElement>(el, SHU_TARGETS["query-sort"]);
				expect([...(sort?.options ?? [])].map((option) => option.value)).toEqual(catalog.persisted.Email?.sortable);
				expect(summary(el)).toContain(`generatedAtTime ${ORDER_DIRECTION.desc}`);
				byTarget<HTMLButtonElement>(el, SHU_TARGETS["query-order"]("asc"))?.click();
				await el.updateComplete;
				expect(new URLSearchParams(window.location.hash.slice(2)).get("order")).toBe("asc");
				expect(summary(el)).toContain(`generatedAtTime ${ORDER_DIRECTION.asc}`);
				byTarget<HTMLButtonElement>(el, SHU_TARGETS["query-layout"]("cards"))?.click();
				await el.executeQuery();
				await vi.waitFor(() => expect(customElements.get(SHU_TAG.RECORD_STREAM)).toBeDefined());
				await el.updateComplete;
				expect([viewQuery.current.layout, viewQuery.current.order]).toEqual(["cards", "asc"]);
				expect(summary(el), "the order holds across a layout").toContain(`generatedAtTime ${ORDER_DIRECTION.asc}`);
				expect(summary(el), "the records' one level, stated once").toContain("private");
			} finally {
				await done();
			}
		});

		it("adds a history entry for a change of order and of layout, and reads the query of the address Back arrives at", async () => {
			const { el, done } = await anIndex("#?label=Email");
			const nextTask = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0));
			try {
				await nextTask();
				const opened = history.length;
				byTarget<HTMLButtonElement>(el, SHU_TARGETS["query-order"]("asc"))?.click();
				expect(history.length, "a change of order adds an entry").toBe(opened + 1);
				await nextTask();
				byTarget<HTMLButtonElement>(el, SHU_TARGETS["query-layout"]("cards"))?.click();
				expect(history.length, "a change of layout adds an entry").toBe(opened + 2);
				const arrival = new Promise((resolve) => window.addEventListener("hashchange", resolve, { once: true }));
				history.back();
				await arrival;
				expect([viewQuery.current.layout, viewQuery.current.order], "Back returns to the order before the layout changed").toEqual([null, "asc"]);
				expect(history.length, "an arrival doesn't add an entry").toBe(opened + 2);
			} finally {
				await done();
			}
		});

		it("writes a sub-search as a value restriction of the class expression, beside the expression a reader wrote, and states it outside the settings", async () => {
			const { el, done } = await anIndex(`#?label=Email&x=${encodeURIComponent('subject value "Minutes"')}`);
			try {
				const folder = byTarget<ShuChoices>(el, SHU_TARGETS["sub-search"]("folder"));
				if (folder === undefined) throw new Error("the settings don't offer the folder's sub-search");
				await folder.updateComplete;
				folder.shadowRoot?.querySelector<HTMLInputElement>('input[value="INBOX"]')?.click();
				await el.updateComplete;
				expect(viewQuery.current.x).toBe('(subject value "Minutes") and (folder value "INBOX")');
				expect(byTarget<HTMLInputElement>(el, SHU_TARGETS.expression)?.value, "the expression a reader wrote").toBe('subject value "Minutes"');
				expect(summary(el)).toContain("folder: INBOX");
			} finally {
				await done();
			}
		});

		it("opens the control each part of the summary states: a sub-search's, the written expression's and the order's", async () => {
			const { el, done } = await anIndex(`#?label=Email&x=${encodeURIComponent('(subject value "Minutes") and (folder value "INBOX")')}`);
			try {
				el.applyTapAction("settings");
				await el.updateComplete;
				expect(byTarget(el, SHU_TARGETS["index-settings"]), "the settings are closed").toBeUndefined();
				const settings: Array<[string, string]> = [
					["sub-search-folder", SHU_TARGETS["sub-search"]("folder")],
					["expression", SHU_TARGETS.expression],
					["query-sort", SHU_TARGETS["query-sort"]],
				];
				for (const [part, setting] of settings) {
					byTarget<HTMLButtonElement>(el, SHU_TARGETS["query-summary-part"](part))?.click();
					await vi.waitFor(() => expect(el.shadowRoot?.activeElement?.matches(targetSelector(setting))).toBe(true));
					expect(byTarget(el, SHU_TARGETS["index-settings"]), "the part opens the settings").toBeDefined();
				}
			} finally {
				await done();
			}
		});

		it("reads its sub-searches' values again where a batch changes a record of its type, since a write can add a value", async () => {
			const { done, services } = await anIndex("#?label=Email");
			try {
				const before = valueReads;
				services.eventStream.emit(
					quadObservation("q-email", 1000, [{ accessLevel: Access.private, subject: "m2", predicate: "folder", object: "Archive", namedGraph: "Email", timestamp: 1000 }]),
				);
				await vi.waitFor(() => expect(valueReads).toBe(before + 1));
			} finally {
				await done();
			}
		});

		it("clears on a change of type each filter and sort the new type doesn't declare", async () => {
			const { el, done } = await anIndex(`#?label=Email&sort=generatedAtTime&layout=cards&x=${encodeURIComponent('folder value "INBOX"')}`);
			try {
				el.chooseType("Memo");
				expect(viewQuery.current).toMatchObject({ label: "Memo", x: null, layout: null, sort: "generatedAtTime" });
			} finally {
				await done();
			}
		});
	});
});
