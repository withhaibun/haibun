import { roleOf } from "./accessible-attributes.js";
import { endsFeature, mayArrive } from "../derivations/reference.js";
import { taskStatesReads, unresolvedOfRow } from "../derivations/task-states.js";
import { holdsTaskStates } from "@haibun/core/lib/records/derivations/task-state.js";
import { pageConcern, SHU_CONCERNS, type TPageConcern } from "../../domains/concern-targets.js";
import type { TGraphShown } from "../derivations/graph-shown.js";
import { catalog, graphOfTypes, hasCatalog, hasUsableSelectValues, setSelectValues } from "../controllers/catalog-controller.js";
import { html, css, nothing, unsafeCSS, type TemplateResult } from "lit";
import { state } from "lit/decorators.js";
import { ref, createRef } from "lit/directives/ref.js";
import { ifDefined } from "lit/directives/if-defined.js";
import { INDEX_LAYOUT_LABEL, SHU_EVENT, SHU_TAG, THREAD_ORDER_STATED } from "../../domains/elements.js";
import { fieldLabel } from "../../domains/aria.js";
import type { TComboboxOption } from "../../domains/schemas.js";
import { defineElement, loadedOnFirstUse, refusalShown } from "../controllers/element-controller.js";
import { openRef } from "./ref-navigation.js";
import { REF_DENOTES } from "@haibun/core/lib/domains/references.js";
import { SHOW_CONTROLS_FIELD, ShuElement, type TLinkedData } from "./shu-element.js";
import {
	CountedSchema,
	MAX_PAGE_ROWS,
	cardReadsOf,
	counted,
	viewCollection,
	type TCounted,
	type THypermediaConcern,
	type TTypeGroupKey,
} from "@haibun/core/lib/domains/hypermedia.js";
import { QueryViewSchema } from "../../domains/schemas.js";
import { ViewQuerySchema } from "../domains/view-query.js";
import { pageBound, SortOrderSchema } from "@haibun/core/lib/quad-types.js";
import { anIndividual, aType, type TContextPattern } from "@haibun/core/lib/conversation/domains/context-patterns.js";
import { typeNotHeld, viewQuery } from "../controllers/view-query-controller.js";
import { HISTORY, hrefWith, navigate, route, routeCell } from "../controllers/route-controller.js";
import { SignalController } from "../controllers/signal-controller.js";
import { queryOf } from "../derivations/view-query.js";
import { subscribeBatchedEvents } from "../controllers/event-stream-controller.js";
import type { TAccessQueryLevel, TViewQuery } from "../domains/view-query.js";
import type { TRouteState } from "../domains/route.js";
import { DEFAULT_INDEX_LAYOUT, INDEX_LAYOUT, type TIndexLayout } from "@haibun/core/lib/domains/resources.js";
import { MAX_CARD_PAGE_ROWS, READ_PRESENTATION } from "@haibun/core/lib/steps/domains/card-projection.js";
import type { ShuRecordStream, TStreamLayout } from "./shu-record-stream.js";
import { selectedAfter } from "../derivations/row-selection.js";
import type { ConcernType } from "@haibun/core/lib/records/derivations/concern-type.js";
import { rowTypeOf } from "../derivations/record-fields.js";
import { idOf } from "../controllers/record-controller.js";
import { availableLayouts, resolveLayout } from "../derivations/index-layout.js";
import { SHU_VIEWPORT_CSS, disclosure, listWith, shuBaseStyles } from "./styles.js";
import { WAYPOINT_ENSURE_METHOD, waypointParams, waypointPlaceholders } from "@haibun/core/lib/steps/domains/waypoint-call.js";
import { CALL_INVOKE } from "@haibun/core/lib/domains/index-view.js";
import { offeredCallForm } from "./offered-call.js";
import { stepControl } from "./step-control.js";
import { operationLabel, stepVerb } from "../derivations/record-steps.js";
import { OfferedSteps } from "../controllers/pane-access-controller.js";
import { emptyState, waitingInLineTpl, waitingTpl } from "./empty-state.js";
import { loadRefusalTpl, readEarlierTpl, refusalTpl } from "./load-renders.js";
import type { ShuResultTable } from "./shu-result-table.js";
import "./shu-result-table.js";
import { isOffline } from "../controllers/hydration-controller.js";
import { domainOptions, getAvailableSteps } from "../controllers/registry-controller.js";
import { QueryController } from "../controllers/query-controller.js";
import { arrayWindowedSource, residentRows, type WindowedSource } from "../derivations/windowed-source.js";
import { SettingController } from "../controllers/setting-controller.js";
import { INITIAL_WINDOW_SIZE, WindowSizeSchema } from "../domains/settings.js";
import { windowRows } from "../derivations/settings.js";
import { LoadController } from "../controllers/load-controller.js";
import { statedWindow } from "../derivations/page-window.js";
import { pageWindow, pageWindowStated } from "../controllers/page-window-controller.js";
import { LEVEL_AND_WINDOW } from "../controllers/selection-controller.js";
import { densityOf, querySource, readOutcome, selectValuesFor } from "../controllers/read-controller.js";
import { reportToRun } from "../controllers/client-log-controller.js";
import { extractQuadsFromEvents, typesWritten } from "@haibun/core/lib/steps/derivations/quad-events.js";
import { typeRef } from "./shu-ref.js";
import type { TCallOutcome } from "../pipelines/call-step.js";
import type { TPageDensity, TPageQuery } from "../pipelines/read-records.js";
import type { TDensityResult, TGraphQueryResult } from "@haibun/core/lib/quad-types.js";
import { noteReadAgain, OPEN_ADDRESS, type TPageRefusal } from "../domains/refusal.js";
import "./shu-field.js";
import "./shu-combobox.js";
import "./shu-index-summary.js";
import "./shu-chip-group.js";
import "./shu-selected-steps.js";
import type { TChip } from "./shu-chip-group.js";
import { INDEX_SUB_SEARCH, subSearchSelects, subSearchesOfType, withSubSearch, withWritten, writtenExpressionField } from "./sub-search-selects.js";
import { settingsAreaCss, settingsAreaTpl, settingsLinkTpl, settingsSummaryTpl } from "./settings-area.js";
import { foundRef, summaryParts, summaryPartKey } from "./shu-index-summary.js";
import { INDEX_ORDER, indexGroupFields, indexOrder, listedTypes, ORDER_DIRECTION, orderText, queryOfType, type TIndexOrder } from "../derivations/index-query.js";
import { accessOf, accessScope, accessScopeText, selectsLevel, type TAccessScope } from "../derivations/access.js";
import { segmentedGroup, type TSegmentedChoice } from "./segmented-group.js";
import { optionTpl } from "./option.js";
import { SHU_SYMBOLS } from "../../domains/symbols.js";

