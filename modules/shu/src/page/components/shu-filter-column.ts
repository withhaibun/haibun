/**
 * <shu-filter-column>: Query results column: the records a query selects, with the query, which a reader changes. Uses lit-html for the stable
 * structure (its wait, error banner, result table) and reactive `state` for
 * loading/error transitions. The contained `<shu-result-table>` keeps its
 * identity across updates via the `data-key` attribute so its inner DOM
 * survives.
 */
import { instructed } from "@haibun/core/lib/domains/refusal-terms.js";
import { SHU_TAG } from "../../domains/elements.js";
import { pageConcern, SHU_CONCERNS } from "../../domains/concern-targets.js";
import { graphShownTpl, type TGraphShown } from "./graph-shown.js";
import { defineElement } from "../controllers/element-controller.js";
import { html, css, nothing, type TemplateResult, unsafeCSS } from "lit";
import { ref, createRef } from "lit/directives/ref.js";
import { ShuElement, type TLinkedData } from "./shu-element.js";
import { SHU_VIEWPORT_CSS, shuBaseStyles } from "./styles.js";
import { openRef } from "./ref-navigation.js";
import { paneHref, type DesiredPane } from "../derivations/pane-kinds.js";
import { REF_DENOTES } from "@haibun/core/lib/domains/references.js";
import { FilterColumnSchema } from "../../domains/schemas.js";
import { aType, type TContextPattern } from "@haibun/core/lib/conversation/domains/context-patterns.js";
import { catalog, graphOfTypes } from "../controllers/catalog-controller.js";
import { rowTypeOf } from "../derivations/record-fields.js";
import type { ShuResultTable } from "./shu-result-table.js";
import { readWindowedSource, unmarked, type WindowedSource } from "../derivations/windowed-source.js";
import { CountedSchema } from "@haibun/core/lib/domains/hypermedia.js";
import { PAGE_ROWS, pageBound } from "@haibun/core/lib/quad-types.js";
import { incomingEdges, incomingRead, queryWindowRead } from "../controllers/read-controller.js";
import type { TWindowQuery } from "../pipelines/read-records.js";
import { LoadController } from "../controllers/load-controller.js";
import type { TCallOutcome } from "../pipelines/call-step.js";
import { hasValue, manchesterOf } from "@haibun/core/lib/records/domains/class-expression.js";
import { loadTpl } from "./load-renders.js";
import { writtenExpressionField } from "./sub-search-selects.js";
import { requestPaneFrom } from "../controllers/pane-controller.js";
import "./shu-result-table.js";

/** What the filter column's graph control shows: the records its query selects. */
export const SELECTED_RECORDS_SAID = "the selected records";

type VertexData = Record<string, unknown>;

export class ShuFilterColumn extends ShuElement<typeof FilterColumnSchema> {
	/** The query results, summarized by the embedded result table. */
	summarizeForContext(): TLinkedData | null {
		return this.tableRef.value?.summarizeForContext() ?? null;
	}

	static styles = [
		shuBaseStyles,
		css`
			:host { ${unsafeCSS(SHU_VIEWPORT_CSS)} }
		`,
	];

