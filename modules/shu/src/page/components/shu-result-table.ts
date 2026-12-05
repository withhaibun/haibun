/**
 * <shu-result-table>: the shared sortable, clickable individual table for the main query pane and filter columns. It
 * renders a fixed header row plus a virtualized body: a WindowedSource holds the rows, which are painted through
 * <shu-virtual-column>, so a result set of millions renders only the rows in view (with the custom glyph scrollbar for
 * position and jump), never a full DOM table. The parent owns the RPC and the source; this element owns the header,
 * sort indicators, row selection, group headers, and time dimming, all derived declaratively from the source and state
 * (without imperative DOM mutation, so a re-render never accumulates listeners or drops classes).
 *
 * Callers give it data one of two ways: `setResults(rows)` for an already-resident set (a text search's match page), or
 * `setSource(source)` for a paged/lazy set fetched a window at a time. Both drive the same render.
 *
 * Events dispatched:
 *   row-click: { individualId, label, ctrlKey }, or { individualId: null, deselect: true } on an empty-area click
 *   sort-change: { field, order }
 */
import { html, css, nothing, unsafeCSS, type TemplateResult } from "lit";
import { join } from "lit/directives/join.js";
import { SHU_VIEWPORT_CSS, shuBaseStyles } from "./styles.js";
import { ShuElement, type TLinkedData } from "./shu-element.js";
import { MAX_PAGE_ROWS, statedRecords, viewCollection } from "@haibun/core/lib/domains/hypermedia.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { SHU_EVENT, SHU_TAG, TIME_SYNC_CLASS } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import * as z from "zod";
import { ResultTableSchema } from "../../domains/schemas.js";
import { formatInstant, isDateValue, readerZone } from "../derivations/time-format.js";
import { ellipsize } from "@haibun/core/lib/domains/util.js";
import { getIdField, getPropertyOrder } from "../controllers/catalog-controller.js";
import "./shu-virtual-column.js";
import "./shu-record-steps.js";
import { rowAfterKey, virtualColumnCss, type ShuVirtualColumn } from "./shu-virtual-column.js";
import { arrayWindowedSource, residentRows, statedCountOf, type WindowedSource } from "../derivations/windowed-source.js";
import { TimelineViewController } from "../controllers/timeline-view-controller.js";
import { countRef, fieldRef, recordRef } from "./shu-ref.js";
import { recordAccessTpl } from "./shu-access-level.js";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { idOf, isVisibleKey, recordTime } from "../controllers/record-controller.js";
import { persistedTypeOf, referenceOf } from "../derivations/record-fields.js";
import { selectedAfter } from "../derivations/row-selection.js";

/** The narrowest a column gets before the table scrolls sideways instead of squeezing further. */
const MIN_COLUMN = "12ch";

type VertexRow = Record<string, unknown>;

/** A cell's text cap: past it the value is ellipsized, and the row stays one line. The full value is in the record the row opens. */
const CELL_MAX = 50;
/** The class of a row of the table, a placeholder row the window hasn't read among them. */
const ROW_CLASS = "clickable-row";
const CELL_SEPARATOR = ", ";

