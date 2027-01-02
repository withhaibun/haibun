/**
 * <shu-type-column>: the column a `#Type` reference opens. Shows the type's description, its schema, and its individuals
 * in the shared result table, so a type's records read with their own fields and sort by the same columns the query and
 * filter views offer. When the site declares a schema presenter (ui.presents === "schema", falling back to its general
 * "graph" presenter), that presenter IS the schema view, embedded through shu-product-view and scoped by focusType. A page
 * without the presenter shows the type's description, its joins and its individuals, without a schema graph (CA3D8).
 * Read-only: the schema comes from the catalog, the individuals from the graph query a page at a time.
 */
import { ShownNameSchema } from "../../domains/schemas.js";
import { pageConcern, SHU_CONCERNS, type TPageConcern } from "../../domains/concern-targets.js";
import { html, css, unsafeCSS, nothing, type TemplateResult } from "lit";
import { createRef, ref } from "lit/directives/ref.js";
import * as z from "zod";
import { SHOW_CONTROLS_FIELD, ShuElement, type TLinkedData } from "./shu-element.js";
import { shuBaseStyles, SHU_METADATA_CSS, SHU_PANE_HEIGHT_CSS } from "./styles.js";
import { recordsOfRows } from "../controllers/record-controller.js";
import { MAX_PAGE_ROWS } from "@haibun/core/lib/domains/hypermedia.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { queryWindowRead } from "../controllers/read-controller.js";
import type { TWindowQuery } from "../pipelines/read-records.js";
import { LEVEL_AND_WINDOW } from "../controllers/selection-controller.js";
import { LoadController } from "../controllers/load-controller.js";
import type { TCallOutcome } from "../pipelines/call-step.js";
import { loadTpl } from "./load-renders.js";
import type { TGraphShown } from "../derivations/graph-shown.js";
import { catalog, graphOfTypes } from "../controllers/catalog-controller.js";
import { arrayWindowedSource, type WindowedSource } from "../derivations/windowed-source.js";

/** How many of a type's individuals one read returns. The column lists every individual the type has, a page at a time
 *  as a reader reaches it, rather than the first page without a statement that the rest are there. */
const INSTANCES_PAGE = 100;