	/** The read the column opened at: its rows, as a windowed source that reads each later window. */
	#readPage: (signal: AbortSignal) => Promise<TCallOutcome<WindowedSource<VertexData>>> = () =>
		Promise.resolve({
			ok: false,
			refusal: { error: "This column was opened without a filter, so it has no records to list.", remedy: instructed("open the column from the filter whose records it lists") },
		});
	readonly #page = new LoadController<WindowedSource<VertexData>>(
		this,
		(signal) => this.#readPage(signal),
		undefined,
		() => this.#query !== undefined,
	);
	/** The query the column read its rows through, which a sort header reads again; undefined where it lists the records whose edges reach one. */
	#query: TWindowQuery | undefined = undefined;
	/** The table and the source the column last gave it: the table draws again at each read, so a new table takes the source too. */
	#installed: { table: ShuResultTable; source: WindowedSource<VertexData> } | undefined = undefined;

	private tableRef = createRef<ShuResultTable>();

	constructor() {
		super(FilterColumnSchema, {});
	}

	async openFiltered(property: string, value: string, label: string): Promise<void> {
		// A read refuses a filter on the id field, which isn't in the type's filter surface. A filter on the id names one
		// record, so the column opens that record in the entity column and doesn't run a graph query.
		if (property === catalog().type(label)?.idField) {
			openRef(this, { kind: REF_DENOTES.individual, target: { persistedAs: label, id: value } });
			return;
		}
		const expression = manchesterOf(hasValue(property, value));
		this.setState({ property, value, expression, persistedAs: label, incoming: undefined });
		await this.#readSelected(label, expression);
	}

	/** Opens the column at the records of `label` the class expression selects. */
	async openQuery(label: string, expression: string): Promise<void> {
		this.setState({ property: undefined, value: undefined, expression, persistedAs: label, incoming: undefined });
		await this.#readSelected(label, expression);
	}

	#readSelected(label: string, expression: string): Promise<void> {
		return this.fetchResults({ label, expression, sortOrder: "desc", bound: pageBound(PAGE_ROWS), offset: 0 });
	}

	async openProperty(property: string, label: string): Promise<void> {
		this.setState({ property, value: undefined, expression: undefined, persistedAs: label, incoming: undefined });
		// Sort by the clicked property only when the topology declares it sortable; otherwise (the idField, or any field
		// not in sortColumns, e.g. a SeqPath's id) fall back to the default sort so browsing all of this type still works
		// instead of the store rejecting an undeclared sortBy.
		const sorted = (catalog().type(label)?.queryable ?? []).includes(property) ? { sortBy: property } : {};
		await this.fetchResults({ label, ...sorted, sortOrder: "asc", bound: pageBound(PAGE_ROWS), offset: 0 });
	}

	async openIncoming(targetId: string, targetLabel: string): Promise<void> {
		this.setState({ persistedAs: targetLabel, property: undefined, value: undefined, expression: undefined, incoming: targetId });
		await this.fetchIncoming(targetLabel, targetId, 50, 0);
	}

	/** Reads the records whose edges reach `id`, a window of `limit` from `offset`, and each later window as the table reaches it. */
	private async fetchIncoming(label: string, id: string, limit: number, offset: number): Promise<void> {
		this.#query = undefined;
		this.#readPage = async (signal) => {
			const read = await incomingRead(label, id, { bound: pageBound(limit), offset }, signal);
			if (!read.ok) return read;
			const targets = read.value.edges.map((e) => e.target as VertexData);
			const source = readWindowedSource<VertexData>({
				size: limit,
				read: async (start, end) => {
					const page = await incomingEdges(label, id, { bound: pageBound(end - start), offset: start });
					return { vertices: page.edges.map((e) => e.target), total: page.total, saturated: page.saturated };
				},
				indexOf: undefined,
				held: { vertices: targets, ...CountedSchema.parse(read.value) },
				from: offset,
				markers: unmarked,
			});
			return { ok: true, value: source };
		};
		await this.#page.run();
	}

	/** Reads the rows `query` names, and each later window as the table reaches it. */
	private async fetchResults(query: TWindowQuery): Promise<void> {
		this.#query = query;
		this.#readPage = (signal) => queryWindowRead(query, signal);
		await this.#page.run();
	}

	/** Opens the records the query a reader wrote selects, or every record of the type where the reader empties it. */
	#changeQuery = (written: string): void => {
		const { persistedAs } = this.state;
		if (persistedAs === undefined) throw new Error("this column has no type, so a query has no records to select from");
		const expression = written.trim();
		requestPaneFrom(this, expression === "" ? { paneType: "type", persistedAs } : { paneType: "filter-query", persistedAs, expression }, false);
	};

	/** The graph on the column's type, narrowed to the records its query selects, where it holds a query. */
	override graphShown(): TGraphShown | undefined {
		const { persistedAs, expression } = this.state;
		return persistedAs === undefined ? undefined : graphOfTypes([persistedAs], expression === undefined ? undefined : { [persistedAs]: expression });
	}

	private onRowClick = (e: Event): void => {
		const { individualId: vid, label: rowLabel, ctrlKey } = (e as CustomEvent<{ individualId: string | null; label?: string; ctrlKey?: boolean }>).detail;
		if (vid) openRef(e, { kind: REF_DENOTES.individual, target: { persistedAs: rowTypeOf(vid, rowLabel, this.state.persistedAs), id: vid } }, ctrlKey === true);
	};

	/** A sort header reads the column's query again from its first row, in the order the header states. */
	private onSortChange = (e: Event): void => {
		const { field, order } = (e as CustomEvent<{ field: string; order: TWindowQuery["sortOrder"] }>).detail;
		if (this.#query === undefined) throw new Error("<shu-filter-column> can't sort its rows: they weren't read through a query");
		void this.fetchResults({ ...this.#query, sortBy: field, sortOrder: order, offset: 0 });
	};

	protected updated(): void {
		const table = this.tableRef.value;
		const source = this.#page.page;
		if (!table || source === undefined) return;
		const query = this.#query;
		table.updateState({
			displayMode: "full",
			fixedProperty: this.state.property,
			sortBy: query?.sortBy,
			...(query?.sortOrder === undefined ? {} : { sortOrder: query.sortOrder }),
		});
		table.setSortableFields(query === undefined || this.state.persistedAs === undefined ? [] : (catalog().type(this.state.persistedAs)?.queryable ?? []));
		if (this.state.persistedAs) table.persistedAs = this.state.persistedAs;
		table.collection = paneHref(this.#listing());
		if (this.#installed?.table !== table || this.#installed.source !== source) {
			table.setSource(source);
			this.#installed = { table, source };
		}
	}

	/** The pane the column's listing is: the records whose edges reach a record, whose property holds a value or is stated, or that a query selects. */
	#listing(): DesiredPane {
		const { persistedAs, property, value, incoming, expression } = this.state;
		if (persistedAs === undefined) throw new Error("<shu-filter-column> has no type, so it can't list records");
		if (incoming !== undefined) return { paneType: "filter-incoming", persistedAs, subject: incoming };
		if (property === undefined && expression !== undefined) return { paneType: "filter-query", persistedAs, expression };
		if (property === undefined) throw new Error(`<shu-filter-column> can't list ${persistedAs} records: it has no property, no query and no record that they link to`);
		return value === undefined ? { paneType: "filter-prop", persistedAs, predicate: property } : { paneType: "filter-eq", persistedAs, predicate: property, value };
	}

	/** A filtered list shows records of one type, so an ask or a graph from here is about that type, narrowed by the column's query. */
	override paneSubject(): TContextPattern[] | null {
		return this.state.persistedAs ? [aType(this.state.persistedAs, this.state.expression)] : null;
	}

	protected override itemsView(): Element | undefined {
		return this.tableRef.value;
	}

	/** The control that shows the records the column's query selects in the graph. */
	private selectedGraphTpl(): TemplateResult | typeof nothing {
		const graph = this.graphShown();
		return graph === undefined ? nothing : graphShownTpl(graph, SELECTED_RECORDS_SAID, pageConcern("filter-draw-graph"));
	}

	render(): TemplateResult {
		const shown = this.#page.completed;
		return html`
			${loadTpl(this.#page, html`Reading the records`, () => nothing)}
			${
				this.state.expression === undefined
					? nothing
					: html`${writtenExpressionField(undefined, this.state.expression, SHU_CONCERNS["filter-query"], undefined, this.#changeQuery)}
						${this.selectedGraphTpl()}`
			}
			${shown ? html`<shu-result-table ${ref(this.tableRef)} style="flex:1" @row-click=${this.onRowClick} @sort-change=${this.onSortChange}></shu-result-table>` : nothing}
		`;
	}
}

defineElement(SHU_TAG.FILTER_COLUMN, ShuFilterColumn);
