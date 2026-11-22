/**
 * <shu-thread-column>: Displays a conversation thread for any individual type with inReplyTo edges.
 * Fetches thread via getRelated RPC, renders flat (chronological) or tree (indented reply structure).
 */
import { RecordsSchema } from "@haibun/core/lib/domains/json-text.js";
import { html, css, type TemplateResult } from "lit";
import { z } from "zod";
import { HYPERMEDIA } from "@haibun/core/lib/domains/protocol.js";
import { shuBaseStyles } from "./styles.js";
import { SHOW_CONTROLS_FIELD, ShuElement, type TLinkedData } from "./shu-element.js";
import { PRODUCTS_LABEL, SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { openRef } from "./ref-navigation.js";
import { REF_DENOTES } from "@haibun/core/lib/domains/typed-links.js";
import { anIndividual, type TContextPattern } from "@haibun/core/lib/conversation/domains/context-patterns.js";
import { ellipsize } from "@haibun/core/lib/domains/util.js";
import { getFieldRel, getValidTimeField } from "../controllers/catalog-controller.js";
import { fieldRef, recordRef, typeRef } from "./shu-ref.js";
import { SHU_TEST_IDS } from "../../domains/test-ids.js";
import { graphPresenterTag, mountGraphPresenter, presenterIn } from "../controllers/presenter-controller.js";
import type { TGraphPresenter, TPresenterNodeClick } from "../ports.js";
import type { TQuad } from "@haibun/core/lib/quad-types.js";
import { LinkRelations, isCommentType, isReplyEdge } from "@haibun/core/lib/domains/resources.js";
import { appAccessLevel } from "../controllers/view-query-controller.js";
import { extractBodyLiterals, idOf, instanceLabel, titleFields } from "../controllers/record-controller.js";
import { isProjectionKey } from "@haibun/core/lib/quad-types.js";
import { persistedTypeOf } from "../derivations/record-fields.js";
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

/** Merge a product item's `_links` affordances into `_edges` so the tree/graph render reply structure. */
function normalizeItem(item: Record<string, unknown>): TThreadVertex {
	const existingEdges = (item._edges ?? []) as TThreadEdge[];
	const links = item._links as Record<string, { params?: Record<string, unknown> }> | undefined;
	const linkEdges: TThreadEdge[] = [];
	if (links)
		for (const [rel, link] of Object.entries(links)) {
			if (link.params) {
				const targetId = String(Object.values(link.params)[0] ?? "");
				if (targetId) linkEdges.push({ type: rel, targetId });
			}
		}
	const _edges = [...existingEdges, ...linkEdges];
	return { ...item, ...(_edges.length ? { _edges } : {}) };
}

export class ShuThreadColumn extends ShuElement<typeof ThreadColumnSchema> {
	static attributeFields = SHOW_CONTROLS_FIELD;
	/** A conversation thread as an ordered collection: each item's public fields plus the message to which it replies. */
	summarizeForContext(): TLinkedData | null {
		if (this.thread.length === 0) return null;
		const items = this.thread.map((v) => {
			const inReplyTo = (v._edges ?? []).find((e) => isReplyEdge(e.type))?.targetId;
			const fields = Object.fromEntries(Object.entries(v).filter(([k]) => !k.startsWith("_")));
			return inReplyTo ? { ...fields, inReplyTo } : fields;
		});
		return { "@id": "view:thread", "@type": AS_ORDERED_COLLECTION, name: `a conversation thread of ${items.length} items`, totalItems: items.length, items };
	}

	static styles = [
		shuBaseStyles,
		// The item's @type, so a mixed thread (a Comment replying to a File, etc.) reads its kinds at a glance.
		// The badge's background is a THEME surface, not a type-colour swatch, so its text is the ordinary foreground: the swatch
		// colour is dark in both themes and would be dark-on-dark here.
		css`
			:host { display: flex; flex-direction: column; height: 100%; overflow: hidden; font-family: var(--shu-font-family); font-size: var(--shu-font-md); }
			.toolbar { display: flex; gap: var(--shu-space-3); align-items: center; padding: var(--shu-space-2) var(--shu-space-4); flex: 0 0 auto; font-size: var(--shu-font-md);
				background: var(--shu-bg-soft); border-bottom: var(--shu-border-w) solid var(--shu-border); }
			.toolbar button { padding: 1px var(--shu-space-3); border: var(--shu-border-w) solid var(--shu-border); border-radius: var(--shu-radius); cursor: pointer;
				font-size: var(--shu-font-sm); background: var(--shu-bg); }
			:host(:not([data-show-controls])) .toolbar { display: none; }
			.toolbar button.active { background: var(--shu-accent); border-color: var(--shu-accent); color: var(--shu-accent-fg); }
			.toolbar .count { margin-left: auto; color: var(--shu-fg-muted); }
			.thread-list { flex: 1; overflow: auto; padding: var(--shu-space-2); }
			.thread-card { padding: var(--shu-space-3) var(--shu-space-4); margin: var(--shu-space-1) 0; border-radius: var(--shu-radius); cursor: pointer;
				border: var(--shu-border-w) solid var(--shu-border); }
			.thread-card:hover { background: var(--shu-bg-hover); border-color: var(--shu-border-strong); }
			.thread-card.current { background: var(--shu-accent-soft); border-color: var(--shu-accent); }
			.thread-card .type-badge { display: inline-block; font-size: var(--shu-font-sm); color: var(--shu-fg); background: var(--shu-bg-soft); border: var(--shu-border-w) solid var(--shu-border); border-radius: var(--shu-radius); padding: 0 var(--shu-space-2); margin-bottom: var(--shu-space-1); }
			.thread-card .meta { display: flex; gap: var(--shu-space-4); font-size: var(--shu-font-sm); color: var(--shu-fg-muted); }
			.thread-card .sender { color: var(--shu-fg); font-weight: 500; }
			.thread-card .edited { font-style: italic; }
			.thread-card .subject { color: var(--shu-fg-muted); margin-top: var(--shu-space-1); }
			.thread-card .preview { color: var(--shu-fg-muted); margin-top: var(--shu-space-1); font-size: var(--shu-font-md); overflow: hidden; text-overflow: ellipsis;
				white-space: nowrap; }
			.indent { margin-left: 20px; border-left: 2px solid var(--shu-border); padding-left: var(--shu-space-2); }
			.extra-fields { display: flex; flex-wrap: wrap; gap: var(--shu-space-2) var(--shu-space-5); margin-top: var(--shu-space-1); font-size: var(--shu-font-sm); }
			.extra-field { color: var(--shu-fg-muted); }
			.field-label { color: var(--shu-fg-faded); }
			.field-label::after { content: ":"; }
			.empty { padding: var(--shu-space-6); color: var(--shu-fg-muted); text-align: center; }
			.content-area { flex: 1; min-height: 0; overflow: hidden; display: flex; flex-direction: column; }
			.graph-container { flex: 1; overflow: auto; padding: var(--shu-space-4); min-height: 0; }
			::slotted([data-external]) { display: block; height: 100%; }
		`,
	];

	/** The thread the column shows: the records related to the record it opened at, or the items it was given. */
	readonly #thread = new LoadController<TThreadVertex[]>(this, async () => {
		const { label, individualId, depth } = this.state;
		const related = await relatedRecords(label, individualId, depth);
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

	/** The graph mode draws the thread in the site's graph presenter, mounted once and given the thread on each update. */
	protected updated(): void {
		const presenter = presenterIn(this, THREAD_GRAPH.slot);
		if (this.state.mode !== "graph" || this.thread.length === 0) {
			presenter?.remove();
			return;
		}
		if (presenter) this.feedPresenter(presenter);
		else void mountGraphPresenter(this, THREAD_GRAPH.slot, THREAD_GRAPH.scope).then((mounted) => mounted && this.feedPresenter(mounted));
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
			...loadRenders(html`Reading the thread of ${individualId}`, this.#thread),
			completed: (thread) => (thread.length ? this.threadTemplate() : this.unrepliedTpl()),
		});
	}

	/** The record the thread was read from, or for items the column was given, their type, which doesn't have a reply. */
	private unrepliedTpl(): TemplateResult {
		const { label, individualId } = this.state;
		const testId = SHU_TEST_IDS.THREAD.UNREPLIED;
		if (individualId) return emptyState({ message: "It doesn't have a reply:", next: recordRef({ persistedAs: label, id: individualId }), testId });
		return emptyState({ message: "These items don't have a reply:", next: typeRef(label), testId });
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
			<div class="content-area">${mode === "graph" ? html`<div class="graph-container"><slot name=${THREAD_GRAPH.slot}></slot></div>` : html`<div class="thread-list">${this.renderTreeTemplate()}</div>`}</div>
		`;
	}

	private renderTreeTemplate(): TemplateResult {
		const childMap = new Map<string, TThreadVertex[]>();
		const roots: TThreadVertex[] = [];
		const idSet = new Set(this.thread.map((t) => idOf(t)));
		for (const v of this.thread) {
			const parentId = (v._edges ?? []).find((e) => isReplyEdge(e.type))?.targetId ?? "";
			if (parentId && idSet.has(parentId)) {
				const children = childMap.get(parentId) ?? [];
				children.push(v);
				childMap.set(parentId, children);
			} else roots.push(v);
		}
		const renderBranch = (vertices: TThreadVertex[]): TemplateResult =>
			html`${vertices.map((v) => {
				const children = childMap.get(idOf(v)) ?? [];
				return html`${this.renderCardTemplate(v)}${children.length > 0 ? html`<div class="indent">${renderBranch(children)}</div>` : ""}`;
			})}`;
		return renderBranch(roots);
	}

	private renderCardTemplate(v: TThreadVertex): TemplateResult {
		const id = idOf(v);
		const isCurrent = id === this.state.individualId;
		const label = persistedTypeOf(v) || this.state.label;
		// Who sent it is the field its type declares with the attribution rel, which links to the record it names.
		const senderField = Object.keys(v).find((field) => getFieldRel(label, field) === LinkRelations.ATTRIBUTED_TO.rel);
		const sender = senderField ? String(v[senderField] ?? "") : "";
		const title = instanceLabel(v);
		const timeField = getValidTimeField(label);
		const date = String(v[timeField] ?? "");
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
			timeField,
			CARRIED_TEXT,
			...Object.keys(bodyLiterals),
		]);
		const hasKnownContent = !!(sender || date || preview);
		const extraFields = Object.entries(v).filter(([k, val]) => !isProjectionKey(k) && !shown.has(k) && val !== undefined && val !== null && val !== "");
		return html`<div class=${`thread-card${isCurrent ? " current" : ""}`} data-id=${id} data-label=${label} @click=${this.onCardClick(id, label)}>
			${label ? html`<span class="type-badge">${typeRef(label, SHU_TEST_IDS.THREAD.ITEM_TYPE)}</span>` : ""}
			${hasKnownContent ? html`<div class="meta"><span class="sender">${senderField && sender ? fieldRef(label, senderField, sender, SHU_TEST_IDS.THREAD.SENDER) : isCommentType(label) ? label : ""}</span><span>${date}</span>${edited ? html`<span class="edited" data-testid=${SHU_TEST_IDS.THREAD.EDITED} title=${edited}>edited ${edited}</span>` : ""}</div>` : ""}
			<div class="subject">${title}</div>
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

	/** Build quads from thread items. */
	private threadToQuads(): TQuad[] {
		const quads: TQuad[] = [];
		const now = Date.now();
		const labelById = new Map(this.thread.map((v) => [idOf(v), persistedTypeOf(v) || this.state.label]));
		for (const v of this.thread) {
			const id = idOf(v);
			const vlabel = persistedTypeOf(v) || this.state.label;
			quads.push({ subject: id, predicate: LinkRelations.NAME.rel, object: instanceLabel(v), namedGraph: vlabel, timestamp: now });
			for (const edge of v._edges ?? []) {
				// Only emit edges where both endpoints exist in the thread
				if (labelById.has(edge.targetId)) {
					quads.push({ subject: id, predicate: edge.type, object: edge.targetId, namedGraph: vlabel, objectType: labelById.get(edge.targetId), timestamp: now });
				}
			}
		}
		return quads;
	}
}

defineElement(SHU_TAG.THREAD_COLUMN, ShuThreadColumn);