export class ShuResultTable extends ShuElement<typeof ResultTableSchema> {
	/** The instant this view shows, which is the page's time cursor or the moment `data-snapshot-time` states. */
	readonly #timeline = new TimelineViewController(this);
	// A row is as wide as the header: the virtualizer places each row absolutely, which would shrink it to its content and
	// narrow its columns below the header's.
	static styles = [
		shuBaseStyles,
		virtualColumnCss,
		// Columns keep a readable width instead of being squeezed to fit: past the column's width the table scrolls sideways,
		// header and rows together, since both take the sum of the columns' floors as their width. The virtualizer places its rows
		// absolutely, so the rows' width is stated rather than read from them. The area scrolls only sideways; the rows scroll
		// on the column's own rail.
		// Header and every row share one grid template (one track per visible column) so columns line up; the header reserves the
		// scrollbar's width on the right so its tracks match the virtualized rows' width.
		css`
			:host { ${unsafeCSS(SHU_VIEWPORT_CSS)} position: relative; }
			.results-wrapper { display: flex; flex: 1; min-height: 0; }
			.results-area { flex: 1; min-width: 0; display: flex; flex-direction: column; min-height: 0; overflow: auto hidden; }
			.grid-header { min-width: var(--result-min); }
			shu-virtual-column { min-width: calc(var(--result-min) + var(--shu-scrollbar-w)); }
			.grid-header, .clickable-row { display: grid; grid-template-columns: var(--result-cols, 1fr); align-items: center; }
			.grid-header { margin-right: var(--shu-scrollbar-w); background: var(--shu-bg-soft); flex-shrink: 0; }
			.grid-header > .th {
				padding: 3px var(--shu-space-3); font-weight: 500; color: var(--shu-fg-muted); font-size: 0.85em; letter-spacing: 0.3px;
				cursor: default; user-select: none; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
			}
			.grid-header > .th.sortable { cursor: pointer; }
			.grid-header > .th.sortable:hover { color: var(--shu-fg); background: var(--shu-bg-input); }
			.grid-header > .th.sorted { font-weight: 700; color: var(--shu-fg); }
			.clickable-row { cursor: pointer; width: 100%; }
			.clickable-row > .td { padding: 1px var(--shu-space-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
			.clickable-row:hover { background: var(--shu-bg-hover); }
			.clickable-row.selected { background: var(--shu-bg-info-soft); }
			.group-header {
				grid-column: 1 / -1; background: var(--shu-bg-input); color: var(--shu-fg-muted); font-size: 0.75em; font-weight: 600;
				letter-spacing: 0.5px; padding: var(--shu-space-2) var(--shu-space-3);
			}
			.result-total {
				position: absolute; bottom: var(--shu-space-1); right: var(--shu-space-2);
				font-size: var(--shu-font-md); color: var(--shu-fg-muted); pointer-events: none; font-weight: 500;
			}
		`,
	];

