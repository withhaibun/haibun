/**
 * <shu-result-table>: the shared sortable, clickable individual table for the main query pane and filter columns. It
 * renders a fixed header row plus a virtualized body: a WindowedSource holds the rows, which are painted through
 * <shu-virtual-column>, so a result set of millions renders only the rows in view (with the custom glyph scrollbar for
 * position and jump), never a full DOM table. The parent owns the RPC and the source; this element owns the header,
 * sort indicators, row selection, the headings of the groups it groups its rows in, a selected row's detail, and time dimming, all derived declaratively from the source and state
 * (without imperative DOM mutation, so a re-render never accumulates listeners or drops classes).
 *
 * Callers give it data one of two ways: `setResults(rows)` for an already-resident set (a text search's match page), or
 * `setSource(source)` for a paged/lazy set fetched a window at a time. Both drive the same render.
 *
 * Events dispatched:
 *   row-click: { individualId, label, ctrlKey }, or { individualId: null, deselect: true } on an empty-area click
 *   sort-change: { field, order }
 */
import { pageConcern, SHU_CONCERNS } from "../../domains/concern-targets.js";
import { html, css, nothing, unsafeCSS, type TemplateResult } from "lit";
import { join } from "lit/directives/join.js";
import { SHU_VIEWPORT_CSS, shuBaseStyles } from "./styles.js";
import { ShuElement, type TLinkedData } from "./shu-element.js";
import { MAX_PAGE_ROWS, statedRecords, viewCollection } from "@haibun/core/lib/domains/hypermedia.js";
import { curieOf, type TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { TASK_UNRESOLVED_FIELD } from "@haibun/core/lib/records/domains/task-state.js";
import { UnheldCauseSchema } from "@haibun/core/lib/domains/refusal.js";
import { referenceTpl } from "./reference-statement.js";
import { GROUP_MARK, SHU_EVENT, SHU_TAG, TIME_SYNC_CLASS } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import * as z from "zod";
import { ResultTableSchema } from "../../domains/schemas.js";
import { formatInstant, isDateValue, readerZone } from "../derivations/time-format.js";
import { ellipsize } from "@haibun/core/lib/domains/util.js";
import { getIdField, getPropertyOrder } from "../controllers/catalog-controller.js";
import "./shu-virtual-column.js";
import "./shu-row-detail.js";
import { rowAfterKey, virtualColumnCss, WINDOW_CHANGED, type ShuVirtualColumn } from "./shu-virtual-column.js";
import { arrayWindowedSource, residentRows, statedCountOf, type WindowedSource } from "../derivations/windowed-source.js";
import { TimelineViewController } from "../controllers/timeline-view-controller.js";
import { countRef, fieldRef, recordRef } from "./shu-ref.js";
import { recordAccessTpl } from "./shu-access-level.js";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { idOf, isVisibleKey, recordsOfRows, recordTime, rowKeyOf } from "../controllers/record-controller.js";
import { persistedTypeOf, referenceOf } from "../derivations/record-fields.js";
import { jsonTpl } from "./json-disclosure.js";
import { selectedAfter } from "../derivations/row-selection.js";
import { groupCountKeyOf, groupHeadingOf } from "../derivations/row-groups.js";
import { decorative, tablePart } from "./accessible-attributes.js";
import { TABLE_ROLE } from "../../domains/aria.js";
import { correctionBadgeTpl, stalenessBadgeTpl } from "./state-badge.js";
import { correctionOfRow, stalenessOfRow } from "../derivations/state-badge.js";

// U-DECISION: a column's floor is stated in the type scale's tokens rather than in `ch`. A `ch` resolves against the font of the grid
// that uses it, and the header and the rows set their fonts apart, so a floor in `ch` gave their columns different widths once the
// floors bound and the table scrolled sideways.
/** The narrowest a column gets before the table scrolls sideways instead of squeezing further. */
const MIN_COLUMN = "calc(8 * var(--shu-font-md))";
/** The narrowest a column of instants gets: wide enough for the longest form `formatInstant` writes, such as "Nov 29, 2025, 12:34". */
const MIN_INSTANT_COLUMN = "calc(12 * var(--shu-font-md))";

type VertexRow = Record<string, unknown>;

/** How a sorted column states its order: its ARIA value and its mark. */
const SORT_DIRECTION = { asc: { aria: "ascending", mark: "▲" }, desc: { aria: "descending", mark: "▼" } } as const;

/** Whether every value `rows` hold under `field` states an instant, where they hold one. */
const statesInstants = (rows: readonly VertexRow[], field: string): boolean => {
	const values = rows.map((row) => row[field]).filter((value) => value !== undefined && value !== null && value !== "");
	return values.length > 0 && values.every((value) => typeof value === "string" && isDateValue(value));
};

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
				cursor: default; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
			}
			.grid-header > .th.sorted { font-weight: 700; color: var(--shu-fg); }
			.sort-button { font: inherit; color: inherit; background: none; border: 0; padding: 0; cursor: pointer; max-inline-size: 100%; overflow: hidden; text-overflow: ellipsis; }
			.sort-button:hover { color: var(--shu-fg); text-decoration: underline; }
			.row-item { width: 100%; }
			.clickable-row { cursor: pointer; width: 100%; }
			.clickable-row > .td { padding: 1px var(--shu-space-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
			.clickable-row > .td.instant { white-space: normal; text-overflow: clip; }
			.clickable-row:hover { background: var(--shu-bg-hover); }
			.clickable-row.selected { background: var(--shu-bg-info-soft); }
			.row-detail { grid-column: 1 / -1; }
			.group-header {
				grid-column: 1 / -1; background: var(--shu-bg-input); color: var(--shu-fg-muted); font-size: 0.75em; font-weight: 600;
				letter-spacing: 0.5px; padding: var(--shu-space-2) var(--shu-space-3);
			}
			.group-header.pinned { margin-right: var(--shu-scrollbar-w); flex-shrink: 0; border-bottom: 1px solid var(--shu-border); }
			.group-count { font-weight: 400; }
			.result-total {
				position: absolute; bottom: var(--shu-space-1); right: var(--shu-space-2);
				font-size: var(--shu-font-md); color: var(--shu-fg-muted); font-weight: 500;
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
		return recordsOfRows(this.#residentSample(MAX_PAGE_ROWS));
	}

	private allProperties: string[] = [];
	/** The columns whose values state instants, which take the wider floor and wrap rather than cut their dates. */
	#instantColumns: ReadonlySet<string> = new Set();
	private sortableFields: ReadonlySet<string> = new Set();
	persistedAs = "";
	/** The address of what the rows count, which the total links: the query, the type or the listing the host shows. */
	collection: string | undefined = undefined;

	#collectionHref(): string {
		if (this.collection === undefined) throw new Error("<shu-result-table> shows a total but has no address for the collection it counts. Its host sets the collection property.");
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
		this.#instantColumns = new Set(this.allProperties.filter((p) => statesInstants(rows, p)));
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
		const floors = props.map((p) => (this.#instantColumns.has(p) ? MIN_INSTANT_COLUMN : MIN_COLUMN));
		const cols = props.length > 0 ? floors.map((floor) => `minmax(${floor}, 1fr)`).join(" ") : "1fr";
		const width = props.length > 0 ? `calc(${floors.join(" + ")})` : MIN_COLUMN;
		// U-DECISION: the table states the ARIA table pattern (table, row, columnheader, cell) over its grid, since the virtualizer
		// places each row on its own and a native <table> can't hold them. A sortable header is a button inside its columnheader, which
		// states its order through aria-sort, so a reader and an agent read the sort from the accessibility tree.
		return html`
			<div class="results-wrapper" data-concern=${SHU_CONCERNS["query-results"]}>
				<div class="results-area" ${tablePart(TABLE_ROLE.table, { rowcount: stated.total + 1 })} data-concern=${SHU_CONCERNS["query-table"]} style=${`--result-cols:${cols};--result-min:${width}`} @click=${this.#onAreaClick}>
					<div class="grid-header" ${tablePart(TABLE_ROLE.row, { rowindex: 1 })}>${props.map((p) => this.#headerTpl(p, sortBy, sortOrder))}</div>
					${this.#pinnedGroupTpl()}
					<shu-virtual-column .rowsRole=${TABLE_ROLE.rowgroup} .source=${this.#source} .rowKey=${rowKeyOf} .renderRow=${(i: number, r: unknown) => this.#renderRow(i, r)}></shu-virtual-column>
				</div>
			</div>
			${stated.total > 0 ? html`<span class="result-total">${countRef(statedRecords(stated), this.#collectionHref(), pageConcern("query-total"))}</span>` : ""}
		`;
	}

	/** A column's header: a button that sorts by the column where the read sorts by it, which states the order of its sort. */
	#headerTpl(field: string, sortBy: string | undefined, sortOrder: "asc" | "desc"): TemplateResult {
		if (!this.sortableFields.has(field)) return html`<span class="th" ${tablePart(TABLE_ROLE.columnheader)}>${field}</span>`;
		const sorted = sortBy === field;
		const direction = sorted ? SORT_DIRECTION[sortOrder] : undefined;
		return html`<span class=${sorted ? "th sorted" : "th"} ${tablePart(TABLE_ROLE.columnheader, { sort: direction === undefined ? "none" : direction.aria })} data-field=${field}
			><button type="button" class="sort-button" @click=${() => this.#onSort(field)}>${field}${direction === undefined ? nothing : html`<span ${decorative()}> ${direction.mark}</span>`}</button></span
		>`;
	}

	#renderRow = (index: number, row: unknown): TemplateResult => {
		const v = row as VertexRow | undefined;
		if (!v) return html`<div class=${ROW_CLASS} ${decorative()}>${this.#props.map(() => html`<span class="td">&nbsp;</span>`)}</div>`;
		const rowIndex = index + 2;
		const vid = idOf(v);
		const vlabel = persistedTypeOf(v);
		const heading = this.#groupHeadingTpl(index, v);
		const dim = this.#isFutureRow(v) ? TIME_SYNC_CLASS.FUTURE : "";
		const selected = vid && this.selectedIds.has(vid) ? "selected" : "";
		const detail =
			selected && vid && vlabel
				? html`<div class="row-detail" ${tablePart(TABLE_ROLE.cell, { colspan: this.#props.length })} @click=${(e: Event) => e.stopPropagation()}>
						<shu-row-detail .record=${{ label: vlabel, id: vid }} .row=${v}></shu-row-detail>
					</div>`
				: nothing;
		// The virtualizer places one element for each row, so the element of a row that heads a group also holds the heading.
		return html`<div class="row-item">${heading}<div
				class=${[ROW_CLASS, selected, dim].filter(Boolean).join(" ")}
				${tablePart(TABLE_ROLE.row, { rowindex: rowIndex, selected: selected === "selected" })}
				data-individual-id=${vid}
				data-persisted-as=${vlabel || ""}
				data-row=${index}
				tabindex="-1"
				@click=${(e: Event) => this.#onRowClick(e, vid, vlabel)}
				@keydown=${(e: KeyboardEvent) => this.#onRowKey(e, vid, vlabel)}
			>
			${this.#props.map((p, j) => {
				const concern = j === 0 ? SHU_CONCERNS[index === 0 ? "query-row-first" : "query-row"] : nothing;
				const level = p === LinkRelations.ACCESS_LEVEL.rel ? recordAccessTpl(vlabel ?? this.persistedAs, v) : undefined;
				if (level !== undefined) return html`<span class="td" ${tablePart(TABLE_ROLE.cell)} data-concern=${concern}>${level}</span>`;
				const value = this.#cellValue(v[p], vlabel ?? this.persistedAs, p);
				const cellClass = this.#instantColumns.has(p) ? "td instant" : "td";
				return html`<span class=${cellClass} ${tablePart(TABLE_ROLE.cell)} title=${value.text} data-concern=${concern}>${value.content}${j === 0 ? this.#readStatesTpl(v) : nothing}</span>`;
			})}
			${detail}
		</div></div>`;
	};

	/** The field the rows are grouped by: the one the table groups by, else the type where the rows are of several types. */
	#groupField(): string | undefined {
		return this.state.groupBy ?? (this.#multiType ? "@type" : undefined);
	}

	/** The heading of the group the row at `index` starts, where it starts one: the first row, or a row whose group differs from the row's
	 *  before it. A row after a window the source hasn't read doesn't head one, and is headed once that window is read. */
	#groupHeadingTpl(index: number, row: VertexRow): TemplateResult | typeof nothing {
		const field = this.#groupField();
		if (field === undefined) return nothing;
		const heading = groupHeadingOf(row[field]);
		if (index > 0) {
			const prev = this.#source.rowAt(index - 1);
			if (prev === undefined || groupHeadingOf(prev[field]) === heading) return nothing;
		}
		return html`<div class="group-header" ${tablePart(TABLE_ROLE.row)} data-concern=${SHU_CONCERNS["query-group-heading"]} data-concern-key=${heading}
			><span ${tablePart(TABLE_ROLE.cell, { colspan: this.#props.length })}>${this.#groupLabelTpl(row[field])}</span></div
		>`;
	}

	/** A group's heading as every heading of it reads: the group mark, the group's heading and how many records the group holds, where the
	 *  read counted them. */
	#groupLabelTpl(value: unknown): TemplateResult {
		const count = this.state.groupCounts?.[groupCountKeyOf(value)];
		return html`<span class="group-mark">${GROUP_MARK}</span> ${groupHeadingOf(value)}${count === undefined ? nothing : html` <span class="group-count">${statedRecords({ total: count, saturated: false })}</span>`}`;
	}

	/** The first row the view shows, which the pinned heading names the group of. */
	#firstShown = 0;

	/** Follows the first row the view shows, as its rows scroll. */
	protected override onConnected(): void {
		this.autoListen(this, WINDOW_CHANGED, (e) => {
			const first = (e as CustomEvent<{ first: number }>).detail.first;
			if (first === this.#firstShown) return;
			this.#firstShown = first;
			this.requestUpdate();
		});
	}

	/** The heading of the group the first row in view is part of, held above the rows while that group's own heading is scrolled past, so
	 *  a reader always reads which group the rows in view are in. */
	#pinnedGroupTpl(): TemplateResult | typeof nothing {
		const field = this.#groupField();
		const first = this.#firstShown;
		const row = field === undefined ? undefined : this.#source.rowAt(first);
		if (field === undefined || row === undefined || first === 0) return nothing;
		const before = this.#source.rowAt(first - 1);
		if (before === undefined || groupHeadingOf(before[field]) !== groupHeadingOf(row[field])) return nothing;
		return html`<div class="group-header pinned" data-concern=${SHU_CONCERNS["query-group-pinned"]}>${this.#groupLabelTpl(row[field])}</div>`;
	}

	/** The badges of the row `row`'s record, in its first cell: its staleness and its held correction, each where the row's read states it. */
	#readStatesTpl(row: VertexRow): TemplateResult | typeof nothing {
		const id = idOf(row);
		const label = persistedTypeOf(row);
		if (label === undefined) return nothing;
		const record = { persistedAs: label, id };
		const stale = stalenessOfRow(row);
		const corrected = correctionOfRow(row);
		return html`${stale === undefined ? nothing : stalenessBadgeTpl(stale, record, pageConcern("record-staleness", id))}${corrected === undefined ? nothing : correctionBadgeTpl(corrected, record, pageConcern("record-correction", id))}`;
	}

	#cellValue(value: unknown, label: string, field: string): { text: string; content: TemplateResult | string } {
		if (Array.isArray(value)) {
			const items = value.map((item) => this.#cellValue(item, label, field));
			const content = join(
				items.map((item) => item.content),
				CELL_SEPARATOR,
			);
			return { text: items.map((item) => item.text).join(CELL_SEPARATOR), content: html`${content}` };
		}
		// A prerequisite the store doesn't hold as a record is stated as a reference.
		if (field === TASK_UNRESOLVED_FIELD && value !== undefined) {
			const cause = UnheldCauseSchema.parse(value);
			return { text: curieOf({ label: cause.ref.persistedAs, id: cause.ref.id }), content: referenceTpl(cause) };
		}
		const reference = referenceOf(value);
		if (reference) return { text: reference.text, content: recordRef({ persistedAs: reference.name.label, id: reference.name.id }) };
		// A literal object is data, shown as the structure it has, closed so the row stays one line; its text is the JSON a copy or a sort reads.
		if (value !== null && typeof value === "object") return { text: JSON.stringify(value), content: jsonTpl(value, "", false) };
		const text = String(value ?? "");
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
