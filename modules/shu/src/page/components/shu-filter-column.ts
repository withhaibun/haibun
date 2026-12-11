/**
 * <shu-filter-column>: Query results column. Uses lit-html for the stable
 * structure (spinner, error banner, result table) and reactive `state` for
 * loading/error transitions. The contained `<shu-result-table>` keeps its
 * identity across updates via the `data-key` attribute so its inner DOM
 * survives.
 */
import { SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { SHU_CONCERNS } from "../../domains/concern-targets.js";
import type { TPaneOpen } from "../derivations/pane-kinds.js";
import { defineElement } from "../controllers/element-controller.js";
import { html, css, nothing, type TemplateResult } from "lit";
import { ref, createRef } from "lit/directives/ref.js";
import { ShuElement, type TLinkedData, type TAnyShuElement } from "./shu-element.js";
import { shuBaseStyles } from "./styles.js";
import { openRef, paneHref } from "./ref-navigation.js";
import type { DesiredPane } from "../derivations/pane-kinds.js";
import { REF_DENOTES } from "@haibun/core/lib/domains/references.js";
import { FilterColumnSchema } from "../../domains/schemas.js";
import { aType, type TContextPattern } from "@haibun/core/lib/conversation/domains/context-patterns.js";
import { getIdField, getQueryableFields } from "../controllers/catalog-controller.js";
import { rowTypeOf } from "../derivations/record-fields.js";
import type { ShuResultTable } from "./shu-result-table.js";
import { readWindowedSource, unmarked, type WindowedSource } from "../derivations/windowed-source.js";
import { CountedSchema } from "@haibun/core/lib/domains/hypermedia.js";
import { PAGE_ROWS, pageBound } from "@haibun/core/lib/quad-types.js";
import { appAccessLevel } from "../controllers/view-query-controller.js";
import { queryGraph, queryRead, incomingEdges, incomingRead } from "../controllers/read-controller.js";
import { LoadController } from "../controllers/load-controller.js";
import type { TCallOutcome } from "../pipelines/call-step.js";
import type { TPageQuery } from "../pipelines/read-records.js";
import { hasValue, manchesterOf } from "@haibun/core/lib/records/domains/class-expression.js";
import { loadRenders } from "./load-renders.js";
import "./shu-spinner.js";
import "./shu-result-table.js";

/** A graph query a filter column reads: its window is stated, so each later window reads from it. */
type TFilterQuery = TPageQuery & { offset: number };

type VertexData = Record<string, unknown>;

export class ShuFilterColumn extends ShuElement<typeof FilterColumnSchema> {
	/** The query results, summarized by the embedded result table. */
	summarizeForContext(): TLinkedData | null {
		return this.tableRef.value?.summarizeForContext() ?? null;
	}

	static styles = [
		shuBaseStyles,
		css`
			:host { display: flex; flex-direction: column; height: 100%; overflow: hidden; }
		`,
	];

	/** The read the column opened at: its rows, as a windowed source that reads each later window. */
	#readPage: () => Promise<TCallOutcome<WindowedSource<VertexData>>> = () => Promise.resolve({ ok: false, refusal: { error: "the column isn't opened at a filter" } });
	readonly #page = new LoadController<WindowedSource<VertexData>>(this, () => this.#readPage());
	/** The table and the source the column last gave it: the table draws again at each read, so a new table takes the source too. */
	#installed: { table: ShuResultTable; source: WindowedSource<VertexData> } | undefined = undefined;

	private tableRef = createRef<ShuResultTable>();

	constructor() {
		super(FilterColumnSchema, {});
	}

	async openFiltered(property: string, value: string, label: string): Promise<void> {
		// A read refuses a filter on the id field, which isn't in the type's filter surface. A filter on the id names one
		// record, so the column opens that record in the entity column and doesn't run a graph query.
		if (property === getIdField(label)) {
			openRef(this, { kind: REF_DENOTES.individual, target: { persistedAs: label, id: value } });
			return;
		}
		this.setState({ property, value, persistedAs: label, incoming: undefined });
		await this.fetchResults({ label, expression: hasValue(property, value), sortOrder: "desc", bound: pageBound(PAGE_ROWS), offset: 0, accessLevel: appAccessLevel() });
	}

	async openProperty(property: string, label: string): Promise<void> {
		this.setState({ property, value: undefined, persistedAs: label, incoming: undefined });
		// Sort by the clicked property only when the topology declares it sortable; otherwise (the idField, or any field
		// not in sortColumns, e.g. a SeqPath's id) fall back to the default sort so browsing all of this type still works
		// instead of the store rejecting an undeclared sortBy.
		const sorted = getQueryableFields(label).includes(property) ? { sortBy: property } : {};
		await this.fetchResults({ label, ...sorted, sortOrder: "asc", bound: pageBound(PAGE_ROWS), offset: 0, accessLevel: appAccessLevel() });
	}

	async openIncoming(targetId: string, targetLabel: string): Promise<void> {
		this.setState({ persistedAs: targetLabel, property: undefined, value: undefined, incoming: targetId });
		await this.fetchIncoming(targetLabel, targetId, 50, 0);
	}

	/** Reads the records whose edges reach `id`, a window of `limit` from `offset`, and each later window as the table reaches it. */
	private async fetchIncoming(label: string, id: string, limit: number, offset: number): Promise<void> {
		this.#readPage = async () => {
			const read = await incomingRead(label, id, { bound: pageBound(limit), offset });
			if (!read.ok) return read;
			const targets = read.value.edges.map((e) => e.target as VertexData);
			const source = readWindowedSource<VertexData>({
				size: limit,
				read: async (start, end) => {
					const page = await incomingEdges(label, id, { bound: pageBound(end - start), offset: start });
					return { vertices: page.edges.map((e) => e.target), total: page.total, saturated: page.saturated };
				},
				held: { vertices: targets, ...CountedSchema.parse(read.value) },
				from: offset,
				markers: unmarked,
			});
			return { ok: true, value: source };
		};
		await this.#page.run();
	}

	/** Reads the rows `query` names, and each later window as the table reaches it. */
	private async fetchResults(query: TFilterQuery): Promise<void> {
		this.#readPage = async () => {
			const read = await queryRead(query);
			if (!read.ok) return read;
			const source = readWindowedSource<VertexData>({
				size: query.bound.limit,
				read: (start, end) => queryGraph({ ...query, bound: pageBound(end - start), offset: start }),
				held: { vertices: read.value.vertices, ...CountedSchema.parse(read.value) },
				from: query.offset,
				markers: unmarked,
			});
			return { ok: true, value: source };
		};
		await this.#page.run();
	}

	/** Opens the graph on the records this column's field value selects: its type's sample narrows to them. */
	private drawAsGraph = (): void => {
		const { persistedAs, property, value } = this.state;
		if (persistedAs === undefined || property === undefined || value === undefined) throw new Error("the column isn't opened at a field's value, which the graph is drawn of");
		const pane: TPaneOpen["pane"] = {
			paneType: "component",
			tag: SHU_TAG.POLYMORPHIC_GRAPH_VIEW,
			label: "graph",
			data: { queries: { [persistedAs]: manchesterOf(hasValue(property, value)) } },
		};
		this.dispatchEvent(new CustomEvent(SHU_EVENT.PANE_OPEN, { detail: { pane, addToSelection: false } satisfies TPaneOpen, bubbles: true, composed: true }));
	};

	private onRowClick = (e: Event): void => {
		const { individualId: vid, label: rowLabel, ctrlKey } = (e as CustomEvent<{ individualId: string | null; label?: string; ctrlKey?: boolean }>).detail;
		if (vid) openRef(e, { kind: REF_DENOTES.individual, target: { persistedAs: rowTypeOf(vid, rowLabel, this.state.persistedAs), id: vid } }, ctrlKey === true);
	};

	private onSortChange = (e: Event): void => {
		const { field, order } = (e as CustomEvent).detail;
		this.tableRef.value?.updateState({ sortBy: field, sortOrder: order });
	};

	protected updated(): void {
		const table = this.tableRef.value;
		const source = this.#page.page;
		if (!table || source === undefined) return;
		table.updateState({ displayMode: "full", fixedProperty: this.state.property });
		if (this.state.persistedAs) table.persistedAs = this.state.persistedAs;
		table.collection = paneHref(this.#listing());
		if (this.#installed?.table !== table || this.#installed.source !== source) {
			table.setSource(source);
			this.#installed = { table, source };
		}
	}

	/** The pane the column's listing is: the records whose edges reach a record, or whose property holds a value or is stated. */
	#listing(): DesiredPane {
		const { persistedAs, property, value, incoming } = this.state;
		if (persistedAs === undefined) throw new Error("<shu-filter-column> lists records before it is opened at a type");
		if (incoming !== undefined) return { paneType: "filter-incoming", persistedAs, subject: incoming };
		if (property === undefined) throw new Error(`<shu-filter-column> lists ${persistedAs} without a property or a record its edges reach`);
		return value === undefined ? { paneType: "filter-prop", persistedAs, predicate: property } : { paneType: "filter-eq", persistedAs, predicate: property, value };
	}

	/** A filtered list shows records of one type, so an ask or a graph from here is about that type. */
	override paneSubject(): TContextPattern[] | null {
		return this.state.persistedAs ? [aType(this.state.persistedAs)] : null;
	}

	protected override itemsView(): TAnyShuElement | undefined {
		return this.tableRef.value;
	}

	render(): TemplateResult {
		const shown = this.#page.completed;
		return html`
			${this.#page.render<TemplateResult | typeof nothing>({ ...loadRenders(html`Reading the records`, this.#page), completed: () => nothing })}
			${this.state.value === undefined ? nothing : html`<button type="button" data-concern=${SHU_CONCERNS["filter-draw-graph"]} @click=${this.drawAsGraph}>draw as graph</button>`}
			${shown ? html`<shu-result-table ${ref(this.tableRef)} style="flex:1" @row-click=${this.onRowClick} @sort-change=${this.onSortChange}></shu-result-table>` : nothing}
		`;
	}
}

defineElement(SHU_TAG.FILTER_COLUMN, ShuFilterColumn);