/** A layout as the layout control offers it, the thread layout titled with the order it states. */
const layoutChoice = (layout: TIndexLayout): TSegmentedChoice<TIndexLayout> => ({
	value: layout,
	label: INDEX_LAYOUT_LABEL[layout],
	title: layout === INDEX_LAYOUT.thread ? THREAD_ORDER_STATED : undefined,
	concern: pageConcern("query-layout", layout),
});
/** The cards and threads of the index, loaded the first time a reader shows a type as cards or threads, since a type opens in its
 *  table. */
const recordStream = loadedOnFirstUse(() => import("./shu-record-stream.js").then(() => undefined));
/** Whether the stream's element is defined, so its host gives it its records. */
const streamLoaded = (): boolean => customElements.get(SHU_TAG.RECORD_STREAM) !== undefined;

/** A vertex row: flat property object. */
type VertexRow = Record<string, unknown>;

/** A query the index reads: its key, the page query it sends, the row it starts at, whether it reads whole threads, the rows a page holds, and whether
 *  its rows replace another query's. */
type TQueryRead = { key: string; payload: TPageQuery; readAt: TAccessQueryLevel; offset: number; threaded: boolean; pageRows: number };

export class ShuGraphQuery extends ShuElement<typeof QueryViewSchema> {
	static styles = [
		shuBaseStyles,
		css`
		:host { height: 100%; overflow: hidden; }
		.results-pane { ${unsafeCSS(SHU_VIEWPORT_CSS)} position: relative; }
		${unsafeCSS(settingsAreaCss())}
		.settings-summary .count { color: var(--shu-fg); font-weight: 500; }
		.empty { padding: var(--shu-space-3); display: flex; flex-direction: column; gap: var(--shu-space-3); align-items: flex-start; }
		.type-list { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: var(--shu-space-2) var(--shu-space-4); }
	`,
	];

	static domainSelector = SHU_TAG.GRAPH_QUERY;
	static attributeFields = SHOW_CONTROLS_FIELD;
	/** Whether the settings are open is stored, so they stay open until a person closes them. */
	static persistFields = ["showControls"] as const;

	#query = new QueryController(this);
	private results: VertexRow[] = [];
	private labels: string[] = [];
	/** The types the Index settings offer, each by its label, grouped declared first. */
	#typeOptions: TComboboxOption[] = [];
	/** The groups of types the list of types shows, which the group chips choose. */
	#shownGroups: ReadonlySet<TTypeGroupKey> = new Set();
	/** The access of the records the index read, against their type's declared levels. */
	#accessScope: TAccessScope = accessScope([]);
	/** The read of actuality's types, which a query awaits: a query names a type only where actuality holds it. */
	#metadata: Promise<void> = Promise.resolve();
	/** The query's row count and whether that count stopped at a ceiling, or null until a read states it: a count not yet read is not zero. */
	#counted: TCounted | null = null;
	readonly #offered = new OfferedSteps(this, () => this.pane);
	#source: WindowedSource<VertexRow> = arrayWindowedSource<VertexRow>([], []);
	#installedSource: WindowedSource<VertexRow> | null = null;
	/** The view the installed source was given: a table or a stream remounted with the same source takes it again. */
	#installedOn: Element | null = null;
	/** The layout the current query shows, which the address names or the type declares. */
	#layout: TIndexLayout = DEFAULT_INDEX_LAYOUT;

	/** The level of the query whose rows are shown, since a query of another level drops the rows before it is read. */
	override get summaryLevel(): TAccessQueryLevel {
		return this.#reading?.readAt ?? super.summaryLevel;
	}