	/** The rows this table shows: the resident window where the set is paged, and the count the whole set holds. Usually
	 *  reached through the query view's summary; standalone tables summarize themselves. */
	summarizeForContext(): TLinkedData | null {
		const { total, saturated } = statedCountOf(this.#source);
		if (total === 0) return null;
		return viewCollection({
			id: "view:result-table",
			name: "the rows this table shows",
			items: this.#residentSample(Number.POSITIVE_INFINITY),
			totalItems: total,
			stated: { saturated, ...(this.persistedAs ? { queryType: this.persistedAs } : {}) },
		});
	}

	/** The records of the rows the table holds, each a typed row; a row of an ad-hoc result doesn't name a record. */
	override presents(): readonly TRecordName[] {
		return this.#residentSample(MAX_PAGE_ROWS).flatMap((row) => {
			const label = persistedTypeOf(row);
			return label === undefined ? [] : [{ label, id: idOf(row) }];
		});
	}

	private allProperties: string[] = [];
	private sortableFields: ReadonlySet<string> = new Set();
	persistedAs = "";
	/** The address of what the rows count, which the total links: the query, the type or the listing the host shows. */
	collection: string | undefined = undefined;

	#collectionHref(): string {
		if (this.collection === undefined) throw new Error("<shu-result-table> states a total without the address of what it counts; its host sets collection");
		return this.collection;
	}
	private selectedIds = new Set<string>();
	#multiType = false;
	#residentSource = arrayWindowedSource<VertexRow>([], []);
	#source: WindowedSource<VertexRow> = this.#residentSource;
	#unsub: (() => void) | null = null;

	constructor() {
		super(ResultTableSchema, { sortOrder: "desc", selectable: true, displayMode: "full", total: 0, limit: 100, offset: 0, paginated: false });
		this.#subscribe();
	}

	protected override onDisconnected(): void {
		this.#unsub?.();
		this.#unsub = null;
	}

	/** Public state update, allows parent components to configure sort, display mode, etc. */
	updateState(partial: Partial<z.infer<typeof ResultTableSchema>>): void {
		this.setState(partial);
	}

	/** Set the server-advertised sortable surface for the current label. Only headers whose field is in this set render as clickable sort triggers, others render as plain text. An empty set means the server doesn't offer sorting (a text search across mixed types where a single label's sort doesn't apply). */
	setSortableFields(fields: ReadonlyArray<string>): void {
		this.sortableFields = new Set(fields);
	}

	/** Set an already-resident result set (a text search's match page). Derives the visible columns immediately. */
	setResults(rows: VertexRow[]): void {
		this.#residentSource.set(rows);
		this.#activate(this.#residentSource);
		this.#deriveColumns(rows);
		this.requestUpdate();
	}

	/** Drive the table from a paged/lazy source (the parent fetches a window at a time). Columns derive from the first
	 *  resident window; total and position come from the source. */
	setSource(source: WindowedSource<VertexRow>): void {
		this.#activate(source);
		this.allProperties = [];
		this.#deriveFromResident();
		this.requestUpdate();
	}

	getSelectedIds(): Set<string> {
		return this.selectedIds;
	}

	deselectAll(): void {
		if (this.selectedIds.size === 0) return;
		this.selectedIds.clear();
		this.requestUpdate();
	}

	#subscribe(): void {
		this.#unsub?.();
		this.#unsub = this.#source.subscribe(() => {
			if (this.allProperties.length === 0) this.#deriveFromResident(); // first window arrived: derive columns once
			this.requestUpdate(); // total / newly-fetched rows changed
		});
	}

	#activate(source: WindowedSource<VertexRow>): void {
		if (source === this.#source) return;
		this.#source = source;
		this.#subscribe();
	}

	/** The rows the source holds: all of a resident set, or the fetched windows of a lazy one. `cap` is for a caller that
	 *  reads a sample, as deriving the columns does; a caller stating what the view holds takes them all, since how many
	 *  of them a page carries is what the harvest holds. */
	#residentSample(cap: number): VertexRow[] {
		return residentRows(this.#source, cap);
	}

	#deriveFromResident(): void {
		const sample = this.#residentSample(200);
		if (sample.length > 0) this.#deriveColumns(sample);
	}

	#deriveColumns(rows: readonly VertexRow[]): void {
		const propSet = new Set<string>();
		for (const v of rows) for (const k of Object.keys(v)) if (isVisibleKey(k, this.persistedAs)) propSet.add(k);
		const relOrder = getPropertyOrder(this.persistedAs).filter((p) => propSet.has(p));
		const rest = Array.from(propSet)
			.filter((p) => !relOrder.includes(p))
			.sort();
		this.allProperties = [...relOrder, ...rest];
		const firstType = rows[0]?.["@type"];
		this.#multiType = rows.some((v) => v["@type"] && v["@type"] !== firstType);
	}

	private getVisibleProperties(displayMode: string, fixedProperty?: string): string[] {
		if (displayMode === "objects") {
			// Show only the individual identity: all rows share the fixed property value.
			return this.allProperties.filter((p) => p !== fixedProperty).slice(0, 1);
		}
		if (displayMode === "pairs") {
			const label = persistedTypeOf(this.#source.rowAt(0) ?? {});
			const idProp = label ? this.allProperties.find((p) => p === getIdField(label)) : undefined;
			if (!idProp) return fixedProperty ? [fixedProperty] : this.allProperties.slice(0, 2);
			return fixedProperty ? [idProp, fixedProperty] : this.allProperties.slice(0, 2);
		}
		// Full mode, show all properties, hide the fixed one (redundant in filtered results).
		return fixedProperty ? this.allProperties.filter((p) => p !== fixedProperty) : this.allProperties;
	}

	#props: string[] = [];

	render(): TemplateResult {
		const { sortBy, sortOrder, displayMode, fixedProperty } = this.state;
		const props = this.getVisibleProperties(displayMode, fixedProperty);
		this.#props = props;
		const stated = statedCountOf(this.#source);
		// A readable floor per column; more columns than fit make the table scroll rather than shrink each to zero width.
		const cols = props.length > 0 ? `repeat(${props.length}, minmax(${MIN_COLUMN}, 1fr))` : "1fr";
		const width = `calc(${props.length} * ${MIN_COLUMN})`;
		return html`
			<div class="results-wrapper" data-testid="query-results">
				<div class="results-area" data-testid="query-table" style=${`--result-cols:${cols};--result-min:${width}`} @click=${this.#onAreaClick}>
					<div class="grid-header">
						${props.map((p) => {
							const sortable = this.sortableFields.has(p);
							const isSorted = sortable && sortBy === p;
							const indicator = isSorted ? (sortOrder === "asc" ? " ▲" : " ▼") : "";
							return html`<span class=${["th", isSorted ? "sorted" : "", sortable ? "sortable" : ""].filter(Boolean).join(" ")} data-field=${sortable ? p : ""} @click=${sortable ? () => this.#onSort(p) : null}>${p}${indicator}</span>`;
						})}
					</div>
					<shu-virtual-column .source=${this.#source} .renderRow=${(i: number, r: unknown) => this.#renderRow(i, r)}></shu-virtual-column>
				</div>
			</div>
			${stated.total > 0 ? html`<span class="result-total">${countRef(statedRecords(stated), this.#collectionHref(), "query-total")}</span>` : ""}
		`;
	}

	#renderRow = (index: number, row: unknown): TemplateResult => {
		const v = row as VertexRow | undefined;
		if (!v) return html`<div class=${ROW_CLASS} aria-hidden="true">${this.#props.map(() => html`<span class="td">&nbsp;</span>`)}</div>`;
		const vid = idOf(v);
		const vlabel = persistedTypeOf(v);
		const prev = this.#source.rowAt(index - 1);
		// Group header when the @type changes from the previous row, only in a multi-type set, and skipped at a not-yet-fetched
		// window boundary (prev undefined), where it self-corrects once that page loads.
		const groupHeader = this.#multiType && index > 0 && prev !== undefined && v["@type"] !== prev["@type"] ? html`<div class="group-header">${String(v["@type"] ?? "")}</div>` : "";
		const dim = this.#isFutureRow(v) ? TIME_SYNC_CLASS.FUTURE : "";
		const selected = vid && this.selectedIds.has(vid) ? "selected" : "";
		const rowSteps =
			selected && vid && vlabel
				? html`<div class="row-record-steps" style="grid-column: 1 / -1; padding: 2px 8px;" @click=${(e: Event) => e.stopPropagation()}>
					<shu-record-steps compact label=${vlabel} record-id=${vid} .links=${(v as { _links?: Record<string, import("@haibun/core/lib/domains/hypermedia.js").TCallLink> })._links}></shu-record-steps>
				</div>`
				: nothing;
		return html`${groupHeader}<div
				class=${[ROW_CLASS, selected, dim].filter(Boolean).join(" ")}
				data-individual-id=${vid}
				data-persisted-as=${vlabel || ""}
				data-row=${index}
				tabindex="-1"
				@click=${(e: Event) => this.#onRowClick(e, vid, vlabel)}
				@keydown=${(e: KeyboardEvent) => this.#onRowKey(e, vid, vlabel)}
			>
			${this.#props.map((p, j) => {
				const testId = j === 0 ? (index === 0 ? "query-row-first" : "query-row") : "";
				const level = p === LinkRelations.ACCESS_LEVEL.rel ? recordAccessTpl(vlabel ?? this.persistedAs, v) : undefined;
				if (level !== undefined) return html`<span class="td" data-testid=${testId}>${level}</span>`;
				const value = this.#cellValue(v[p], vlabel ?? this.persistedAs, p);
				return html`<span class="td" title=${value.text} data-testid=${testId}>${value.content}</span>`;
			})}
			${rowSteps}
		</div>`;
	};

	#cellValue(value: unknown, label: string, field: string): { text: string; content: TemplateResult | string } {
		if (Array.isArray(value)) {
			const items = value.map((item) => this.#cellValue(item, label, field));
			const content = join(
				items.map((item) => item.content),
				CELL_SEPARATOR,
			);
			return { text: items.map((item) => item.text).join(CELL_SEPARATOR), content: html`${content}` };
		}
		const reference = referenceOf(value);
		if (reference) return { text: reference.text, content: recordRef({ persistedAs: reference.name.label, id: reference.name.id }) };
		const text = value !== null && typeof value === "object" ? JSON.stringify(value) : String(value ?? "");
		if (typeof value === "string" && label !== "") {
			const content = fieldRef(label, field, value);
			if (typeof content !== "string") return { text, content };
		}
		return { text, content: isDateValue(text) ? formatInstant(text, new Date(), readerZone()) : ellipsize(text, CELL_MAX) };
	}

	#isFutureRow(v: VertexRow): boolean {
		const ts = recordTime(v, this.persistedAs);
		return ts !== null && this.#timeline.isFuture(ts);
	}

	#onSort(field: string): void {
		const { sortBy, sortOrder } = this.state;
		const order = sortBy === field ? (sortOrder === "asc" ? "desc" : "asc") : "asc";
		this.dispatchEvent(new CustomEvent(SHU_EVENT.SORT_CHANGE, { detail: { field, order }, bubbles: true, composed: true }));
	}

	#onRowClick(e: Event, vid: string, vlabel: string | undefined): void {
		e.stopPropagation(); // an empty-area click deselects; a row click must not also reach #onAreaClick
		if (!this.state.selectable || !vid) return;
		const multi = (e as MouseEvent).ctrlKey || (e as MouseEvent).metaKey;
		this.selectedIds = selectedAfter(this.selectedIds, vid, multi);
		this.requestUpdate();
		this.dispatchEvent(new CustomEvent(SHU_EVENT.ROW_CLICK, { detail: { individualId: vid, label: vlabel, ctrlKey: multi }, bubbles: true, composed: true }));
	}

	/** Enter on a focused row does what a press on it does. A key in a control the row holds, such as a link in a cell, stays with it. */
	#onRowKey(e: KeyboardEvent, vid: string, vlabel: string | undefined): void {
		if (e.key !== "Enter" || e.composedPath()[0] !== e.currentTarget) return;
		e.preventDefault();
		this.#onRowClick(e, vid, vlabel);
	}

	/** The rows the table draws, in the order of their indexes. */
	#rows(): HTMLElement[] {
		const rows = [...this.renderRoot.querySelectorAll<HTMLElement>(`.${ROW_CLASS}[data-row]`)];
		return rows.sort((a, b) => Number(a.dataset.row) - Number(b.dataset.row));
	}

	override items(): readonly HTMLElement[] {
		return this.#rows();
	}

	/** The row `key` moves the reader on `item` to, among every row of the table, drawing a row outside the window first. */
	override itemAfterKey(item: HTMLElement, key: string): Promise<HTMLElement | undefined> {
		const column = this.shadowRoot?.querySelector<ShuVirtualColumn>(SHU_TAG.VIRTUAL_COLUMN);
		if (column === null || column === undefined) return Promise.resolve(undefined);
		return rowAfterKey(column, () => this.#rows(), statedCountOf(this.#source).total, item, key);
	}

	#onAreaClick = (e: Event): void => {
		if (!this.state.selectable) return;
		if ((e.target as HTMLElement).closest(`.${ROW_CLASS}`)) return; // handled by #onRowClick
		this.deselectAll();
		this.dispatchEvent(new CustomEvent(SHU_EVENT.ROW_CLICK, { detail: { individualId: null, deselect: true }, bubbles: true, composed: true }));
	};
}

defineElement(SHU_TAG.RESULT_TABLE, ShuResultTable);
