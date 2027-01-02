// @vitest-environment jsdom
/**
 * shu-graph-query owns the query through the query of the page's route. Its Index settings write the type, the sub-searches, the
 * class expression, the layout and the order to the route, a change of type keeps what the new type declares, and
 * the summary above the records states the type, the sub-searches and the order outside the settings, across layouts.
 */
import type { LitElement } from "lit";
import type { ShuChoices } from "./shu-choices.js";
import {
	declaringSteps,
	newPage,
	persistedTypeDefinition,
	rowsDrawn,
	serveThePage,
	setupShuTest,
	stepsShown,
	refusalsIn,
	stepNames,
	movedPageClock,
	nextTask,
	arriveAt,
	callFormIn,
} from "../../test/setup.js";
import { ActionSchema } from "@haibun/core/lib/domains/actions.js";
import { WAYPOINT_ENSURE_METHOD } from "@haibun/core/lib/steps/domains/waypoint-call.js";
import { lockedStepTitle } from "./step-control.js";
import { requiredActionOf } from "../controllers/registry-controller.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TGraphQueryResult } from "@haibun/core/lib/quad-types.js";
import { QueryController } from "../controllers/query-controller.js";
import { selectAccessLevel, viewQuery } from "../controllers/view-query-controller.js";
import { ViewQuerySchema } from "../domains/view-query.js";
import { READ_EARLIER } from "./load-renders.js";
import { ShuGraphQuery } from "./shu-graph-query.js";
import { buildConcernCatalog } from "@haibun/core/lib/domains/hypermedia.js";
import { mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import { SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { anIndividual, aType } from "@haibun/core/lib/conversation/domains/context-patterns.js";
import { LinkRelations, Access, AccessQuery, type AccessLevel } from "@haibun/core/lib/domains/resources.js";
import { ORDER_DIRECTION } from "../derivations/index-query.js";
import { CARD_KEY } from "@haibun/core/lib/steps/domains/card-projection.js";
import { quadObservation } from "@haibun/core/lib/steps/domains/quad-types.js";
import { recordIri } from "@haibun/core/lib/records/derivations/record-iri.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { TIME_BASIS, WINDOW_BY } from "@haibun/core/lib/records/domains/time-window.js";
import { selectWindow } from "../controllers/page-window-controller.js";
import { HISTORY, navigate } from "../controllers/route-controller.js";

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
		arriveAt("");
	});

	it("reads once at the level a reader chooses", async () => {
		const read = vi.spyOn(QueryController.prototype, "run").mockResolvedValue(onePage("door-note"));
		navigate({ q: "door" }, { history: HISTORY.replace });
		await withIndex(async () => {
			await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
			selectAccessLevel(Access.confidential);
			await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
			await nextTask();
			expect(read.mock.calls.map(([payload]) => payload.accessLevel)).toEqual([AccessQuery.all, Access.confidential]);
		});
	});

	it("reads once in each window of time a reader chooses, and again at every time as the address returns to it", async () => {
		const read = vi.spyOn(QueryController.prototype, "run").mockResolvedValue(onePage("door-note"));
		navigate({ q: "door" }, { history: HISTORY.replace });
		const search = window.location.hash;
		await withIndex(async (el) => {
			await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
			selectWindow({ at: "2026-12-15T15:00:00.000Z", span: "4h" });
			await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
			await el.updateComplete;
			expect(el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["query-summary"]))?.textContent).toContain("4h");
			arriveAt(search);
			await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(3));
			await nextTask();
			const written = { by: WINDOW_BY.written, basis: TIME_BASIS.generated, from: "2026-12-15T11:00:00.000Z", to: "2026-12-15T15:00:00.000Z" };
			expect(read.mock.calls.map(([payload]) => payload.window)).toEqual([undefined, written, undefined]);
		});
	});

	it("drops the rows of the previous search while the next search is in flight", async () => {
		const page = (id: string) => ({ vertices: [{ "@type": "File", id }], total: 1, saturated: false }) as unknown as TGraphQueryResult;
		const next = Promise.withResolvers<TGraphQueryResult>();
		vi.spyOn(QueryController.prototype, "run").mockResolvedValueOnce(page("door-note")).mockReturnValueOnce(next.promise);
		const el = make();
		const rows = () => (el as unknown as { results: Array<{ id: string }> }).results.map(({ id }) => id);
		navigate({ q: "door" }, { history: HISTORY.replace });
		await el.executeQuery();
		expect(rows()).toEqual(["door-note"]);
		navigate({ q: "invoice" }, { history: HISTORY.replace });
		const searched = el.executeQuery();
		await vi.waitFor(() => expect(rows(), "a row of the search for door isn't listed while the search for invoice is in flight").toEqual([]));
		next.resolve(page("invoice"));
		await searched;
		expect(rows()).toEqual(["invoice"]);
	});

	it("states no record of the query the address left, while its next query is read and where actuality doesn't hold its type", async () => {
		const catalog = buildConcernCatalog(mapDefinitionsToDomains([persistedTypeDefinition("Memo"), persistedTypeDefinition("Letter")], resolveOrigin), []);
		const services = setupShuTest({ dispatch: declaringSteps(() => stepsShown([], {}, catalog)) });
		const memos = { vertices: [{ "@type": "Memo", id: "m1" }], total: 1, saturated: false } as unknown as TGraphQueryResult;
		const read = vi.spyOn(QueryController.prototype, "run").mockResolvedValue(memos);
		const el = document.body.appendChild(make());
		const selected = async (label: string): Promise<void> => {
			navigate({ label }, { history: HISTORY.replace });
			await el.executeQuery();
			await el.updateComplete;
			const table = el.shadowRoot?.querySelector(SHU_TAG.RESULT_TABLE);
			table?.dispatchEvent(new CustomEvent(SHU_EVENT.ROW_CLICK, { detail: { individualId: "m1", label } }));
			expect(el.paneSubject()).toEqual([anIndividual(label, "m1")]);
			expect(el.subjectRecord(), "the row read of the selected record").toEqual(memos.vertices[0]);
		};
		try {
			await el.loadMetadata();
			await selected("Memo");
			read.mockReturnValue(new Promise(() => undefined));
			navigate({ label: "Letter" }, { history: HISTORY.replace });
			void el.executeQuery();
			await vi.waitFor(() => expect(el.paneSubject(), "while the Letters are read").toEqual([aType("Letter")]));
			read.mockResolvedValue(memos);
			await selected("Memo");
			navigate({ label: "Invoice" }, { history: HISTORY.replace });
			await el.executeQuery();
			expect(el.paneSubject(), "a type actuality doesn't hold").toEqual([aType("Invoice")]);
		} finally {
			el.remove();
			services.teardown();
		}
	});

	it("gives its table the dropped rows while the next search is in flight, so a row of the previous search isn't pressed", async () => {
		const catalog = buildConcernCatalog(mapDefinitionsToDomains([persistedTypeDefinition("Memo")], resolveOrigin), []);
		const services = setupShuTest({ dispatch: declaringSteps(() => stepsShown([], {}, catalog)) });
		const page = { vertices: [{ "@type": "Memo", id: "door-note" }], total: 1, saturated: false } as unknown as TGraphQueryResult;
		vi.spyOn(QueryController.prototype, "run")
			.mockResolvedValueOnce(page)
			.mockReturnValueOnce(new Promise(() => undefined));
		navigate({ q: "door" }, { history: HISTORY.replace });
		const el = document.body.appendChild(make());
		try {
			await el.loadMetadata();
			await el.executeQuery();
			await el.updateComplete;
			const table = el.shadowRoot?.querySelector(SHU_TAG.RESULT_TABLE) as (LitElement & { setSource(source: unknown): void }) | null;
			if (table === null) throw new Error("the index doesn't hold its table");
			await rowsDrawn(table);
			const given = vi.spyOn(table, "setSource");
			navigate({ q: "invoice" }, { history: HISTORY.replace });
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
		navigate({ q: "door", access: Access.unrestricted }, { history: HISTORY.replace });
		await withIndex(async () => {
			await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
			selectAccessLevel(Access.unrestricted);
			await nextTask();
			expect(read, "the query is read once").toHaveBeenCalledTimes(1);
		});
	});

	it("reads a level stated while the query is being read at another, and drops that read's rows", async () => {
		const first = Promise.withResolvers<TGraphQueryResult>();
		const read = vi.spyOn(QueryController.prototype, "run").mockReturnValueOnce(first.promise).mockResolvedValueOnce(onePage("kept-privately"));
		navigate({ q: "door", access: Access.unrestricted }, { history: HISTORY.replace });
		await withIndex(async (el) => {
			const rows = () => (el as unknown as { results: Array<{ id: string }> }).results.map(({ id }) => id);
			await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
			selectAccessLevel(Access.confidential);
			await vi.waitFor(() => expect(read.mock.calls.map(([payload]) => payload.accessLevel)).toEqual([Access.unrestricted, Access.confidential]));
			first.resolve(onePage("open"));
			await vi.waitFor(() => expect(rows()).toEqual(["kept-privately"]));
		});
	});

	it("doesn't show the rows of a query read while the address stops naming a type or a search", async () => {
		const first = Promise.withResolvers<TGraphQueryResult>();
		const read = vi.spyOn(QueryController.prototype, "run").mockReturnValueOnce(first.promise);
		const el = make();
		navigate({ q: "door" }, { history: HISTORY.replace });
		void el.executeQuery();
		await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
		navigate({ q: null }, { history: HISTORY.replace });
		await el.executeQuery();
		first.resolve({ vertices: [{ "@type": "File", id: "door-note" }], total: 1, saturated: false } as unknown as TGraphQueryResult);
		await nextTask();
		expect((el as unknown as { results: unknown[] }).results).toEqual([]);
	});

	it("restoring a recorded search sets the store to its query", () => {
		const el = make();
		el.restoreSearch(ViewQuerySchema.parse({ q: "INBOX", label: "Email" }));
		expect([viewQuery().q, viewQuery().label]).toEqual(["INBOX", "Email"]);
	});

	it("offers a reader who lacks the action the locked control that starts a record, and no form or refusal, and another reader the form, where it lists none", async () => {
		const starts = { summary: "Start a memo", waypoint: "start memo {name}" };
		const catalog = buildConcernCatalog(mapDefinitionsToDomains([persistedTypeDefinition("Memo", { index: { starts } })], resolveOrigin), []);
		const shown = async (may: boolean) => {
			const services = setupShuTest({
				dispatch: declaringSteps(() => stepsShown([{ ...stepNames("WayfareStepper", "ensure"), pattern: "ensure {outcome}" }], {}, catalog)),
				may: () => may,
			});
			vi.spyOn(QueryController.prototype, "run").mockResolvedValue({ vertices: [], total: 0, saturated: false });
			navigate({ label: "Memo" }, { history: HISTORY.replace });
			const el = document.body.appendChild(make());
			try {
				await el.loadMetadata();
				await el.executeQuery();
				await nextTask();
				await el.updateComplete;
				const control = el.shadowRoot?.querySelector<HTMLElement>(targetSelector(SHU_TARGETS["index-starts"]));
				return {
					lacked: control?.title === lockedStepTitle(starts.summary, ActionSchema.parse(requiredActionOf(WAYPOINT_ENSURE_METHOD))),
					form: callFormIn(el) !== null,
					refusals: refusalsIn(el).length,
				};
			} finally {
				el.remove();
				services.teardown();
			}
		};
		expect(await shown(false)).toEqual({ lacked: true, form: false, refusals: 0 });
		expect(await shown(true)).toEqual({ lacked: false, form: true, refusals: 0 });
	});

	it("keeps layout controls in its column's settings, which stay shown when a query is refused", async () => {
		const catalog = buildConcernCatalog(mapDefinitionsToDomains([persistedTypeDefinition("Memo")], resolveOrigin), []);
		const services = setupShuTest({ dispatch: declaringSteps(() => stepsShown([], {}, catalog)) });
		const read = vi.spyOn(QueryController.prototype, "run").mockResolvedValue({ vertices: [], total: 0, saturated: false });
		navigate({ label: "Memo" }, { history: HISTORY.replace });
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
			expect(viewQuery().layout).toBe("cards");
			expect(layout("cards")?.getAttribute("aria-pressed")).toBe("true");
			read.mockRejectedValueOnce(new Error("the query was refused"));
			layout("table")?.click();
			await el.executeQuery();
			await el.updateComplete;
			await vi.waitFor(() => expect(refusalsIn(el)).toMatchObject([{ error: "the query was refused" }]));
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
		navigate({ q: "door" }, { history: HISTORY.replace });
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
		const time = movedPageClock();
		const services = setupShuTest({ dispatch: declaringSteps(() => stepsShown([], {}, catalog)) });
		const page = (...ids: string[]) => ({ vertices: ids.map((id) => ({ "@type": "Memo", id })), total: ids.length, saturated: false }) as unknown as TGraphQueryResult;
		vi.spyOn(QueryController.prototype, "run")
			.mockResolvedValueOnce(page("door-note"))
			.mockRejectedValueOnce(new Error("the store is closed"))
			.mockResolvedValueOnce(page("door-note", "window-note"));
		navigate({ label: "Memo" }, { history: HISTORY.replace });
		const el = document.body.appendChild(make());
		const shown = () => ({
			rows: (el as unknown as { results: Array<{ id: string }> }).results.map(({ id }) => id),
			earlier: el.shadowRoot?.textContent.includes(READ_EARLIER),
			refusal: refusalsIn(el)[0]?.error,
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
			services.emit(quadObservation("q-memo", 1, [{ accessLevel: Access.confidential, subject: "window-note", predicate: "name", object: "x", namedGraph: "Memo", timestamp: 1 }]));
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
		const time = movedPageClock();
		const services = setupShuTest({ dispatch: declaringSteps(() => stepsShown([], {}, catalog)) });
		const page = (...rows: Record<string, unknown>[]) =>
			({ vertices: rows.map((row) => ({ "@type": "Memo", ...row })), total: rows.length, saturated: false }) as unknown as TGraphQueryResult;
		const read = vi.spyOn(QueryController.prototype, "run").mockResolvedValueOnce(page({ id: "door-note", name: "a door" }, { id: "open-note", name: "a window" }));
		navigate({ label: "Memo", access: Access.unrestricted }, { history: HISTORY.replace });
		const el = document.body.appendChild(make());
		const names = () => (el as unknown as { results: Array<{ name: string }> }).results.map(({ name }) => name);
		const states = (subject: string, accessLevel: AccessLevel, name: string) =>
			services.emit(quadObservation(`q-${subject}-${name}`, 1, [{ accessLevel, subject, predicate: "name", object: name, namedGraph: "Memo", timestamp: 1 }]));
		try {
			await el.loadMetadata();
			await el.executeQuery();
			expect(names()).toEqual(["a door", "a window"]);
			states("open-note", Access.unrestricted, "a wide window");
			states("kept-note", Access.confidential, "a record it doesn't show");
			await time.idle();
			expect(names(), "a record at the query's level changes in place").toEqual(["a door", "a wide window"]);
			expect(read, "a record at another level that it doesn't show leaves its rows as they are").toHaveBeenCalledTimes(1);
			const again = Promise.withResolvers<TGraphQueryResult>();
			read.mockReturnValueOnce(again.promise);
			states("door-note", Access.confidential, "a confidential word");
			await vi.waitFor(async () => {
				await time.idle();
				expect(read).toHaveBeenCalledTimes(2);
			});
			expect(names(), "while the rows are read again").toEqual(["a door", "a wide window"]);
			expect(JSON.stringify(el.summarizeForContext()), "what a model is told of the view").not.toContain("a confidential word");
			expect(el.summaryLevel).toBe(Access.unrestricted);
			again.resolve(page({ id: "open-note", name: "a wide window" }));
			await vi.waitFor(() => expect(names()).toEqual(["a wide window"]));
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
			arriveAt("#?");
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
				expect(refusalsIn(el), "the index doesn't refuse").toEqual([]);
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
		const SELECT_VALUES = { ...stepNames("GraphSourceStepper", "getSelectValues"), pattern: "getSelectValues" };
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
			// A card page holds one confidential email, and a table page is empty, so a table doesn't render a row after the page's teardown.
			const card = { "@type": "Email", id: "m1", generatedAtTime: "2026-12-01T10:00:00.000Z", accessLevel: Access.confidential, [CARD_KEY]: { refs: {} } };
			serveThePage();
			vi.spyOn(QueryController.prototype, "run").mockImplementation(
				async (payload) => (payload.present === undefined ? { vertices: [], total: 0, saturated: false } : { vertices: [card], total: 1, saturated: false }) as TGraphQueryResult,
			);
			arriveAt(hash);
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
		/** What the summary states, where it states anything. */
		const summary = (el: ShuGraphQuery) => byTarget(el, SHU_TARGETS["query-summary"])?.textContent.replace(/\s+/g, " ").trim();
		/** What the summary states once the settings are closed, which then states what they set. They are open again after. */
		const closedSummary = async (el: ShuGraphQuery) => {
			el.applyTapAction("settings");
			await el.updateComplete;
			const said = summary(el);
			el.applyTapAction("settings");
			await el.updateComplete;
			return said;
		};

		it("states a count being read within the summary's line, so the settings under it keep their place", async () => {
			const { el, done } = await anIndex("#?label=Email");
			const next = Promise.withResolvers<TGraphQueryResult>();
			vi.spyOn(QueryController.prototype, "run").mockReturnValue(next.promise);
			try {
				navigate({ q: "door" }, { history: HISTORY.replace });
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

		it("states no read in the summary where the address names no type and no search, since the index reads nothing", async () => {
			const { el, done } = await anIndex("#?label=Email");
			try {
				navigate({ label: null }, { history: HISTORY.replace });
				await el.executeQuery();
				await el.updateComplete;
				expect(byTarget(el, SHU_TARGETS["index-types"]), "the types a reader opens").toBeDefined();
				expect(await closedSummary(el)).toBeUndefined();
			} finally {
				await done();
			}
		});

		it("offers the type's declared sortable fields, writes the order and its direction, and states them in the summary in every layout", async () => {
			const { el, done } = await anIndex("#?label=Email");
			try {
				const sort = byTarget<HTMLSelectElement>(el, SHU_TARGETS["query-sort"]);
				expect([...(sort?.options ?? [])].map((option) => option.value)).toEqual(catalog.persisted.Email?.sortable);
				expect(summary(el), "the open settings state the order themselves").not.toContain("generatedAtTime");
				expect(await closedSummary(el)).toContain(`generatedAtTime ${ORDER_DIRECTION.desc}`);
				byTarget<HTMLButtonElement>(el, SHU_TARGETS["query-order"]("asc"))?.click();
				await el.updateComplete;
				expect(new URLSearchParams(window.location.hash.slice(2)).get("order")).toBe("asc");
				expect(await closedSummary(el)).toContain(`generatedAtTime ${ORDER_DIRECTION.asc}`);
				byTarget<HTMLButtonElement>(el, SHU_TARGETS["query-layout"]("cards"))?.click();
				await el.executeQuery();
				await vi.waitFor(() => expect(customElements.get(SHU_TAG.RECORD_STREAM)).toBeDefined());
				await el.updateComplete;
				expect([viewQuery().layout, viewQuery().order]).toEqual(["cards", "asc"]);
				expect(await closedSummary(el), "the order holds across a layout").toContain(`generatedAtTime ${ORDER_DIRECTION.asc}`);
				expect(summary(el), "the records' one level, stated once").toContain(Access.confidential);
			} finally {
				await done();
			}
		});

		it("adds a history entry for a change of order and of layout, and reads the query of the address Back arrives at", async () => {
			const { el, done } = await anIndex("#?label=Email");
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
				expect([viewQuery().layout, viewQuery().order], "Back returns to the order before the layout changed").toEqual([null, "asc"]);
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
				expect(viewQuery().x).toBe('(subject value "Minutes") and (folder value "INBOX")');
				expect(byTarget<HTMLInputElement>(el, SHU_TARGETS.expression)?.value, "the expression a reader wrote").toBe('subject value "Minutes"');
				expect(await closedSummary(el)).toContain("folder: INBOX");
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
					el.applyTapAction("settings");
					await el.updateComplete;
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
					quadObservation("q-email", 1000, [{ accessLevel: Access.confidential, subject: "m2", predicate: "folder", object: "Archive", namedGraph: "Email", timestamp: 1000 }]),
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
				expect(viewQuery()).toMatchObject({ label: "Memo", x: null, layout: null, sort: "generatedAtTime" });
			} finally {
				await done();
			}
		});
	});
});