	/** The current search as linked data: the rows the visible page shows, with the query that produced them.
	 *  `totalItems` carries the count. `saturated` reports whether the count stopped at a ceiling. */
	summarizeForContext(): TLinkedData | null {
		if (this.results.length === 0 || this.#counted === null) return null;
		const { label, textQuery } = this.state as { label?: string; textQuery?: string };
		return viewCollection({
			id: "view:query",
			name: "the search results shown in this column",
			items: this.results,
			totalItems: this.#counted.total,
			stated: { saturated: this.#counted.saturated, ...(label ? { queryType: label } : {}), ...(textQuery ? { textQuery } : {}) },
		});
	}

	// C-DECISION: the graph draws the records the index's expression selects and leaves out its text search, which ranks records and selects none.
	/** The graph on the index's type, narrowed to the records its class expression selects. */
	override graphShown(): TGraphShown | undefined {
		const [label, { x }] = [this.qLabel, route()];
		return label === undefined ? undefined : graphOfTypes([label], x === null ? undefined : { [label]: x });
	}

	/** The window size `<shu-window-size>` stores. A change of it reads the query again, since it sets the page's limit. */
	readonly #windowSize = new SettingController(this, SHU_TAG.WINDOW_SIZE, WindowSizeSchema, INITIAL_WINDOW_SIZE, () => void this.executeQuery());
	/** The page size: the window size every windowed view reads. */
	private get limit(): number {
		return windowRows(this.#windowSize.value);
	}
	/** Why the query wasn't read, where it was refused. An address that names no query is refused without a read, so the refusal isn't the read's alone. */
	#refusal: TPageRefusal | undefined = undefined;
	readonly #table = createRef<ShuResultTable>();
	readonly #stream = createRef<ShuRecordStream>();

	private get qLabel(): string | undefined {
		return route().label ?? undefined;
	}

	/** The query's type, or undefined for a query of text across every type and before the page reads the catalog. */
	get #type(): ConcernType | undefined {
		return hasCatalog() ? catalog().type(this.qLabel) : undefined;
	}
	/** The declaration of the query's type, where it has one. */
	private get indexedType(): THypermediaConcern | undefined {
		return this.#type?.declared;
	}
	private get qText(): string | undefined {
		return route().q ?? undefined;
	}
	/** Whether the address holds a query: a type, or text to search for. The index reads nothing for an address that holds neither. */
	private get holdsQuery(): boolean {
		return this.qLabel !== undefined || Boolean(this.qText?.trim());
	}
	private get qOrder(): "asc" | "desc" {
		return route().order;
	}
	private get qExpression(): string | undefined {
		return route().x ?? undefined;
	}
	private get qAccess(): TAccessQueryLevel {
		return route().access;
	}
	private get qOffset(): number {
		return route().offset;
	}
	/** The query the page reads: its key, what it sends, how its rows are shown, and whether its rows replace another query's. */
	#reading: TQueryRead | undefined;
	/** The read of the query's page, which a read of the same query under way serves, and whose end the view applies. */
	readonly #page = new LoadController<TGraphQueryResult>(
		this,
		(signal) =>
			readOutcome(() => {
				const reading = this.#reading;
				if (reading === undefined) throw new Error("<shu-graph-query> started a read before its query was set");
				// A window that ends now moves with the time, so each read of the page states it anew, and the rows past the page are read in the same one.
				reading.payload = { ...reading.payload, window: pageWindow() };
				return this.#query.run(reading.payload, signal);
			}),
		(outcome) => this.#applyRead(outcome),
		LEVEL_AND_WINDOW,
	);
	/** The count of each group of the query's records, where they are grouped: one density read with no span, grouped by the field. */
	#countRead: TPageDensity | undefined;
	/** How many of the query's records each group holds, by the group's value, kept from the last count read while the next one is under way. */
	#groupCounts: Record<string, number> | undefined;
	readonly #counts = new LoadController<TDensityResult>(
		this,
		() =>
			readOutcome(() => {
				if (this.#countRead === undefined) throw new Error("<shu-graph-query> started counting groups before its grouped query was set");
				return densityOf({ ...this.#countRead, window: pageWindow() });
			}),
		(outcome) => {
			this.#groupCounts = outcome.ok ? outcome.value.buckets[0] : undefined;
		},
		LEVEL_AND_WINDOW,
	);
	/** The read of the distinct values the fields of the query's type take, which its sub-searches offer. */
	readonly #subSearchValues = new LoadController<void>(
		this,
		() =>
			readOutcome(async () => {
				const label = this.qLabel;
				if (label !== undefined && this.labels.includes(label)) setSelectValues(label, await selectValuesFor(label));
			}),
		(outcome) => {
			if (!outcome.ok) reportToRun("warn", SHU_TAG.GRAPH_QUERY, "the sub-searches' values were not read", { error: outcome.refusal.error });
		},
	);
	private selectedIds = new Set<string>();

	constructor() {
		super(QueryViewSchema, { sortOrder: "desc" as const, showControls: false });
		// The index reads its query once actuality's types are read, and once at each change of the query the route states, by a link, Back or Forward, a
		// control of the index or another view, such as a choice of the access level or of the window of time. A change of the panes alone leaves the rows as they are.
		const queryChanged = (_route: TRouteState, before: TRouteState | undefined): void => {
			if (before !== undefined) void this.executeQuery();
		};
		new SignalController(this, routeCell(), queryChanged, (stated) => [queryOf(stated), statedWindow(stated)]);
	}

	protected override onConnected(): void {
		this.#metadata = this.loadMetadata();
		void this.#metadata.then(() => {
			const label = this.qLabel;
			if (label !== undefined && !hasUsableSelectValues(label)) void this.#subSearchValues.run();
			return this.executeQuery();
		});

		if (!isOffline()) {
			const onReconnect = (): void => {
				this.#subSearchValues.reread();
				this.#rereadRows();
			};
			this.autoTeardown(subscribeBatchedEvents({ onBatch: (events) => this.applyLiveQuads(events), onReconnect }));
		}
		// A call a record's card or steps make changes the records the index shows, so the index reads them again.
		this.autoListen(this, SHU_EVENT.STEP_SUCCESS, () => this.#rereadRows());
	}

	/** Reads the records of the type `label` names, keeping what the type declares of the query and clearing the rest (`queryOfType`).
	 *  The Index settings' type control calls it. */
	chooseType(label: string): void {
		const concern = catalog().type(label)?.declared;
		if (concern === undefined) return this.#hold(typeNotHeld(label, this.labels));
		this.#apply(queryOfType(viewQuery(), concern, catalog().categoryFieldsOf(concern.label)));
		void this.#subSearchValues.run();
	}

	/** Writes `patch` to the route's query from its first page. A control of the Index settings and the table's sort take
	 *  this one path, so each layout reads the same query. */
	#apply(patch: Partial<TViewQuery>): void {
		// U-DECISION: a change of the type, the order, the layout, a sub-search or the access level adds a history entry, so Back
		// returns to the index as it was.
		navigate({ offset: 0, ...patch }, { history: HISTORY.push });
	}

