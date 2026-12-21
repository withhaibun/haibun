/**
 * <shu-thread-column>: Displays a conversation thread for any individual type with inReplyTo edges.
 * Fetches thread via getRelated RPC, renders flat (chronological) or tree (indented reply structure).
 */
import { pageConcern, SHU_CONCERNS } from "../../domains/concern-targets.js";
import { RecordsSchema } from "@haibun/core/lib/domains/json-text.js";
import { html, css, nothing, unsafeCSS, type PropertyValues, type TemplateResult } from "lit";
import * as z from "zod";
import { HYPERMEDIA } from "@haibun/core/lib/domains/protocol.js";
import { SHU_SOFT_SELECTION_CSS, SHU_SLOTTED_VIEW_CSS, SHU_VIEWPORT_CSS, shuBaseStyles } from "./styles.js";
import { threadStyles } from "./thread-styles.js";
import { SHOW_CONTROLS_FIELD, ShuElement, type TLinkedData } from "./shu-element.js";
import { PRODUCTS_LABEL, SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { openRef } from "./ref-navigation.js";
import { REF_DENOTES } from "@haibun/core/lib/domains/references.js";
import { anIndividual, type TContextPattern } from "@haibun/core/lib/conversation/domains/context-patterns.js";
import { ellipsize } from "@haibun/core/lib/domains/util.js";
import { edgeRecordType, getFieldRel, getValidTimeField, nameMediaOf, relationOfPredicate, threadEdgesOfType } from "../controllers/catalog-controller.js";
import { stalenessOfRow } from "../derivations/state-badge.js";
import { staleCellTpl } from "./shu-cell-again.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { fieldRef, nameTpl, recordRef, typeRef } from "./shu-ref.js";
import { graphPresenterTag, mountGraphPresenter, presenterIn } from "../controllers/presenter-controller.js";
import { persistingUnder, provideGraphScope } from "../graph/controllers/graph-scope.js";
import type { TGraphPresenter, TPresenterNodeClick } from "../ports.js";
import type { TQuad } from "@haibun/core/lib/quad-types.js";
import { isSubPropertyOf, LinkRelations, isNoteType } from "@haibun/core/lib/domains/resources.js";
import { appAccessLevel } from "../controllers/view-query-controller.js";
import { extractBodyLiterals, idOf, instanceLabel, instanceName, recordsOfRows, titleFields } from "../controllers/record-controller.js";
import { MAX_PAGE_ROWS, RECORD_REL, validTimeOf } from "@haibun/core/lib/domains/hypermedia.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { isProjectionKey, leveledQuad, recordLevel } from "@haibun/core/lib/quad-types.js";
import { persistedTypeOf } from "../derivations/record-fields.js";
import { MAX_INDENT_DEPTH, spanningForest, threadRows, type TThreadRow } from "../derivations/spanning-forest.js";
import { arrayWindowedSource } from "../derivations/windowed-source.js";
import { virtualColumnCss } from "./shu-virtual-column.js";
import { decorative } from "./accessible-attributes.js";
import { addsToSelection } from "../derivations/pane-kinds.js";
import type { TThreadEdge, TThreadVertex } from "../domains/related-records.js";
import { relatedRecords } from "../controllers/read-controller.js";
import { LoadController } from "../controllers/load-controller.js";
import { loadRenders } from "./load-renders.js";
import { emptyState } from "./empty-state.js";
import { AS_ORDERED_COLLECTION } from "@haibun/core/lib/domains/vocabularies.js";

/** A collection product: its records, where it holds them, and the type it names. */
const CollectionProductsSchema = z.looseObject({ items: RecordsSchema.optional(), [HYPERMEDIA.TYPE]: z.string().optional() });

/** Where the thread's graph is placed in the column, and the scope it keeps its settings under, apart from the main graph's. */
const THREAD_GRAPH = { slot: "thread-graph", scope: "thread" } as const;

const ThreadColumnSchema = z.object({ label: z.string(), individualId: z.string(), mode: z.enum(["tree", "graph"]), depth: z.number(), showControls: z.boolean() });

/** A related record carries its linked text in this key. The card renders that text as its preview. */
const CARRIED_TEXT = "body";

/** The rels of the calls a record offers on itself, which aren't edges to another record. */
const OWN_CALL_RELS: ReadonlySet<string> = new Set(Object.values(RECORD_REL));

/** Merge a product item's `_links` affordances into `_edges` so the tree/graph render reply structure. A call the record offers on
 *  itself, such as its `edit`, isn't an edge. */
function normalizeItem(item: Record<string, unknown>): TThreadVertex {
	const existingEdges = (item._edges ?? []) as TThreadEdge[];
	const links = item._links as Record<string, { params?: Record<string, unknown> }> | undefined;
	const linkEdges: TThreadEdge[] = [];
	if (links)
		for (const [rel, link] of Object.entries(links)) {
			if (link.params && !OWN_CALL_RELS.has(rel)) {
				const targetId = String(Object.values(link.params)[0] ?? "");
				if (targetId) linkEdges.push({ type: rel, targetId });
			}
		}
	const _edges = [...existingEdges, ...linkEdges];
	return { ...item, ...(_edges.length ? { _edges } : {}) };
}

/** The edges that thread a related record under another, as its type declares them; a record without a type threads as the
 *  thread's own type `label` does. */
const threadingEdges = (v: TThreadVertex, label: string): TThreadEdge[] => {
	if (v._edges === undefined) return [];
	const threads = threadEdgesOfType(persistedTypeOf(v) || label);
	return v._edges.filter((edge) => threads.includes(edge.type));
};

/** The records the `addressedTo` edges of the thread's record `v`, of the type `label`, name: each typed as its type declares the edge's
 *  target, else as the thread's record of its id `typeOf` names. An edge to a record whose type neither states isn't named. */
const addresseesOf = (v: TThreadVertex, label: string, typeOf: ReadonlyMap<string, string>): TIndividualAddress[] =>
	(v._edges ?? []).flatMap(({ type, targetId }) => {
		if (!isSubPropertyOf(relationOfPredicate(type, label), LinkRelations.ADDRESSED_TO.rel)) return [];
		const persistedAs = edgeRecordType(label, type) ?? typeOf.get(targetId);
		return persistedAs === undefined ? [] : [{ persistedAs, id: targetId }];
	});

/** Whether a field's relation states who sent a record: `attributedTo`, or a relation beneath it. */
const isAttribution = (rel: string | undefined): boolean => rel !== undefined && isSubPropertyOf(rel, LinkRelations.ATTRIBUTED_TO.rel);

export class ShuThreadColumn extends ShuElement<typeof ThreadColumnSchema> {
	static attributeFields = SHOW_CONTROLS_FIELD;
	/** A conversation thread as an ordered collection: each item's public fields plus the message to which it replies. */
	summarizeForContext(): TLinkedData | null {
		if (this.thread.length === 0) return null;
		const items = this.thread.map((v) => {
			const inReplyTo = threadingEdges(v, this.state.label)[0]?.targetId;
			const fields = Object.fromEntries(Object.entries(v).filter(([k]) => !k.startsWith("_")));
			return inReplyTo ? { ...fields, inReplyTo } : fields;
		});
		return { "@id": "view:thread", "@type": AS_ORDERED_COLLECTION, name: `a conversation thread of ${items.length} items`, totalItems: items.length, items };
	}

	/** The records of the thread, each of its own type or the thread's. */
	override presents(): readonly TRecordName[] {
		return recordsOfRows(this.thread.slice(0, MAX_PAGE_ROWS), this.state.label);
	}

	static styles = [
		shuBaseStyles,
		virtualColumnCss,
		// The item's @type, so a mixed thread (a Note replying to a File, etc.) reads its kinds at a glance.
		threadStyles,
		css`
			:host { ${unsafeCSS(SHU_VIEWPORT_CSS)} }
			:host(:not([data-show-controls])) .toolbar { display: none; }
			.thread-card { cursor: pointer; }
			.thread-card:hover { background: var(--shu-bg-hover); border-color: var(--shu-border-strong); }
			.thread-card.current { ${unsafeCSS(SHU_SOFT_SELECTION_CSS)} }
			.thread-card .subject { color: var(--shu-fg-muted); margin-top: var(--shu-space-1); }
			.thread-card .preview { color: var(--shu-fg-muted); margin-top: var(--shu-space-1); font-size: var(--shu-font-md); overflow: hidden; text-overflow: ellipsis;
				white-space: nowrap; }
			.extra-fields { display: flex; flex-wrap: wrap; gap: var(--shu-space-2) var(--shu-space-5); margin-top: var(--shu-space-1); font-size: var(--shu-font-sm); }
			.extra-field { color: var(--shu-fg-muted); }
			.field-label { color: var(--shu-fg-faded); }
			.field-label::after { content: ":"; }
			.content-area { flex: 1; min-height: 0; overflow: hidden; display: flex; flex-direction: column; }
			.graph-container { flex: 1; overflow: auto; padding: var(--shu-space-4); min-height: 0; }
			${unsafeCSS(SHU_SLOTTED_VIEW_CSS)}
		`,
	];

	/** The thread the column shows: the records related to the record it opened at, or the items it was given. */
	readonly #thread = new LoadController<TThreadVertex[]>(this, async (signal) => {
		const { label, individualId, depth } = this.state;
		const related = await relatedRecords(label, individualId, depth, signal);
		return related.ok ? { ok: true, value: related.value.items } : related;
	});

	/** The records of the thread, or an empty list before its read completes. */
	private get thread(): TThreadVertex[] {
		const page = this.#thread.page;
		return page === undefined ? [] : page;
	}

	static persistFields = ["mode", "depth", "showControls"] as const;

	constructor() {
		super(ThreadColumnSchema, { label: "", individualId: "", mode: "tree", depth: 2, showControls: false });
		provideGraphScope(this, persistingUnder(THREAD_GRAPH.scope));
	}

	protected override onConnected(): void {
		// A node opened in the thread's graph opens the record it draws, as its card does.
		this.autoListen(this, SHU_EVENT.GRAPH_NODE_CLICK, (e) => {
			const { nodeId } = (e as CustomEvent<TPresenterNodeClick>).detail;
			const vertex = this.thread.find((v) => idOf(v) === nodeId);
			if (!vertex) throw new Error(`thread graph node "${nodeId}" isn't a record of the thread`);
			openRef(e, { kind: REF_DENOTES.individual, target: { persistedAs: persistedTypeOf(vertex) || this.state.label, id: nodeId } });
		});
	}

	/** Render items directly without RPC fetch. Items are JSON-LD nodes (`@id`/`@type`), optionally with `_edges`. */
	openItems(items: TThreadVertex[], label: string): void {
		this.setState({ label, individualId: "" });
		this.#thread.hold(items);
	}

	/** Render a collection product: its `items` become thread vertices (links merged into edges), without an RPC fetch. */
	openProducts(products: Record<string, unknown>): void {
		const { items, [HYPERMEDIA.TYPE]: type } = this.productsAs(CollectionProductsSchema, products);
		this.openItems(items === undefined ? [] : items.map(normalizeItem), type === undefined ? PRODUCTS_LABEL : type);
	}

	async open(label: string, id: string, depth?: number): Promise<void> {
		if (depth !== undefined) this.state = { ...this.state, depth };
		this.setState({ label, individualId: id });
		// A thread is about the record it is read from, as a record column is: stated the same way, so the reader is on
		// it here as they would be there.
		this.dispatchEvent(
			new CustomEvent(SHU_EVENT.CONTEXT_CHANGE, { detail: { patterns: [anIndividual(label, id)], readLevel: appAccessLevel(), label }, bubbles: true, composed: true }),
		);
		await this.#thread.run();
	}

	override paneSubject(): TContextPattern[] | null {
		return this.state.individualId ? [anIndividual(this.state.label, this.state.individualId)] : null;
	}

	private onModeClick = (mode: "tree" | "graph") => (): void => {
		this.setState({ mode });
	};

	private onDepthChange = (e: Event): void => {
		const newDepth = parseInt((e.target as HTMLInputElement).value, 10);
		if (newDepth > 0 && this.state.individualId) void this.open(this.state.label, this.state.individualId, newDepth);
	};

	private onCardClick =
		(id: string, cardLabel: string) =>
		(e: MouseEvent): void =>
			openRef(e, { kind: REF_DENOTES.individual, target: { persistedAs: cardLabel, id } }, addsToSelection(e));

	/** Enter on a focused card opens its record, as a press on it does. A key in a link the card holds stays with the link. */
	private onCardKey =
		(id: string, cardLabel: string) =>
		(e: KeyboardEvent): void => {
			if (e.key !== "Enter" || e.composedPath()[0] !== e.currentTarget) return;
			e.preventDefault();
			openRef(e, { kind: REF_DENOTES.individual, target: { persistedAs: cardLabel, id } }, addsToSelection(e));
		};

	/** The thread's cards, each a column item. */
	override items(): readonly HTMLElement[] {
		return [...this.renderRoot.querySelectorAll<HTMLElement>(".thread-card")];
	}

	/** The graph mode draws the thread in the site's graph presenter, mounted once and given the thread on each update. */
	protected updated(): void {
		const presenter = presenterIn(this, THREAD_GRAPH.slot);
		if (this.state.mode !== "graph" || this.thread.length === 0) {
			presenter?.remove();
			return;
		}
		if (presenter) this.feedPresenter(presenter);
		else void mountGraphPresenter(this, THREAD_GRAPH.slot).then((mounted) => mounted && this.feedPresenter(mounted));
	}

	/** Give the presenter the thread, and the record the column is on as its active node. */
	private feedPresenter(presenter: TGraphPresenter): void {
		presenter.setQuads(this.threadToQuads());
		presenter.selectNode(this.state.individualId || null);
	}

	/** The thread, or, where it doesn't hold a reply, a link to the record it was read from, or for items the column was given,
	 *  to their type. */
	render(): TemplateResult {
		const { individualId } = this.state;
		return this.#thread.render({
			...loadRenders(html`Reading the thread of ${individualId}`),
			completed: (thread) => (thread.length ? this.threadTemplate() : this.unrepliedTpl()),
		});
	}

	/** The record the thread was read from, or for items the column was given, their type, which doesn't have a reply. */
	private unrepliedTpl(): TemplateResult {
		const { label, individualId } = this.state;
		const concern = pageConcern("thread-unreplied");
		if (individualId) return emptyState({ message: "It doesn't have a reply:", next: recordRef({ persistedAs: label, id: individualId }), concern });
		return emptyState({ message: "These items don't have a reply:", next: typeRef(label), concern });
	}

	private threadTemplate(): TemplateResult {
		const { mode, depth } = this.state;
		return html`
			<div class="toolbar">
				<button class=${`mode-btn${mode === "tree" ? " active" : ""}`} @click=${this.onModeClick("tree")}>Tree</button>
				${graphPresenterTag() ? html`<button class=${`mode-btn${mode === "graph" ? " active" : ""}`} @click=${this.onModeClick("graph")}>Graph</button>` : ""}
				<label>depth <input type="number" .value=${String(depth)} min="1" max="99" style="width:40px" @change=${this.onDepthChange}></label>
				<span class="count">${this.thread.length} items</span>
			</div>
			<div class="content-area">${
				mode === "graph"
					? html`<div class="graph-container"><slot name=${THREAD_GRAPH.slot}></slot></div>`
					: html`<shu-virtual-column class="thread-list" .source=${this.#rows} .renderRow=${this.#renderRow}></shu-virtual-column>`
			}</div>
		`;
	}

	/** The thread as the index threads a page: each record under the record it replies to, each once, a cycle of replies under its
	 *  oldest record, indented by its depth. */
	#threadRows(thread: readonly TThreadVertex[]): TThreadRow<TThreadVertex>[] {
		const label = this.state.label;
		const forest = spanningForest(thread, {
			idOf,
			parentsOf: (v) => threadingEdges(v, label).map((e) => ({ id: e.targetId, persistedAs: label, rel: e.type })),
			timeOf: (v) => validTimeOf(v, getValidTimeField(persistedTypeOf(v) || label)) ?? "",
		});
		return threadRows(forest, new Set(), MAX_INDENT_DEPTH);
	}

	/** One row of the thread: its record's card, indented by its depth. An arrow, so its identity is stable across renders. */
	#renderRow = (_index: number, row: unknown): TemplateResult => {
		const shown = row as TThreadRow<TThreadVertex> | undefined;
		if (shown === undefined) return html`<div class="thread-card" ${decorative()}>&nbsp;</div>`;
		return html`<div style=${`margin-inline-start: calc(${shown.visualDepth} * 16px * var(--shu-scale))`}>${this.renderCardTemplate(shown.item)}</div>`;
	};

	// U-DECISION: the thread's rows scroll in the shu virtualizer, as the index's do, so a long thread draws only the rows in view. The
	// rows are derived once for each read of the thread, which the virtualizer's source holds.
	/** The thread's rows, which the virtualizer draws. */
	readonly #rows = arrayWindowedSource<TThreadRow<TThreadVertex>>([], []);
	/** The type of each record of the thread, by its id. */
	#typeOf: ReadonlyMap<string, string> = new Map();
	/** The thread whose rows `#rows` holds. */
	#rowsOf: readonly TThreadVertex[] | undefined = undefined;

	protected override willUpdate(changed: PropertyValues): void {
		super.willUpdate(changed);
		const thread = this.thread;
		if (thread === this.#rowsOf) return;
		this.#rowsOf = thread;
		this.#typeOf = new Map(thread.map((v) => [idOf(v), persistedTypeOf(v) || this.state.label]));
		this.#rows.set(this.#threadRows(thread));
	}

	private renderCardTemplate(v: TThreadVertex): TemplateResult {
		const id = idOf(v);
		const isCurrent = id === this.state.individualId;
		const label = persistedTypeOf(v) || this.state.label;
		// Who sent it is the field its type declares with the attribution rel, which links to the record it names.
		const senderField = Object.keys(v).find((field) => isAttribution(getFieldRel(label, field)));
		const sender = senderField ? String(v[senderField] ?? "") : "";
		const name = instanceName(v);
		const date = validTimeOf(v, getValidTimeField(label)) ?? "";
		// A record its type stamps on each edit states when it was last edited, which the card shows beside its time.
		const editedField = Object.keys(v).find((field) => getFieldRel(label, field) === LinkRelations.UPDATED.rel);
		const editedAt = editedField === undefined ? undefined : v[editedField];
		const edited = typeof editedAt === "string" ? editedAt : "";
		const bodyLiterals = extractBodyLiterals(v, label);
		const preview = String(v[CARRIED_TEXT] ?? Object.values(bodyLiterals)[0] ?? "");
		const shown = new Set([
			...(senderField ? [senderField] : []),
			...(editedField ? [editedField] : []),
			...titleFields(label),
			getValidTimeField(label),
			CARRIED_TEXT,
			...Object.keys(bodyLiterals),
		]);
		const hasKnownContent = !!(sender || date || preview);
		const extraFields = Object.entries(v).filter(([k, val]) => !isProjectionKey(k) && !shown.has(k) && val !== undefined && val !== null && val !== "");
		return html`<div class=${`thread-card${isCurrent ? " current" : ""}`} data-id=${id} data-label=${label} tabindex="-1" @click=${this.onCardClick(id, label)} @keydown=${this.onCardKey(id, label)}>
			${label ? html`<span class="type-badge">${typeRef(label, pageConcern("thread-item-type"))}</span>` : ""}${this.staleTpl(v, id, label)}
			${hasKnownContent ? html`<div class="meta"><span class="sender">${senderField && sender ? fieldRef(label, senderField, sender, pageConcern("thread-sender")) : isNoteType(label) ? label : ""}</span><span>${date}</span>${edited ? html`<span class="edited" data-concern=${SHU_CONCERNS["thread-edited"]} title=${edited}>edited ${edited}</span>` : ""}</div>` : ""}
			<div class="subject">${nameTpl(name, nameMediaOf(label))}</div>
			${preview ? html`<div class="preview">${ellipsize(preview, 120)}</div>` : ""}
			${
				extraFields.length > 0
					? html`<div class="extra-fields">${extraFields.map(
							([k, val]) => html`<span class="extra-field"><span class="field-label">${k}</span> ${ellipsize(String(val), 80)}</span>`,
						)}</div>`
					: ""
			}
		</div>`;
	}

	/** The staleness badge of the card's record `v`, of `id` and the type `label`, where its read states it, and beside it the control that
	 *  evaluates a stale cell again. */
	private staleTpl(v: TThreadVertex, id: string, label: string): TemplateResult | typeof nothing {
		const stale = stalenessOfRow(v);
		if (stale === undefined) return nothing;
		const record = { persistedAs: label, id };
		return staleCellTpl(record, v, addresseesOf(v, label, this.#typeOf), stale, pageConcern("thread-staleness", id));
	}

	/** Build quads from thread items. */
	private threadToQuads(): TQuad[] {
		const quads: TQuad[] = [];
		const now = Date.now();
		const labelById = this.#typeOf;
		for (const v of this.thread) {
			const id = idOf(v);
			const vlabel = persistedTypeOf(v) || this.state.label;
			const accessLevel = recordLevel(v);
			quads.push(leveledQuad({ subject: id, predicate: LinkRelations.NAME.rel, object: instanceLabel(v), namedGraph: vlabel, timestamp: now, accessLevel }));
			for (const edge of v._edges ?? []) {
				// Only emit edges where both endpoints exist in the thread
				if (labelById.has(edge.targetId)) {
					quads.push(
						leveledQuad({ subject: id, predicate: edge.type, object: edge.targetId, namedGraph: vlabel, objectType: labelById.get(edge.targetId), timestamp: now, accessLevel }),
					);
				}
			}
		}
		return quads;
	}
}

defineElement(SHU_TAG.THREAD_COLUMN, ShuThreadColumn);