/** A `#Type` link resolves against the site's own declared types: the same test every ref surface uses. */
import type { ShuResultTable } from "./shu-result-table.js";
import { SHU_ATTR, SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { findDomain, stepsJoining } from "../controllers/registry-controller.js";
import { describedTpl, stepRef } from "./shu-ref.js";
import type { TStepDefinition } from "@haibun/core/lib/step-discovery.js";

import { openRef } from "./ref-navigation.js";
import { paneHref } from "../derivations/pane-kinds.js";
import type { PageCatalog } from "../derivations/catalog.js";
import { REF_DENOTES } from "@haibun/core/lib/domains/references.js";
import { aType, type TContextPattern } from "@haibun/core/lib/conversation/domains/context-patterns.js";
import { ShuProductView } from "./shu-product-view.js";
import { appAccessLevel } from "../controllers/view-query-controller.js";
import "./shu-result-table.js";
import { RDFS_CLASS } from "@haibun/core/lib/domains/vocabularies.js";
import { pageBound } from "@haibun/core/lib/quad-types.js";

const TypeColumnSchema = z.object({ persistedAs: ShownNameSchema, showControls: z.boolean() });

type VertexData = Record<string, unknown>;

export class ShuTypeColumn extends ShuElement<typeof TypeColumnSchema> {
	static attributeFields = SHOW_CONTROLS_FIELD;
	/** Whether the settings are open is stored, so they stay open until a person closes them. */
	static persistFields = ["showControls"] as const;

	protected override get persistKey(): string | null {
		return this.state.persistedAs ?? null;
	}
	/** The type and its individuals: an rdfs:Class with its description and the instances currently listed. */
	summarizeForContext(): TLinkedData | null {
		const type = this.state.persistedAs;
		if (type === undefined) return null;
		const description = catalog().type(type)?.declared.description;
		return { "@id": type, "@type": RDFS_CLASS, name: type, ...(description ? { description } : {}), instanceCount: this.#instances.count(), instances: this.#read() };
	}

	/** The records of the type the column has read, so far as a page of them. */
	override presents(): readonly TRecordName[] {
		return recordsOfRows(this.#read().slice(0, MAX_PAGE_ROWS), this.state.persistedAs);
	}

	/** The graph on the column's type, however many of its records the column has read. */
	override graphShown(): TGraphShown | undefined {
		const type = this.state.persistedAs;
		return type === undefined ? undefined : graphOfTypes([type]);
	}

	static styles = [
		shuBaseStyles,
		// The presenter fills all column height left by the header and description, scrolling any excess within its own box.
		css`
			:host { ${unsafeCSS(SHU_PANE_HEIGHT_CSS)} }
			.type-desc { padding: var(--shu-space-3) var(--shu-space-4); margin: 0; color: var(--shu-fg-muted); --shu-ref-font: var(--shu-font-reading); --shu-ref-font-size: 1em; }
			.system-schema-note { padding: 0 var(--shu-space-4) var(--shu-space-2); margin: 0; color: var(--shu-fg-faded); font-size: 0.85em; font-style: italic; }
			::slotted(shu-product-view) { display: block; flex: 1 1 auto; min-height: 160px; overflow: auto; border-bottom: var(--shu-border-w) solid var(--shu-border); }
			.instances { flex: 0 0 auto; padding: var(--shu-space-3) var(--shu-space-4); }
			.joins { padding: 0 var(--shu-space-4); margin: var(--shu-space-2) 0; }
			.joins .section-label { display: inline; margin-right: var(--shu-space-2); }
			.section-label { display: block; ${unsafeCSS(SHU_METADATA_CSS)} margin-bottom: var(--shu-space-2); }
			.instances ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--shu-space-1); }
		`,
	];

	/** What the column reads of the type's individuals: each page the reader reaches, read as the table reaches it. */
	#readInstances: (signal: AbortSignal) => Promise<TCallOutcome<WindowedSource<VertexData>>> = () => Promise.resolve({ ok: true, value: arrayWindowedSource<VertexData>([], []) });
	readonly #instancesRead = new LoadController<WindowedSource<VertexData>>(this, (signal) => this.#readInstances(signal), undefined, LEVEL_AND_WINDOW);

	/** The type's individuals the column holds, or an empty source before its read completes. */
	get #instances(): WindowedSource<VertexData> {
		const page = this.#instancesRead.page;
		return page === undefined ? arrayWindowedSource<VertexData>([], []) : page;
	}

	/** The individuals read so far: the page the column read, and whatever a reader has scrolled to since. */
	#read(): VertexData[] {
		const rows: VertexData[] = [];
		for (let i = 0; i < this.#instances.count(); i++) {
			const row = this.#instances.rowAt(i);
			if (row !== undefined) rows.push(row);
		}
		return rows;
	}

	constructor() {
		super(TypeColumnSchema, { showControls: false });
	}

	/** Called by the pane afterAttach hook with the referenced type. */
	async open(persistedAs: string): Promise<void> {
		// Surface the subject: in the ontology projection a Class node's id IS the persistedAs, so a graph view drawing
		// the schema can find this type by it. It is not published on the selection axis, which names a record the store
		// holds: a Class is a projection of the registry and isn't a record, and naming one there sends every reader of that
		// axis a request for a record of a type that does not exist.
		this.setState({ persistedAs });
		// An ask from here is about the type: its members. This column holds a type without an id, so `aType` is the
		// only thing it can show, and it doesn't offer a query-surface label, since a schema view doesn't have one to give.
		this.dispatchEvent(new CustomEvent(SHU_EVENT.CONTEXT_CHANGE, { detail: { patterns: [aType(persistedAs)], readLevel: appAccessLevel() }, bubbles: true, composed: true }));
		// The column doesn't list individuals: a referenced-but-undefined class (e.g. prov:Agent, reachable via subClassOf but without a
		// registered topology) doesn't have any and would fail a graphQuery with "Unknown label"; and a registered schema presenter
		// lists individuals in its own tab, so the column shows only the schema position (description + scoped schema graph).
		if (!catalog().labels.includes(persistedAs) || ShuTypeColumn.schemaPresenter() !== undefined) {
			this.#query = undefined;
			this.#instancesRead.hold(arrayWindowedSource<VertexData>([], []));
			return;
		}
		await this.#readQuery({ label: persistedAs, bound: pageBound(INSTANCES_PAGE), offset: 0 });
	}

	/** The query the column read the type's individuals through, which a sort header reads again. */
	#query: TWindowQuery | undefined = undefined;

	async #readQuery(query: TWindowQuery): Promise<void> {
		this.#query = query;
		this.#readInstances = (signal) => queryWindowRead(query, signal);
		await this.#instancesRead.run();
	}

	/** A sort header reads the individuals again from the first row, in the order the header states. */
	private onSortChange = (e: Event): void => {
		const { field, order } = (e as CustomEvent<{ field: string; order: TWindowQuery["sortOrder"] }>).detail;
		if (this.#query === undefined) throw new Error("<shu-type-column> can't sort its records: it hasn't read them yet");
		void this.#readQuery({ ...this.#query, sortBy: field, sortOrder: order, offset: 0 });
	};

	private tableRef = createRef<ShuResultTable>();

	/** A row opens the individual it is, exactly as a row in the query or filter view does. */
	private onRowClick = (e: Event): void => {
		const { individualId, label, ctrlKey } = (e as CustomEvent).detail;
		if (individualId) openRef(e, { kind: REF_DENOTES.individual, target: { persistedAs: label ?? this.state.persistedAs, id: individualId } }, ctrlKey);
	};

	/** The site's schema presenter (the class browser) if declared, else its general graph presenter. */
	private static schemaPresenter(): ReturnType<PageCatalog["uiPresenting"]> {
		return catalog().uiPresenting("schema") ?? catalog().uiPresenting("graph");
	}

	/** Mount the embedded schema presenter once per type, as a LIGHT-DOM child projected through the shadow slot: the
	 *  presenter (an A-Frame scene) resolves its camera via document.querySelector, which a shadow root would hide:
	 *  mounted in shadow its scene boots but its graph never attaches. updated(): the slot exists only after render.
	 *  The column's `showControls` reaches the presenter through the product view, so the settings action shows the
	 *  presenter's own view settings as it shows every view's. */
	private embeddedGraphFor: string | undefined;
	protected updated(): void {
		const table = this.tableRef.value;
		const type = this.state.persistedAs;
		if (table && type !== undefined && this.#instancesRead.completed) {
			table.persistedAs = type;
			table.collection = paneHref({ paneType: "type", persistedAs: type });
			const query = this.#query;
			table.updateState({ sortBy: query?.sortBy, ...(query?.sortOrder === undefined ? {} : { sortOrder: query.sortOrder }) });
			table.setSortableFields(catalog().type(type)?.queryable ?? []);
			table.setSource(this.#instances as WindowedSource<Record<string, unknown>>);
		}
		const view = this.querySelector(":scope > shu-product-view") as ShuProductView | null;
		if (view) {
			view.toggleAttribute(SHU_ATTR.SHOW_CONTROLS, this.showControls);
			view.refresh();
		}
		const presenter = ShuTypeColumn.schemaPresenter();
		if (!presenter || type === undefined || this.embeddedGraphFor === type) return;
		this.embeddedGraphFor = type;
		let mounted = view;
		if (!mounted) {
			mounted = new ShuProductView();
			mounted.dataset.concern = SHU_CONCERNS["type-schema-graph"];
			mounted.toggleAttribute(SHU_ATTR.SHOW_CONTROLS, this.showControls);
			this.appendChild(mounted);
		}
		mounted.openProducts({ _type: presenter.type, focusType: type });
	}

	override paneSubject(): TContextPattern[] | null {
		return this.state.persistedAs === undefined ? null : [aType(this.state.persistedAs)];
	}

	protected override itemsView(): Element | undefined {
		return this.tableRef.value;
	}

	render(): TemplateResult {
		const type = this.state.persistedAs;
		if (type === undefined) return html``;
		const domain = findDomain(type);
		const desc = catalog().type(type)?.declared.description ?? domain?.description;
		// The site's declared schema presenter (scoped by focusType), projected from light DOM through the slot.
		const hasPresenter = ShuTypeColumn.schemaPresenter() !== undefined;
		const persisted = catalog().labels.includes(type);
		const graphView = hasPresenter ? html`<slot></slot>` : nothing;
		return html`
			${desc ? html`<p class="type-desc" data-concern=${SHU_CONCERNS["type-description"]}>${describedTpl({ description: desc, descriptionMedia: domain?.descriptionMedia }, type)}</p>` : ""}
			${catalog().isSystemType(type) ? html`<p class="system-schema-note" data-concern=${SHU_CONCERNS["type-system-schema"]}>A system schema, defined in haibun's own vocabulary.</p>` : ""}
			${domain?.values?.length ? html`<p class="joins" data-concern=${SHU_CONCERNS["type-values"]}><span class="section-label">Values</span> ${domain.values.map((value, i) => html`${i ? ", " : ""}<code>${value}</code>`)}</p>` : ""}
			${this.renderJoins(type)}
			${graphView}
			${
				hasPresenter || !persisted
					? ""
					: html`<div class="instances">
				<span class="section-label">Individuals${this.#instances.count() ? ` (${this.#instances.count()})` : ""}</span>
				${loadTpl(
					this.#instancesRead,
					html`Reading the records of ${type}`,
					() =>
						html`<shu-result-table ${ref(this.tableRef)} data-concern=${SHU_CONCERNS["type-instances"]} @row-click=${this.onRowClick} @sort-change=${this.onSortChange}></shu-result-table>`,
				)}
			</div>`
			}`;
	}

	/** Renders interactive links for steps returning or consuming this domain type. */
	private renderJoins(type: string): TemplateResult {
		const { returning, taking } = stepsJoining(type);
		const steps = (label: string, joined: TStepDefinition[], concern: TPageConcern) =>
			joined.length
				? html`<p class="joins" data-concern=${concern.concern}><span class="section-label">${label}</span> ${joined.map((step, i) => html`${i ? ", " : ""}${stepRef(step.method)}`)}</p>`
				: "";
		return html`${steps("Returned by", returning, pageConcern("type-returned-by"))}${steps("Taken by", taking, pageConcern("type-taken-by"))}`;
	}
}

defineElement(SHU_TAG.TYPE_COLUMN, ShuTypeColumn);