	/** The sub-searches the query's class expression holds for the fields of the query's type, and the rest of it. */
	#subSearches() {
		return subSearchesOfType(this.qLabel, route().x);
	}

	/** Sets the sub-search of `field` to `values`, or clears it where there are none, keeping the rest of the expression. */
	#applySubSearch(field: string, values: readonly string[]): void {
		this.#apply({ x: withSubSearch(this.qLabel, route().x, field, values) });
	}

	/** Sets the expression a reader wrote, keeping the sub-searches, each as the restriction its field takes. */
	#applyWritten(written: string): void {
		this.#apply({ x: withWritten(this.qLabel, route().x, written) });
	}

	/** Restores a search the reader recorded: the route takes its query. */
	restoreSearch(query: TViewQuery): void {
		navigate(query, { history: HISTORY.push });
	}

	/** Deselect all rows and revert to query context. */
	deselectAll(): void {
		if (this.selectedIds.size > 0) this.#selectRecords([]);
	}

	/** Selects the records `ids` and no other, here and in the table or the stream that shows them. */
	#selectRecords(ids: readonly string[]): void {
		this.selectedIds = new Set(ids);
		for (const shown of [this.#table.value, this.#stream.value]) shown?.selectRecords(ids);
		this.requestUpdate();
		this.dispatchContextChange();
	}

	/** What this view shows: the selected rows as records of the queried type, else the type narrowed by its expression. */
	override paneSubject(): TContextPattern[] | null {
		const label = this.qLabel;
		if (!label) return null;
		return this.selectedIds.size > 0 ? [...this.selectedIds].map((id) => anIndividual(label, id)) : [aType(label, this.qExpression)];
	}

	override subjectRecord(): VertexRow | undefined {
		return residentRows(this.#source, Number.POSITIVE_INFINITY).find((row) => this.selectedIds.has(idOf(row)));
	}

	private dispatchContextChange(): void {
		// Selected rows are records of the label this query ran under, so each is named by that pair; where a row isn't selected,
		// the ask is about the queried type itself, narrowed by the search's expression.
		const expression = this.qExpression;
		const patterns: TContextPattern[] = this.paneSubject() ?? [];

		this.dispatchEvent(
			new CustomEvent(SHU_EVENT.CONTEXT_CHANGE, {
				detail: {
					patterns,
					readLevel: this.qAccess,
					...(this.#counted === null ? {} : { total: this.#counted }),
					label: this.qLabel,
					textQuery: this.qText,
					labels: this.labels,
					expression,
				},
				bubbles: true,
				composed: true,
			}),
		);
	}

	/** Reads the types the query offers: those the catalog declares, read with actuality's steps (CA4B4). */
	async loadMetadata(): Promise<void> {
		await getAvailableSteps();
		this.labels = [...catalog().labels];
		// U-DECISION: a type option's value is the type's label, which the address names, rather than its domain key.
		this.#typeOptions = (await domainOptions()).map((option) => ({ value: option.queryLabel, label: option.queryLabel, group: option.group }));
		this.requestUpdate();
	}

	async executeQuery(): Promise<void> {
		await this.#metadata;
		const label = this.qLabel;
		const textQuery = this.qText;
		// The server rejects a query that doesn't name a type or text, or a type actuality doesn't hold; querying anyway fails
		// identically on every retrigger (each SSE batch fires one), flooding the server and actuality log. An address that names
		// neither holds no query, which the index shows as its list of types. A type actuality doesn't hold is refused once, with the
		// types it holds, since an address outlives the actuality it was made in and keeps the type it names.
		if (!this.holdsQuery) return this.#hold(undefined);
		if (label && !this.labels.includes(label)) return this.#hold(typeNotHeld(label, this.labels));
		// An address that names a layout the type doesn't have is refused with a link to each layout it has.
		const layout = resolveLayout(route().layout, this.indexedType);
		if (!layout.ok)
			return this.#hold({
				error: layout.reason,
				remedy: {
					do: OPEN_ADDRESS,
					addresses: layout.remedies.map((shown) => ({ label: INDEX_LAYOUT_LABEL[shown], href: hrefWith({ layout: shown }), concern: pageConcern("query-layout", shown) })),
				},
			});
		// A thread layout reads whole threads, newest activity first, so a thread stands together across pages; the reader's sort
		// orders the other layouts.
		const threaded = layout.layout === INDEX_LAYOUT.thread;
		const order = indexOrder(viewQuery(), this.indexedType, layout.layout);
		const sortBy = order.kind === INDEX_ORDER.ranked ? undefined : order.field;
		const sortOrder = this.qOrder;
		this.#layout = layout.layout;
		// A card page joins each record's body, reached records and tallies, so it reads at most MAX_CARD_PAGE_ROWS records at once.
		const cards = layout.layout !== INDEX_LAYOUT.table;
		const pageRows = cards ? Math.min(this.limit, MAX_CARD_PAGE_ROWS) : Math.min(this.limit, MAX_PAGE_ROWS);

		const expression = this.qExpression;
		const accessLevel = this.qAccess;
		const queryKey = JSON.stringify({
			label,
			textQuery,
			expression,
			accessLevel,
			sortBy: sortBy || "",
			sortOrder,
			offset: this.qOffset,
			limit: this.limit,
			layout: layout.layout,
			window: pageWindowStated(),
		});
		// A query already under way serves a second fire of it (e.g. hashchange + initial connect).
		if (this.#reading?.key === queryKey && this.#page.running)
			return this.#page.settled().then(
				() => undefined,
				() => undefined,
			);
		const resultsChanged = queryKey !== this.#reading?.key;
		if (resultsChanged) {
			// The query changed: its type, its text, its access level, its window of time, its order or its page. The previous query's rows are dropped now. A read of the
			// same query keeps its rows or its refusal until it ends.
			this.#refusal = undefined;
			this.#dropRows();
		}
		const payload: TPageQuery = {
			accessLevel,
			label,
			...(expression === undefined ? {} : { expression }),
			textQuery: textQuery || undefined,
			...(sortBy ? { sortBy } : {}),
			sortOrder,
			// A request reads at most MAX_PAGE_ROWS rows, or MAX_CARD_PAGE_ROWS cards. The source reads the rest of a larger
			// window after these rows.
			bound: pageBound(pageRows),
			offset: this.qOffset,
			...(cards ? { present: READ_PRESENTATION.card } : {}),
			// Each record states its held correction, which a row and a card show as the refuted badge.
			corrections: true,
			// Each record states whether a model took part in it, which a row and a card show as the model-derived badge.
			derivations: true,
		};
		this.#reading = { key: queryKey, payload, readAt: accessLevel, offset: this.qOffset, threaded, pageRows };
		this.#countGroups(order, label, expression, accessLevel, resultsChanged);
		// A newer query replaces this read while it is under way, so its response never overwrites the newer query's rows.
		return this.#page.run();
	}

	/** Reads a refused query again as a reader asks, withdrawing the refusal, so the pane shows that it is reading. */
	#readAgain(): void {
		this.#refusal = undefined;
		void this.executeQuery();
	}

	/** Reads how many records each group holds where the records are grouped by a field, as often as the query's rows are read. */
	#countGroups(order: TIndexOrder, label: string | undefined, expression: string | undefined, accessLevel: TAccessQueryLevel, resultsChanged: boolean): void {
		if (resultsChanged) this.#groupCounts = undefined;
		if (label === undefined || order.kind !== INDEX_ORDER.field || !order.grouped) {
			this.#countRead = undefined;
			this.#counts.stop();
			return;
		}
		this.#countRead = { label, accessLevel, groupBy: order.field, ...(expression === undefined ? {} : { expression }) };
		void this.#counts.run();
	}

	/** Shows the rows of the query's read, or why it was refused, as the read of the current query ends. */
	#applyRead(outcome: TCallOutcome<TGraphQueryResult>): void {
		const reading = this.#reading;
		if (reading === undefined) throw new Error("<shu-graph-query> received the result of a read while it has no current query");
		this.#refusal = outcome.ok ? undefined : noteReadAgain(outcome.refusal, () => this.#readAgain());
		if (outcome.ok) {
			const data = outcome.value;
			this.results = data.vertices;
			this.#counted = CountedSchema.parse(data);
			// A page in thread order holds whole threads; a thread that runs past the page threads under the parent the page states off it.
			if (reading.threaded) {
				// The page's records, which the server counted past the page: the count states what the server read.
				const page = arrayWindowedSource<VertexRow>(this.results, []);
				const pageCount = this.#counted;
				this.#source = { ...page, stated: () => pageCount };
			} else this.#source = querySource({ ...reading.payload, offset: reading.offset }, data, reading.pageRows);
			const concern = this.indexedType;
			this.#accessScope = accessScope(concern === undefined ? [] : this.results.map((record) => accessOf(concern, record)));
			// The pane is titled by the type it shows rather than the query's text: its header shows the order and its search field the search.
			const shown = this.qLabel;
			if (shown) this.titlePane(() => shown);
		}
		this.requestUpdate();
		this.dispatchContextChange();
	}

	/**
	 * Apply what a live batch carries to the rows on screen, instead of querying the server again.
	 *
	 * A change arrives AS the quads that changed, so a row already shown is brought up to date from them. Following a
	 * change with a fresh query is what made a view of actuality's own records feed itself: the query is dispatched as a
	 * step, the step is recorded in the graph, and that recording is another change to follow, without end. Rows past
	 * the ones on screen are read when a reader reaches them, which is what the windowed source already does.
	 */
	private applyLiveQuads(events: Record<string, unknown>[]): void {
		if (!this.qLabel || this.#reading === undefined) return;
		// A write can add a distinct value, such as a new folder, which the sub-searches then offer.
		if (typesWritten(events).has(this.qLabel)) this.#subSearchValues.reread();
		const quads = extractQuadsFromEvents(events);
		// A card reads its record's bodies, the records its tallies count and the records its links change, so a change to any of
		// them, or to a record of the type, reads the page again; a card repaints from the page it reads. A record's task states derive
		// from other records of its type, invalidations and assertions, so a change to one of those reads the page again too, as
		// the end of a feature does where a row states a record a later step of it may still write.
		const cards = this.#cardsWatch();
		const states = this.#holdsTaskStates() ? taskStatesReads([this.qLabel], catalog().concerns.persisted) : undefined;
		const watched = cards === undefined || states === undefined ? (cards ?? states) : new Set([...cards, ...states]);
		if (watched !== undefined) {
			const awaited = () => endsFeature(quads) && this.results.some((row) => unresolvedOfRow(row).some(mayArrive));
			if (quads.some(({ namedGraph }) => watched.has(namedGraph)) || awaited()) this.#rereadRows();
			return;
		}
		const selects = selectsLevel(this.#reading.readAt);
		let changed = false;
		let arrived = false;
		for (const quad of quads) {
			if (quad.namedGraph !== this.qLabel) continue;
			const row = this.results.find((r) => String(r.id) === quad.subject);
			// A record at a level the query doesn't select isn't one of its rows, and a row that moved to one is no longer.
			if (!selects(quad)) {
				if (row !== undefined) arrived = true;
				continue;
			}
			// A record this view holds takes the new value in place. One it does not hold is a record that arrived: which
			// rows the query matches, and in what order, the server determines, so the view queries again rather than
			// placing the record itself. Without this a record that arrived showed only after a reload.
			if (!row) {
				arrived = true;
				continue;
			}
			if (row[quad.predicate] === quad.object) continue;
			row[quad.predicate] = quad.object;
			changed = true;
			// A record that moves to another group changes the count of both groups, which the read states.
			if (quad.predicate === this.#countRead?.groupBy) arrived = true;
		}
		if (arrived) this.#rereadRows();
		else if (changed) this.requestUpdate();
	}

	/** The types a card of the indexed type reads, held for the concern they were read from, as each live batch reads them. */
	#cardReads: { concern: THypermediaConcern; reads: ReadonlySet<string> } | undefined;

	/** The types whose changes a card or thread layout reads the page again on, or undefined where the index shows a table. */
	#cardsWatch(): ReadonlySet<string> | undefined {
		const concern = this.indexedType;
		if (this.#layout === INDEX_LAYOUT.table || concern === undefined) return undefined;
		if (this.#cardReads?.concern !== concern) this.#cardReads = { concern, reads: new Set(cardReadsOf(concern)) };
		return this.#cardReads.reads;
	}

	/** Whether the indexed type's records hold task states, which the read derives beside them. */
	#holdsTaskStates(): boolean {
		const concern = this.indexedType;
		return concern !== undefined && holdsTaskStates(concern.label, concern.properties);
	}

	/** Reads the rows of the query under way, and the counts of its groups, again in their turns among the page's live reads, as a record arrives
	 *  or changes. */
	#rereadRows(): void {
		if (this.#reading === undefined) return;
		this.#page.reread();
		if (this.#countRead !== undefined) this.#counts.reread();
	}

	private onSortChange = (e: Event): void => {
		const { field, order } = (e as CustomEvent<{ field: string; order: "asc" | "desc" }>).detail;
		this.#apply({ sort: field === "" ? null : field, order });
	};

	/** A row selects its record, a press with ctrl adds it to the selection, and a press on a selected row alone clears it.
	 *  A selection opens its record beside the query's pane. */
	private onRowClick = (e: Event): void => {
		const { individualId: vid, label, deselect, ctrlKey } = (e as CustomEvent<{ individualId: string | null; label?: string; deselect?: boolean; ctrlKey?: boolean }>).detail;
		if (deselect === true) {
			this.#selectRecords([]);
			return;
		}
		if (vid === null) return;
		this.selectedIds = selectedAfter(this.selectedIds, vid, ctrlKey === true);
		this.requestUpdate();
		this.dispatchContextChange();
		// The result table is the source, since the pruning of the columns starts from the query's pane.
		if (this.selectedIds.size > 0)
			openRef(e.target as Element, { kind: REF_DENOTES.individual, target: { persistedAs: rowTypeOf(vid, label, this.qLabel), id: vid } }, ctrlKey === true);
	};

	/** Clears the rows and the count, and states them to the page's strip. Shows why the query wasn't sent, with its remedy, where it was
	 *  refused, and the list of types where the address holds no query. */
	#hold(refusal: TPageRefusal | undefined): void {
		// A query being read is no longer the address's, so its rows and count don't arrive under the refusal or the list of types.
		this.#page.stop();
		this.#reading = undefined;
		this.#refusal = refusal;
		this.#dropRows();
		this.dispatchContextChange();
	}

	/** Drops the rows of the query the address left, their count and the rows selected among them, so a press on one or the pane's subject doesn't
	 *  name a record the address's query doesn't list. */
	#dropRows(): void {
		this.results = [];
		this.#counted = null;
		this.#source = arrayWindowedSource<VertexRow>([], []);
		this.selectedIds.clear();
		this.requestUpdate();
	}

	/** Gives the table the query's sort, selection mode, type and rows, or the stream the type's concern, layout and records. */
	protected override updated(): void {
		const stream = this.#stream.value;
		if (stream !== undefined) {
			if (!streamLoaded()) return;
			stream.type = this.#type;
			stream.mixedAccess = this.#accessScope.mixed;
			if (this.#source !== this.#installedSource || this.#installedOn !== stream) {
				stream.setSource(this.#source);
				this.#installedSource = this.#source;
				this.#installedOn = stream;
			}
			return;
		}
		const table = this.#table.value;
		if (table === undefined) return;
		const order = this.#order();
		const sortBy = order?.kind === INDEX_ORDER.field ? order.field : undefined;
		const groupBy = order?.kind === INDEX_ORDER.field && order.grouped ? order.field : undefined;
		// The table takes the query's rows while their count is still being read: a query that changed dropped the rows of the one
		// before it, and the table draws none of them until the read ends.
		const counted = this.#counted;
		table.updateState({
			sortBy,
			groupBy,
			groupCounts: groupBy === undefined ? undefined : this.#groupCounts,
			sortOrder: this.qOrder,
			selectable: true,
			paginated: counted !== null && (counted.saturated || counted.total > this.limit),
		});
		if (this.qLabel !== undefined) table.persistedAs = this.qLabel;
		table.collection = hrefWith({ offset: 0 });
		const concern = this.indexedType;
		table.setSortableFields(concern === undefined ? [] : concern.sortable);
		if (this.#source !== this.#installedSource || this.#installedOn !== table) {
			table.setSource(this.#source);
			this.#installedSource = this.#source;
			this.#installedOn = table;
		}
	}

	protected override itemsView(): Element | undefined {
		return this.#stream.value ?? this.#table.value;
	}

	render(): TemplateResult {
		const refusal = this.#refusal;
		if (refusal !== undefined && this.#counted === null)
			return html`<div class="results-pane" data-concern=${SHU_CONCERNS["query"]}>${this.#summary()}${this.#indexHead()}${refusalTpl(refusal)}</div>`;
		if (!this.holdsQuery) return html`<div class="results-pane" data-concern=${SHU_CONCERNS["query"]}>${this.#summary()}${this.#indexHead()}${this.#typeChoices()}</div>`;
		// A stream shows one type's records, so a text query across every type shows the table.
		const streamed = this.#layout !== INDEX_LAYOUT.table && this.indexedType !== undefined;
		// The stream's element upgrades once its module loads, and its host then gives it its records.
		if (streamed && !streamLoaded()) void recordStream().then(() => this.requestUpdate(), refusalShown);
		const shown = streamed
			? html`<shu-record-stream ${ref(this.#stream)} .layout=${this.#layout as TStreamLayout} @row-click=${this.onRowClick}></shu-record-stream>`
			: html`<shu-result-table ${ref(this.#table)} @sort-change=${this.onSortChange} @row-click=${this.onRowClick}></shu-result-table>`;
		return html`<div class="results-pane" data-concern=${SHU_CONCERNS["query"]}>${this.#summary()}${this.#indexHead()}${refusal === undefined ? nothing : readEarlierTpl(refusal)}${this.#countRefusal()}${this.#starts()}${this.#selected()}${shown}</div>`;
	}

	/** Why the groups weren't counted, where their count read was refused: the rows show without their counts. */
	#countRefusal(): TemplateResult | typeof nothing {
		if (this.#countRead === undefined) return nothing;
		return loadRefusalTpl(this.#counts);
	}

	/** How many records are selected, a control that selects every listed one, and the calls that each of several selected records offers. */
	#selected(): TemplateResult | typeof nothing {
		if (this.selectedIds.size === 0) return nothing;
		const rows = residentRows(this.#source, Number.POSITIVE_INFINITY);
		const all = rows.map(idOf);
		return html`<shu-selected-steps .records=${rows.filter((row) => this.selectedIds.has(idOf(row)))} .listed=${rows.length} @select-all=${() => this.#selectRecords(all)}></shu-selected-steps>`;
	}

	/** Whether the reader opened or closed the form that starts a record, and undefined until they do. */
	@state() private accessor startsOpen: boolean | undefined = undefined;

	/** The form that creates a record of the index's type from one value, where the type states how its index starts one. It is open where the index lists no
	 *  record. The record it creates is listed once it is written. A reader who may not make the call sees its locked control, which opens the pane's access. */
	#starts(): TemplateResult | typeof nothing {
		const starts = this.indexedType?.index?.starts;
		if (starts === undefined) return nothing;
		const [input] = waypointPlaceholders(starts.waypoint);
		const call = { method: WAYPOINT_ENSURE_METHOD, params: waypointParams(starts.waypoint), invoke: CALL_INVOKE.inline, waypointFills: { input } };
		const closed = (): void => void (this.startsOpen = undefined);
		const offered = this.#offered.named(call.method);
		if (offered.lacks !== undefined)
			return html`<button type="button" data-concern=${SHU_CONCERNS["index-starts"]} ${stepControl(offered, { title: starts.summary }, () => void (this.startsOpen = true))}>${starts.summary}</button>`;
		const open = this.startsOpen === undefined ? this.#counted?.total === 0 : this.startsOpen;
		return disclosure(starts.summary, offeredCallForm(call, operationLabel(stepVerb(starts.waypoint, [])), { succeeded: closed, cancelled: closed }), open, {
			onToggle: (shown) => void (this.startsOpen = shown),
			concern: pageConcern("index-starts"),
		});
	}

	/** The index where the address holds no query: each type a reader opens as a link to it, and one chip for each group of types the index
	 *  hides until it is shown. */
	#typeChoices(): TemplateResult {
		if (!hasCatalog()) return waitingTpl(html`Reading actuality's types…`);
		const groups = catalog().groups;
		const shown = this.#shownGroups;
		const chips = groups.map(
			({ group, label, types }): TChip => ({
				id: group,
				label,
				checked: shown.has(group),
				count: counted(types.length),
				concern: { concern: SHU_CONCERNS["index-type-group"], key: group },
			}),
		);
		const listed = listedTypes(catalog().concerns.persisted, shown);
		return emptyState({
			message: "This address names no type and no search, so these are the types whose records can be listed.",
			concern: pageConcern("index-types"),
			next: html`<ul class="type-list">${listed.map((type) => html`<li>${typeRef(type, pageConcern("address-type", type))}</li>`)}</ul>
				${
					groups.length === 0
						? nothing
						: html`<span class="group" ${roleOf("group", "Hidden types")}><shu-chip-group .chips=${chips} .onToggle=${(id: string, checked: boolean) => this.#showGroup(id as TTypeGroupKey, checked)}></shu-chip-group></span>`
				}`,
		});
	}

	/** Shows or hides the types of a group in the list of types. */
	#showGroup(group: TTypeGroupKey, shows: boolean): void {
		this.#shownGroups = new Set(listWith([...this.#shownGroups], group, shows));
		this.requestUpdate();
	}

	/** Shows the index in `layout`. */
	#showAs(layout: TIndexLayout): void {
		this.#apply({ layout });
	}

	// U-DECISION: the order derives from the address, the layout and the catalog's defaultOrder; the server's resolved sort isn't
	// written back to the address, so the address states only what the reader chose.
	/** The order of the index's records, where its layout resolves: from the query and the layout, not from a read. */
	#order(): TIndexOrder | undefined {
		const shown = resolveLayout(route().layout, this.indexedType);
		return shown.ok ? indexOrder(viewQuery(), this.indexedType, shown.layout) : undefined;
	}

	/** The line above the records, outside the settings: the access of the records and the count, after the type as a link to it, each sub-search, the text and the order
	 *  while the settings, which state those, are closed. A part a setting changes opens that setting's control. */
	#summary(): TemplateResult | typeof nothing {
		const control = (text: string, setting: TPageConcern) =>
			settingsLinkTpl(text, pageConcern("query-summary-part", summaryPartKey(setting)), () => void this.openSetting(setting));
		// U-DECISION: the access the summary states is of the records the index read, its first page, which the count bounds.
		const counted = this.#counted;
		const access = counted === null || counted.total === 0 ? [] : [accessScopeText(this.#accessScope)];
		// U-DECISION: a page in thread order holds whole threads and isn't windowed, so the summary states how many of the counted
		// records it shows ("3 of 40 records"); a windowed layout reads each row as the reader reaches it, so it states the count alone.
		const shown = this.#reading?.threaded === true ? this.results.length : undefined;
		// A count no read has stated is pending, as every view's wait is. An address that holds no query and a refused read have no count
		// to wait for: the list of types and the refusal are what shows.
		const awaited = this.holdsQuery && this.#refusal === undefined ? [waitingInLineTpl(html`Reading the records…`, this.#page.signal)] : [];
		const count = counted === null ? awaited : [foundRef(counted, shown)];
		return settingsSummaryTpl([...(this.showControls ? [] : summaryParts(viewQuery(), control)), ...access, ...count], pageConcern("query-summary"));
	}

	/** The Index settings, in its column while the settings tap action shows them: the type, its sub-searches, the class expression,
	 *  the layout, and the order and its direction. */
	#indexHead(): TemplateResult | typeof nothing {
		if (!this.showControls) return nothing;
		const concern = this.indexedType;
		const shown = resolveLayout(route().layout, concern);
		const label = this.qLabel;
		const fields = html`
			<shu-field label=${fieldLabel(ViewQuerySchema.shape.label)}
				><shu-combobox concern=${SHU_CONCERNS["type-select"]} label=${fieldLabel(ViewQuerySchema.shape.label)} placeholder="type..." .options=${this.#typeOptions} .value=${label === undefined ? "" : label}
					@combo-change=${(e: CustomEvent<{ value: string }>) => this.chooseType(e.detail.value)}></shu-combobox
			></shu-field>
			${subSearchSelects(label, route().x, INDEX_SUB_SEARCH, (field, values) => this.#applySubSearch(field, values))}
			${writtenExpressionField(label, route().x, SHU_CONCERNS["expression"], undefined, (written) => this.#applyWritten(written))}
			<shu-field label=${fieldLabel(ViewQuerySchema.shape.layout)}
				>${segmentedGroup(fieldLabel(ViewQuerySchema.shape.layout), availableLayouts(concern).map(layoutChoice), shown.ok ? shown.layout : undefined, (layout) => this.#showAs(layout))}</shu-field
			>
			${this.#orderSettings()}`;
		return settingsAreaTpl("Index settings", fields, pageConcern("index-settings"));
	}

	/** The order of the Index settings: the category field the records are grouped by (`indexGroupFields`), the field among the type's
	 *  declared sortable fields and the direction, or the fixed order of the thread layout and of a search, which the settings state rather
	 *  than offer. */
	#orderSettings(): TemplateResult | typeof nothing {
		const concern = this.indexedType;
		const order = this.#order();
		if (concern === undefined || order === undefined) return nothing;
		// U-DECISION: the thread layout reads in THREAD_ORDER, newest first, and a search ranks by match. The settings state that fixed
		// order in place of the field and the direction, which apply to the table and the cards.
		if (order.kind !== INDEX_ORDER.field)
			return html`<shu-field label=${fieldLabel(ViewQuerySchema.shape.sort)}><span tabindex="-1" data-concern=${SHU_CONCERNS["query-sort"]}>${orderText(order)}</span></shu-field>`;
		const directions = SortOrderSchema.options.map((value) => ({ value, label: ORDER_DIRECTION[value], concern: pageConcern("query-order", value) }));
		const fieldsOf = (fields: readonly string[], chosen: string | undefined) => fields.map((field) => optionTpl(field, chosen));
		const choice = (e: Event): string | null => (e.target as HTMLSelectElement).value || null;
		// A group orders the read, so the field the records are sorted by is offered only where they aren't grouped.
		return html`<shu-field label=${`${SHU_SYMBOLS.group.glyph} ${fieldLabel(ViewQuerySchema.shape.group)}`} term=${ifDefined(order.grouped ? catalog().fieldIri(concern.label, order.field) : undefined)}
				><select data-concern=${SHU_CONCERNS["query-group"]} @change=${(e: Event) => this.#apply({ group: choice(e) })}>
					${optionTpl("", order.grouped ? undefined : "", "none")}
					${fieldsOf(indexGroupFields(concern, catalog().categoryFieldsOf(concern.label)), order.grouped ? order.field : undefined)}
				</select></shu-field
			>
			${
				order.grouped
					? nothing
					: html`<shu-field label=${fieldLabel(ViewQuerySchema.shape.sort)} term=${ifDefined(catalog().fieldIri(concern.label, order.field))}
							><select data-concern=${SHU_CONCERNS["query-sort"]} @change=${(e: Event) => this.#apply({ sort: choice(e) })}>${fieldsOf(concern.sortable, order.field)}</select></shu-field
						>`
			}
			<shu-field label=${fieldLabel(ViewQuerySchema.shape.order)}
				>${segmentedGroup(fieldLabel(ViewQuerySchema.shape.order), directions, order.order, (value) => this.#apply({ order: value }))}</shu-field
			>`;
	}
}

defineElement(SHU_TAG.GRAPH_QUERY, ShuGraphQuery);
