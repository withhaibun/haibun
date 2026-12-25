/**
 * shu-annotated-body: a document body read inline with its W3C Web Annotations anchored over the text.
 *
 * A web annotation is a note bound to a specific passage: the note is shown IN CONTEXT with the
 * passage it concerns, not collected in a list. So an annotatable body (markdown / plain text) renders inline,
 * sanitized, so it requests no address and shows only an image it carries itself (`sanitized-html.ts`); the
 * Recogito text annotator anchors each stored TextQuoteSelector and highlights it; and each note is shown in a
 * MARGIN RAIL beside the text, its card vertically aligned to its highlight. Hovering or clicking a highlight
 * selects its card and vice-versa. A linking annotation's card carries a "go to" that scrolls to the section it
 * cross-references. Selecting a passage offers an "Annotate" affordance that writes a new note through the same RPC
 * gate as every step-write, showing an optimistic card until the reload brings the stored one, and each call the record offers on a
 * passage a reader selects (`waypointFills.selection`), such as a tag of the passage with a concept, with its one input filled in place.
 * A tagging's card is a chip of its concept with the recall the tagging's own read offers, whose reason a reader states in place, and a
 * tagging that states when it stopped holding isn't shown.
 *
 * Light DOM (createRenderRoot → this): the annotator's positioned highlight layer and this component's own scoped
 * `<style>` share one scope, so highlights are styled wherever the component is mounted (including nested in a
 * host shadow root, where the annotator's document-level style injection would not reach).
 *
 * The `.annotated-content` node does NOT carry lit bindings, so lit creates it once and never re-diffs it, leaving the
 * innerHTML this component sets and the layer the annotator injects intact across re-renders (see lit render pitfalls).
 */
import { CONCERN_ATTRIBUTE, targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { pageConcern, SHU_CONCERNS, SHU_TARGETS } from "../../domains/concern-targets.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { PASSAGE_REVEAL, SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { html, nothing, type TemplateResult, type PropertyValues } from "lit";
import { property, state } from "lit/decorators.js";
import { safeHTML, setSafeHtml, type TSafeHtml } from "../derivations/safe-html.js";
import { createTextAnnotator, W3CTextFormat, type TextAnnotator, type THighlightStyle } from "./recogito.js";
import { stateBadgeTpl } from "./state-badge.js";
import { noteStaleBadge } from "../derivations/state-badge.js";
import { alignTexts, renderedQuote, storedRange, type TTextAlignment } from "../derivations/text-alignment.js";
import { ShuElement, type TLinkedData } from "./shu-element.js";
import { AnnotatedBodySchema } from "../../domains/schemas.js";
import type { TAnnotationDraft } from "../domains/entity.js";
import {
	CONCEPT_LABEL,
	type TAnchorSource,
	type TAnnotationView,
	annotationAuthor,
	annotationKey,
	annotationListOf,
	noteAnnotation,
	principalAddress,
	type TQuoteAnchor,
} from "@haibun/core/lib/domains/resources.js";
import { annotationKindKey, heldAnnotations, taggedConcept, type TNotesIn, type TW3CTextAnnotation, notesIn, toW3CAnnotations } from "../derivations/annotations.js";
import { locateQuoteOffsets, type TTextRange } from "@haibun/core/lib/domains/quote-anchor.js";
import { recordRef } from "./shu-ref.js";
import "./shu-scrollbar.js";
import { SCROLL_TO_INDEX } from "./shu-scrollbar.js";
import type { TScrolledPart } from "../domains/entry-places.js";
import { ElementScroll } from "../controllers/element-scroll.js";
import type { TScrollMarker, TWindow } from "../derivations/rail.js";
import { railMarks, railTotalAndWindow } from "./annotation-rail.js";
import { revealInDocument } from "./reveal.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { BODY_READING_STYLE } from "../derivations/markdown.js";
import { renderContentHtml } from "../derivations/markdown-render.js";
import { classIriOf, getIdField, getPropertyOrder, getRels, getTitledBy, hasCatalog, refContext } from "../controllers/catalog-controller.js";
import { extractFieldEntries, titleFields } from "../controllers/record-controller.js";
import { instanceLabel } from "../derivations/record-fields.js";
import type { TWritten } from "../pipelines/call-step.js";
import { AS_DOCUMENT, AS_NOTE } from "@haibun/core/lib/domains/vocabularies.js";
import { iconToggle, SHU_METADATA_CSS } from "./styles.js";
import { RECORD_REL, type TCallLink } from "@haibun/core/lib/domains/hypermedia.js";
import { consumeRecord } from "../controllers/record-context.js";
import { StepCallController } from "../controllers/step-call-controller.js";
import { ClockController } from "../controllers/clock-controller.js";
import { findStep } from "../controllers/registry-controller.js";
import { pageLacks } from "../controllers/authority-controller.js";
import { refreshAnnotations } from "../controllers/entity-controller.js";
import { filledCall, lockedStepTitle, openInputsOf } from "../derivations/record-steps.js";
import { requirementsOf, type TRequirements } from "@haibun/core/lib/domains/actions.js";
import { callsAmongLinksOf } from "../derivations/card-model.js";
import "./shu-step-caller.js";
import { callRefusalTpl } from "./load-renders.js";
import { isEntered } from "../domains/keys.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";
import { SHU_SYMBOLS } from "../../domains/symbols.js";

/** How long a quoted passage stays marked after the view reveals it, and the name of that delay. */
/** The class of the passage the body shows selected. */
const QUOTE_SELECTED = "quote-selected";

/** The name of the wait for a selection to stop changing, and how long it stays unchanged once it has settled. */
const SELECTION_SETTLE = "selection-settle";
const SELECTION_SETTLE_MS = 150;

/** Characters of surrounding text captured as a selection's prefix/suffix, so a short or repeated quote re-anchors to the right spot. */
const CONTEXT_CHARS = 32;

/** A pending author action: the passage the user selected, the context that makes it a reliable anchor, and the
 *  selection's position (relative to the layout) so the Annotate affordance floats at the selection. */
type DraftSelection = { exact: string; prefix: string; suffix: string; top: number; left: number };

/** Rail geometry: the fixed margin-column width, the minimum gap kept between stacked cards, and the narrowest text the rail
 *  stands beside. A body narrower than that text and the rail together reads the notes after the text, in passage order. */
const RAIL_WIDTH = 240;
const CARD_GAP = 8;
const READING_MIN_WIDTH = 320;
const MARGIN_RAIL_MIN_WIDTH = READING_MIN_WIDTH + RAIL_WIDTH;
/** Above this body size the inline render (markdown + sanitize + annotator) blocks the thread long enough to warrant
 *  painting a "preparing" indicator first, then rendering a frame later. A smaller body mounts inline without a flash. */
const HEAVY_CONTENT_CHARS = 20000;

/** What a stale note's mark states to assistive technology. */
const STALE_SENTENCE = "the Body changed after the note quoted it";

/** How the highlight of a note on an earlier text reads: an underline in the warning colour, apart from a current note's fill. */
const MODIFIED_HIGHLIGHT: THighlightStyle = { fill: "transparent", underlineStyle: "dashed", underlineColor: "var(--shu-warn)", underlineThickness: 2 };

/** This component is light DOM (createRenderRoot → this), so lit `static styles` do not apply: all styling ships in a
 *  rendered `<style>` node, which scopes to wherever the element is mounted (including a host shadow root). The `.r6o-*`
 *  positioning rules are sourced from `@recogito/text-annotator`'s spans renderer; the rest is this view's own layout.
 *  - The annotator makes the content focusable for keyboard nav; the focus outline is suppressed so the reading area doesn't
 *    show a border.
 *  - The body is a row: the content in its OWN scroll region, and the glyph rail beside it. The region's native scrollbar
 *    is hidden so the rail is the ONLY scroll control: a reader never sees two bars, and the marks line up with the one
 *    rail. The body fills the height its host gives it (a flex child of the entity column's content column), and at least
 *    the reading minimum, so the fields above it scroll the column rather than leave the body a sliver.
 *  - Highlights blend normally: a multiplied tint reads as black on a dark theme.
 *  - The annotation glyph rail is the body's only scroll control, a full-height strip beside the scroll region marking each
 *    note. It stretches to the body height (it is outside the scroll region, so it stays put as the content scrolls).
 *  - The authoring affordance floats over the content at the selection (top/left set inline), so it appears at the selection
 *    whether or not the document has annotations.
 *  - The scroll region is an inline-size container: where it can't hold the reading minimum beside the rail, the rail follows
 *    the text and its cards stack in the flow, in passage order, so a narrow column keeps the text its width. */
const ANNOTATED_BODY_STYLE = `
.annotations-stale { padding: var(--shu-space-2) 0; ${SHU_METADATA_CSS} }
.annotations-stale .state-badge .badge, shu-annotated-body .annotation-card-modified .state-badge .badge { font-weight: 600; color: var(--shu-warn); }
	shu-annotated-body .annotation-card-modified { ${SHU_METADATA_CSS} margin-bottom: var(--shu-space-1); }
	.r6o-annotatable { position: relative; -webkit-tap-highlight-color: transparent; }
	.r6o-annotatable:focus, .r6o-annotatable:focus-visible { outline: none; }
	.r6o-span-highlight-layer { position: absolute; top: 0; left: 0; width: 100%; height: 100%; pointer-events: none; overflow: hidden; z-index: 1; }
	.r6o-span-highlight-layer.hidden { display: none; }
	.r6o-span-highlight-layer .r6o-annotation { position: absolute; display: block; border-style: solid; border-width: 0; box-sizing: content-box; background: var(--shu-accent-soft); }
	shu-annotated-body { display: flex; flex-direction: column; align-items: stretch; flex: 1 1 auto; min-height: var(--shu-reading-min-h); gap: var(--shu-space-2); }
	shu-annotated-body .annotation-kinds { display: flex; flex-wrap: wrap; gap: var(--shu-space-2) var(--shu-space-4); margin: 0; padding: 0; border: 0; ${SHU_METADATA_CSS} }
	shu-annotated-body .annotation-kinds label { display: inline-flex; align-items: center; gap: var(--shu-space-1); min-height: var(--shu-control-target); }
	shu-annotated-body .annotated-body-row { display: flex; flex: 1 1 auto; min-height: 0; gap: var(--shu-space-2); }
	shu-annotated-body .annotated-scroll { container-type: inline-size; flex: 1 1 auto; min-width: 0; min-height: 0; overflow-y: auto; scrollbar-width: none; -ms-overflow-style: none; }
	shu-annotated-body .annotated-scroll::-webkit-scrollbar { width: 0; height: 0; }
	shu-annotated-body .annotated-layout { display: flex; align-items: flex-start; gap: var(--shu-space-4); position: relative; }
	shu-annotated-body .annotated-content { flex: 1 1 auto; min-width: 0; ${BODY_READING_STYLE} word-break: break-word; }
	shu-annotated-body .annotated-content .r6o-annotation { cursor: pointer; }
	shu-annotated-body .annotation-rail { flex: 0 0 ${RAIL_WIDTH}px; width: ${RAIL_WIDTH}px; position: relative; align-self: stretch; }
	shu-annotated-body .annotation-card { position: absolute; left: 0; width: 100%; box-sizing: border-box; padding: var(--shu-space-2); border: var(--shu-border-w) solid var(--shu-border); border-left: calc(3 * var(--shu-border-w)) solid var(--shu-accent); border-radius: var(--shu-radius); background: var(--shu-bg-elevated); font-size: var(--shu-font-sm); cursor: pointer; transition: box-shadow 0.15s, border-color 0.15s; }
	shu-annotated-body .annotation-card:hover, shu-annotated-body .annotation-card.selected { box-shadow: 0 var(--shu-border-w) var(--shu-space-3) var(--shu-shadow); border-left-color: var(--shu-link); }
	shu-annotated-body .annotation-card-quote, shu-annotated-body .annotation-card-link { font: inherit; text-align: start; background: none; border: 0; padding: 0; min-height: var(--shu-control-target); cursor: pointer; }
	shu-annotated-body .annotation-card-quote { display: block; width: 100%; color: var(--shu-fg-muted); font-style: italic; margin-bottom: var(--shu-space-1); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	shu-annotated-body .annotation-card-body { color: var(--shu-fg); }
	shu-annotated-body .annotation-record dl { display: grid; grid-template-columns: max-content 1fr; gap: 0 var(--shu-space-2); margin: var(--shu-space-1) 0; }
	shu-annotated-body .annotation-record dt { color: var(--shu-fg-muted); }
	shu-annotated-body .annotation-record dd { margin: 0; overflow-wrap: anywhere; }
	shu-annotated-body .annotation-card-author { color: var(--shu-fg-faded); margin-top: var(--shu-space-1); }
	shu-annotated-body .annotation-card-link { display: inline-block; margin-top: var(--shu-space-1); color: var(--shu-link); cursor: pointer; }
	shu-annotated-body .annotated-content .quote-selected { background: var(--shu-bg-warn-soft); }
	shu-annotated-body .annotated-content .quote-selected:focus { outline: var(--shu-space-1) solid var(--shu-accent); outline-offset: var(--shu-space-1); }
	shu-annotated-body .annotation-glyph-rail { flex: 0 0 auto; align-self: stretch; }
	shu-annotated-body .annotation-preparing { position: absolute; top: 0; left: 0; right: 0; padding: var(--shu-space-3); color: var(--shu-fg-muted); font-style: italic; text-align: center; z-index: 2; }
	shu-annotated-body .annotation-add { position: absolute; margin-top: var(--shu-space-1); padding: var(--shu-space-1) var(--shu-space-2); min-height: var(--shu-control-target); font: inherit; font-size: var(--shu-font-sm); border: var(--shu-border-w) solid var(--shu-accent); border-radius: var(--shu-radius); background: var(--shu-bg-elevated); color: var(--shu-accent); cursor: pointer; z-index: 3; box-shadow: 0 var(--shu-border-w) var(--shu-space-2) var(--shu-shadow); white-space: nowrap; }
	@container (width < ${MARGIN_RAIL_MIN_WIDTH}px) {
		shu-annotated-body .annotated-layout { flex-direction: column; align-items: stretch; }
		shu-annotated-body .annotation-rail { flex: 0 0 auto; width: auto; }
		shu-annotated-body .annotation-card { position: static; margin-bottom: ${CARD_GAP}px; }
	}
	shu-annotated-body .annotation-compose { position: absolute; margin-top: var(--shu-space-1); z-index: 3; }
	shu-annotated-body .annotation-affordances { position: absolute; display: flex; gap: var(--shu-space-1); z-index: 3; }
	shu-annotated-body .annotation-affordances .annotation-add { position: static; }
	shu-annotated-body .annotation-tag { display: inline-flex; align-items: center; gap: var(--shu-space-1); padding: 0 var(--shu-space-2); border: var(--shu-border-w) solid var(--shu-accent); border-radius: var(--shu-radius); }
	shu-annotated-body .annotation-tag button { font: inherit; color: var(--shu-fg-muted); background: none; border: none; padding: 0; cursor: pointer; min-height: var(--shu-control-target); }
	shu-annotated-body .annotation-compose input { width: 30ch; min-height: var(--shu-control-target); box-sizing: border-box; padding: var(--shu-space-1) var(--shu-space-2); border: var(--shu-border-w) solid var(--shu-accent); border-radius: var(--shu-radius); font: inherit; font-size: var(--shu-font-sm); background: var(--shu-bg-elevated); color: var(--shu-fg); box-shadow: 0 var(--shu-border-w) var(--shu-space-2) var(--shu-shadow); }
`;

/** A link of the record the view offers as a control: the link, what following it does, and what a call of its step requires. */
type TOfferedControl = { link: TCallLink; summary: string; requires: TRequirements };

/** Returns `link` as a control, where it states what it does and the page may call its step. */
function controlOf(link: TCallLink): TOfferedControl | undefined {
	const step = findStep(link.method);
	return step?.callable !== true || link.summary === undefined ? undefined : { link, summary: link.summary, requires: requirementsOf(step) };
}

/** A note card ready to place: the annotation, the top its passage requires (aligned to the highlight), and the top at
 *  which it is finally drawn (pushed down so it never covers the card above, see the measured restack in `updated`). */
type PlacedCard = { annotation: TAnnotationView; idealTop: number; top: number };

/** The line of a card that names the annotation's author, where its record names one. */
const cardAuthor = (a: TAnnotationView) => {
	const author = annotationAuthor(a);
	return author === undefined ? html`` : html`<div class="annotation-card-author">${recordRef(principalAddress(author), author)}</div>`;
};

export class ShuAnnotatedBody extends ShuElement<typeof AnnotatedBodySchema> {
	static override persistFields = ["hiddenKinds"];

	/** The document body as an as:Document, with any anchored web annotations (their quote, note, author, and links). */
	summarizeForContext(): TLinkedData | null {
		if (!this.content) return null;
		const annotations = heldAnnotations(this.annotations)
			.filter((a) => this.#kindVisible(a))
			.map((a) => {
				const author = annotationAuthor(a);
				return {
					type: a.type,
					rel: a.rel,
					record: a.record,
					exact: a.exact,
					...(a.body ? { note: a.body } : {}),
					...(author === undefined ? {} : { author }),
					...(a.links?.length ? { linksTo: a.links.map((l) => l.exact) } : {}),
				};
			});
		return {
			"@id": this.sourceId || "view:annotated-body",
			"@type": AS_DOCUMENT,
			name: this.sourceLabel || "an annotated document body",
			mediaType: this.mediaType,
			content: this.content,
			...(annotations.length ? { annotations } : {}),
		};
	}

	/** Light DOM so the annotator's injected highlight layer and this view's scoped style share one scope. */
	protected override createRenderRoot(): HTMLElement {
		return this;
	}

	@property({ attribute: false }) accessor content = "";
	@property({ attribute: false }) accessor mediaType: string = MEDIA_TYPE.plain;
	@property({ attribute: false }) accessor sourceId = "";
	@property({ attribute: false }) accessor sourceLabel = "";
	@property({ attribute: false }) accessor annotations: TAnnotationView[] = [];
	/** The Body whose text the view shows, with its digest as the page holds it: the notes it highlights quote it as it reads, and a
	 *  note the reader writes states it. Null until the host names it. */
	@property({ attribute: false }) accessor quoted: TAnchorSource | null = null;
	@property({ type: Boolean }) accessor show = true;
	/** How this view requests that a note be written: the host owns the individual, so it owns the write and the re-resolve
	 *  that follows. Null leaves the body read-only (the view doesn't write notes), which is what a host that does not offer
	 *  annotating passes. */
	@property({ attribute: false }) accessor annotate: ((draft: TAnnotationDraft) => Promise<TWritten>) | null = null;
	/** A passage to scroll to and flash once the body is mounted, set by a Text Fragment reference into this document.
	 *  Acted on once per distinct quote (tracked by `revealedKey`), so unrelated re-renders do not re-flash it. */
	@property({ attribute: false }) accessor revealTarget: TQuoteAnchor | null = null;

	@state() private accessor placedCards: PlacedCard[] = [];
	@state() private accessor selectedKey = "";
	/** False only while a LARGE body is being rendered inline and anchored: that render blocks the thread for seconds, so
	 *  a "preparing" indicator is painted first in place of a blank view. A small body mounts inline without an indicator
	 *  (stays true throughout), so an ordinary annotated note never flashes it. */
	@state() private accessor ready = true;
	/** The scheduled deferred mount's frame handle: set while one is pending, so a re-render in that window does not
	 *  schedule a second, and a disconnect can cancel it before it mounts onto detached content. */
	private pendingMount?: number;
	/** The passage the reader has selected to annotate, once the "Annotate" affordance is offered; null when idle or drafting. */
	@state() private accessor draft: DraftSelection | null = null;
	/** True while the input for the current draft is open. */
	@state() private accessor drafting = false;
	/** What the reader has written in the open input, kept until it is written or the reader presses Escape. */
	@state() private accessor draftText = "";
	/** The rel of the record's call on a passage whose one input the open draft fills, or undefined while it is a note. */
	@state() private accessor draftCall: string | undefined = undefined;
	/** The tagging whose recall's form is open, by its id, or undefined while none is. */
	@state() private accessor recalling: string | undefined = undefined;
	/** The record the view's host shows, whose links offer the calls on a passage. */
	readonly #record = consumeRecord(this);
	/** A call the view makes through a link of the record: under way, which disables its controls, returned, or refused, which the view
	 *  shows until the next call. */
	readonly #call = new StepCallController(this, ({ ok }) => {
		if (ok) void refreshAnnotations(this.sourceLabel, this.sourceId);
	});
	readonly #clock = new ClockController(this);
	/** Optimistic annotations just authored here, shown immediately while the write and reload are in flight. Cleared when
	 *  the reloaded `annotations` property arrives (which then carries the real ones). */
	@state() private accessor pending: TAnnotationView[] = [];
	/** Count of annotations the annotator anchored to the text (quote located → highlight drawn). Read synchronously from
	 *  the annotator store (which rejects a quote it cannot place), so it reflects what is highlighted, distinct from what
	 *  the graph holds. Surfaced into the DOM so a view or test can confirm the annotation shows over the content. */
	@state() private accessor anchoredCount = 0;

	private annotator?: TextAnnotator<TW3CTextAnnotation>;
	/** The last revealTarget acted on, keyed by its quote fields. */
	private revealedKey = "";
	private mountedSignature = "";
	private resizeObserver?: ResizeObserver;
	/** Set when cards are (re)placed; cleared by the measured restack. Gates the restack so its re-render doesn't loop. */
	private needsRestack = false;

	/** The annotation glyph rail: a fixed strip beside the scrolling document that marks where each annotation is, so a
	 *  reader jumps between notes in a long file. It rides the scroll ANCESTOR (the annotated body is light DOM inside a
	 *  host whose overflow scrolls), tracked in that ancestor's pixel space. */
	#scrollEl: HTMLElement | null = null;
	readonly #scroll = new ElementScroll(this, () => this.renderRoot.querySelector<HTMLElement>(".annotated-scroll"));
	protected override scrolledPart(): TScrolledPart {
		return this.#scroll;
	}
	#railMarkers: TScrollMarker[] = [];
	#railTotal = 0;
	#railWindow: TWindow = { first: 0, visible: 0 };
	#onScroll = (): void => this.#syncRailWindow();

	constructor() {
		super(AnnotatedBodySchema, { hiddenKinds: [] });
	}

	protected override onConnected(): void {
		this.resizeObserver = new ResizeObserver(() => this.placeCards());
		this.autoTeardown(() => this.resizeObserver?.disconnect());
		// A text selection inside the body offers an "Annotate" affordance: a release of the mouse settles one, and a selection made with the
		// keyboard or by touch, or whose release is outside the body, settles once it stops changing.
		this.autoListen(this, "mouseup", () => this.onSelectionSettled());
		this.autoListen(document, "selectionchange", () => this.#clock.trailing(SELECTION_SETTLE, SELECTION_SETTLE_MS, () => this.onSelectionSettled()));
		// The glyph rail seeks the scroll ancestor; it emits scroll-to-index (a pixel here) which bubbles from the child rail.
		this.autoListen(this, SCROLL_TO_INDEX, (e) => this.#onRailSeek(e as CustomEvent<{ index: number }>));
		requestAnimationFrame(() => this.#attachScroll());
	}

	/** The body owns its content scroll (`.annotated-scroll`, native bar hidden); track it so the glyph rail's window and
	 *  marks follow the reader, and the rail is the only scroll control. */
	#attachScroll(): void {
		if (!this.isConnected) return; // the rAF can fire after a disconnect; syncing would requestUpdate a detached element
		this.#scrollEl = this.renderRoot.querySelector<HTMLElement>(".annotated-scroll");
		if (!this.#scrollEl) return;
		this.#scrollEl.addEventListener("scroll", this.#onScroll, { passive: true });
		this.autoTeardown(() => this.#scrollEl?.removeEventListener("scroll", this.#onScroll));
		this.#syncRailWindow();
		this.placeCards(); // recompute marks now the scroll element is set (an earlier placeCards ran without one)
	}

	/** Update the rail's total + window from the scroll container (a fast read on every scroll). */
	#syncRailWindow(): void {
		if (!this.#scrollEl) return;
		const { total, window } = railTotalAndWindow(this.#scrollEl);
		this.#railTotal = total;
		this.#railWindow = window;
		this.requestUpdate();
	}

	/** A rail mark or drag emits a pixel down the scroll content; scroll the body's own region there. */
	#onRailSeek(e: CustomEvent<{ index: number }>): void {
		if (this.#scrollEl) this.#scrollEl.scrollTop = e.detail.index;
	}

	protected override onDisconnected(): void {
		this.cancelDeferredMount();
		this.teardownAnnotator();
	}

	private cancelDeferredMount(): void {
		if (this.pendingMount === undefined) return;
		cancelAnimationFrame(this.pendingMount);
		this.pendingMount = undefined;
	}

	/** What the mounted content is keyed by: re-mount when the source, its media type, or the text itself changes. */
	private contentSignature(): string {
		return `${this.sourceId} ${this.mediaType} ${this.content}`;
	}

	private teardownAnnotator(): void {
		this.annotator?.destroy();
		this.annotator = undefined;
		this.mountedSignature = "";
	}

	/** The body's HTML by its media type. Markdown renders with its in-app references live. A text shown inline is read here, so a
	 *  `#Type:id` link in it opens that individual in a column; as a plain anchor it would navigate the page to a hash the app cannot read. */
	private bodyHtml(): TSafeHtml {
		return renderContentHtml(this.content, this.mediaType, refContext);
	}

	private contentEl(): HTMLElement | null {
		return this.renderRoot.querySelector<HTMLElement>(".annotated-content");
	}

	/** Drop `ready` before a LARGE body re-mounts, so the "preparing" indicator paints in place of a blank view while the
	 *  deferred render runs. A small body keeps `ready` and mounts inline in `updated`, without a flash. */
	protected override willUpdate(changed: PropertyValues): void {
		if (this.contentSignature() !== this.mountedSignature && this.content.length > HEAVY_CONTENT_CHARS) this.ready = false;
		// The notes split by their state once for each change of them, which each highlight, card and rail mark reads.
		if (changed.has("annotations") || changed.has("quoted")) {
			this.#holding = heldAnnotations(this.annotations);
			this.#held = this.quoted === null ? { current: [], stale: [] } : notesIn(this.#holding, this.quoted);
			this.#staleIds = new Set(this.#held.stale.map(annotationKey));
		}
	}

	protected override updated(changed: PropertyValues): void {
		const container = this.contentEl();
		if (!container) return;
		if (this.contentSignature() !== this.mountedSignature) {
			// A different body is being shown: any note optimistically authored against the last one isn't part of it.
			if (this.pending.length > 0) this.pending = [];
			// A large body's render blocks the thread for seconds and lit paints only after this returns, so mounting inline
			// would freeze before the indicator shows. Two frames defer it: a callback runs before its own frame paints, so
			// the second runs with the indicator on screen. The handle follows the pending frame, so a disconnect cancels it.
			if (this.content.length > HEAVY_CONTENT_CHARS) {
				if (this.pendingMount === undefined) this.pendingMount = requestAnimationFrame(() => (this.pendingMount = requestAnimationFrame(() => this.mountBody())));
			} else this.mountBody();
			return;
		}
		if (changed.has("revealTarget")) this.applyReveal();
		if (changed.has("annotations")) {
			// The reload brought the real annotations; drop the optimistic placeholders they replace.
			if (this.pending.length > 0) this.pending = [];
			this.applyAnnotations();
		} else if (changed.has("pending") || changed.has("state") || changed.has("quoted")) {
			this.applyAnnotations();
		}
		if (changed.has("show")) {
			this.annotator?.setVisible(this.show);
			this.placeCards();
		}
		// After cards render at their ideal tops, push any that would cover the card above it below its measured bottom:
		// so several annotations on one line stack instead of overlapping, whatever each note's height is.
		if (this.needsRestack && this.placedCards.length > 0) this.restackCards();
		if (changed.has("drafting") && this.drafting) this.renderRoot.querySelector<HTMLInputElement>(targetSelector(SHU_TARGETS["annotation-compose-input"]))?.focus();
	}

	/** Render the body inline and mount the annotator over it: the thread-blocking step, run inline for a small body and
	 *  one painted frame later for a large one (see `updated`). Reads the current content, so a deferred run picks up the
	 *  latest even if the source changed while the frame was pending. */
	private mountBody(): void {
		this.pendingMount = undefined;
		const container = this.contentEl();
		const signature = this.contentSignature();
		if (!container || signature === this.mountedSignature) {
			// A render isn't pending (the content is already mounted, or a content node to mount into doesn't exist): the indicator must not outlive it.
			this.ready = true;
			return;
		}
		this.teardownAnnotator();
		setSafeHtml(container, this.bodyHtml());
		this.annotator = createTextAnnotator<TW3CTextAnnotation>(container, {
			adapter: W3CTextFormat(this.sourceId, container),
			annotatingEnabled: false,
			style: ({ id }) => (this.#staleIds.has(id) ? MODIFIED_HIGHLIGHT : undefined),
		});
		this.annotator.on("clickAnnotation", (a: TW3CTextAnnotation) => this.selectCard(String(a.id)));
		this.mountedSignature = signature;
		this.resizeObserver?.observe(container);
		this.applyAnnotations();
		this.ready = true;
		this.applyReveal();
	}

	/** Reveal the requested passage if it has not been revealed yet, after mount, and when the target changes. */
	private applyReveal(): void {
		if (!this.revealTarget) return;
		const key = `${this.revealTarget.exact}\u0000${this.revealTarget.prefix ?? ""}\u0000${this.revealTarget.suffix ?? ""}`;
		if (key === this.revealedKey) return;
		this.revealedKey = key;
		this.revealQuote(this.revealTarget);
	}

	/** Lower each card to below the previous card's measured bottom when its ideal top would overlap, keeping cards ordered
	 *  by their passage and non-overlapping. Re-renders only if a top moved. */
	private restackCards(): void {
		this.needsRestack = false;
		const cardEls = Array.from(this.renderRoot.querySelectorAll<HTMLElement>(targetSelector(SHU_TARGETS["annotation-card"])));
		if (cardEls.length !== this.placedCards.length) return;
		let cursor = -Infinity;
		const next = this.placedCards.map((card, i) => {
			const height = itemAt(cardEls, i).getBoundingClientRect().height;
			const top = Math.max(card.idealTop, cursor);
			cursor = top + height + CARD_GAP;
			return { ...card, top };
		});
		if (next.some((card, i) => card.top !== itemAt(this.placedCards, i).top)) this.placedCards = next;
	}

	private applyAnnotations(): void {
		if (!this.annotator) return;
		const container = this.contentEl();
		if (!container) return;
		const locate = this.#locator(container);
		// Optimistic (pending) annotations are highlighted too, so an authored note appears anchored at once. A note on an earlier text
		// is highlighted where the text reads its quote still, under its mark; one whose quote the text doesn't read is listed.
		this.annotator.setAnnotations(toW3CAnnotations(this.#placed(), this.sourceId, locate));
		const unplaced = this.#held.stale.filter((note) => this.#kindVisible(note) && locate(note) === null);
		// A render follows only where the list of notes the text doesn't place changed.
		if (unplaced.length !== this.unplacedStale.length || unplaced.some((annotation, index) => annotation !== this.unplacedStale[index])) this.unplacedStale = unplaced;
		this.annotator.setVisible(this.show);
		this.placeCards();
	}

	/** Position each note card in the rail at its passage's vertical offset, then push overlapping cards down so the
	 *  cards don't cover each other (a top-sorted stack). The card top is measured from the passage's OWN DOM range, computed from the
	 *  quote, present at any document size, NOT from the annotator's highlight span, which its renderer paints only near
	 *  the viewport (so a passage far down a large document doesn't have a span until scrolled into view). */
	private placeCards(): void {
		requestAnimationFrame(() => {
			const container = this.contentEl();
			if (!container) return;
			const locate = this.#locator(container);
			const layoutTop = this.renderRoot.querySelector<HTMLElement>(".annotated-layout")?.getBoundingClientRect().top ?? 0;
			const raw: PlacedCard[] = [];
			// Rail marks are in the scroll region's pixel space (offset down its content), so a mark is placed where the reader
			// scrolls to reach the note; the card idealTop stays in the layout's own space for the margin stack.
			const located: { noteId: string; offset: number; label: string }[] = [];
			const scrollTop = this.#scrollEl?.getBoundingClientRect().top ?? 0;
			const scrollScroll = this.#scrollEl?.scrollTop ?? 0;
			for (const a of this.#placed()) {
				const off = locate(a);
				if (!off) continue; // quote absent from this rendering → the rail doesn't show a card (the note stays in the graph)
				const range = rangeForOffsets(container, off.start, off.end);
				if (!range) continue;
				const rectTop = range.getBoundingClientRect().top;
				raw.push({ annotation: a, idealTop: rectTop - layoutTop, top: rectTop - layoutTop });
				if (this.#scrollEl) located.push({ noteId: annotationKey(a), offset: rectTop - scrollTop + scrollScroll, label: a.body || a.exact });
			}
			this.#railMarkers = railMarks(located, "var(--shu-accent)");
			if (this.#scrollEl) this.#syncRailWindow();
			// The count of passages located in the text: what is highlighted, distinct from what the graph holds.
			this.anchoredCount = raw.length;
			if (!this.show) {
				this.placedCards = [];
				return;
			}
			// Sort by the passage position and render at the ideal top; the measured restack in `updated` then separates any
			// that overlap (several notes on one line). Ordering by idealTop keeps that restack stable.
			raw.sort((x, y) => x.idealTop - y.idealTop);
			this.needsRestack = true;
			this.placedCards = raw;
		});
	}

	/** Selects a note: marks its card, and reveals its passage within shu's document, as a highlight press and a card press
	 *  both do. The annotator's own scroll would scroll a page that embeds shu too. */
	private selectCard(key: string): void {
		this.selectedKey = key;
		const annotation = this.#placed().find((a) => annotationKey(a) === key);
		if (annotation === undefined) throw new Error(`<shu-annotated-body> has no annotation with the key ${key} to select`);
		this.revealQuote(annotation);
	}

	// --- Authoring: select text → annotate ---

	/** The active selection scoped to this component's root. When mounted in a host shadow root, that root holds a user
	 *  selection, and `window.getSelection()` retargets it to the shadow host (losing the inner nodes); the shadow
	 *  root's own `getSelection` (supported where shadow DOM is) returns it with the real text nodes. Falls back to the
	 *  window selection at the document top level. */
	private rootSelection(): Selection | null {
		const root = this.getRootNode() as Document | (ShadowRoot & { getSelection?: () => Selection | null });
		if (typeof (root as { getSelection?: unknown }).getSelection === "function") return (root as { getSelection: () => Selection | null }).getSelection();
		return window.getSelection();
	}

	/** A settled text selection inside the body offers the "Annotate" affordance for that passage. The selection's exact
	 *  text plus surrounding context (prefix/suffix) determine reliably what is being annotated: a short or repeated
	 *  quote still anchors to the right spot. A collapsed or out-of-content selection clears any offered draft. */
	private onSelectionSettled(): void {
		if (this.drafting) return;
		const container = this.contentEl();
		const sel = this.rootSelection();
		if (!container || !sel || sel.isCollapsed || sel.rangeCount === 0) {
			this.draft = null;
			return;
		}
		const range = sel.getRangeAt(0);
		if (!container.contains(range.startContainer) || !container.contains(range.endContainer)) {
			this.draft = null;
			return;
		}
		if (!sel.toString().trim()) {
			this.draft = null;
			return;
		}
		const start = offsetOfPoint(container, range.startContainer, range.startOffset);
		const end = offsetOfPoint(container, range.endContainer, range.endOffset);
		// The note quotes the stored text the selection renders, which its anchor is located in and its store compares.
		const stored = storedRange(this.#alignment(container), { start, end });
		if (stored === null) {
			this.draft = null;
			return;
		}
		const layout = this.renderRoot.querySelector<HTMLElement>(".annotated-layout")?.getBoundingClientRect();
		const sr = range.getBoundingClientRect();
		this.draft = {
			exact: this.content.slice(stored.start, stored.end),
			prefix: this.content.slice(Math.max(0, stored.start - CONTEXT_CHARS), stored.start),
			suffix: this.content.slice(stored.end, stored.end + CONTEXT_CHARS),
			// Just below the selection's end, relative to the (position: relative) layout, so the affordance floats at it.
			top: sr.bottom - (layout?.top ?? 0),
			left: sr.left - (layout?.left ?? 0),
		};
	}

	/** Hand the drafted note to the host to write: this view shows a body and reports what the reader selected and
	 *  wrote; the host holds the individual (and its entity handle), so the write and the re-resolve are its to make. An
	 *  optimistic card + highlight show at once; the written note arrives as a fresh `annotations` (which clears the
	 *  placeholder), and a failed write drops it and opens the input again with the note in it. */
	private async createDraft(text: string): Promise<void> {
		const { draft, quoted } = this;
		if (!draft || !text.trim() || !this.sourceLabel || !this.annotate || quoted === null) return;
		this.#closeDraft();
		const placeholderId = `pending-${this.sourceId}-${draft.exact}-${text}`;
		const placeholder = noteAnnotation(placeholderId, {
			specificResourceId: "",
			exact: draft.exact,
			prefix: draft.prefix,
			suffix: draft.suffix,
			body: text,
			source: quoted.id,
			sourceDigest: quoted.digest,
		});
		this.pending = [...this.pending, placeholder];
		this.rootSelection()?.removeAllRanges();
		const res = await this.annotate({ exact: draft.exact, prefix: draft.prefix, suffix: draft.suffix, text, quoted });
		if (res.ok) return;
		this.pending = this.pending.filter((p) => p.id !== placeholderId);
		this.#reopen(draft, undefined, text);
	}

	/** Opens the input for `draft` again with `text` in it, where what the reader wrote wasn't written and the reader isn't writing
	 *  something else. */
	#reopen(draft: DraftSelection, draftCall: string | undefined, text: string): void {
		if (this.drafting) return;
		this.draft = draft;
		this.draftCall = draftCall;
		this.draftText = text;
		this.drafting = true;
	}

	/** Closes the input and lets go of the passage and of what was written in it. */
	#closeDraft(): void {
		this.drafting = false;
		this.draft = null;
		this.draftText = "";
	}

	private onDraftKeydown(e: KeyboardEvent): void {
		if (isEntered(e)) {
			const value = (e.target as HTMLInputElement).value;
			void (this.draftCall === undefined ? this.createDraft(value) : this.#callOnPassage(this.draftCall, value));
		} else if (e.key === "Escape") this.#closeDraft();
	}

	/** The passage the body shows selected, which holds the keyboard's focus until another passage is revealed. */
	#selected: HTMLElement | undefined = undefined;

	/** Lets go of the passage the body shows selected, returning its text to the content. */
	private unselect(): void {
		const mark = this.#selected;
		this.#selected = undefined;
		const parent = mark?.parentNode;
		if (mark === undefined || parent === null || parent === undefined) return;
		while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
		parent.removeChild(mark);
	}

	/** Selects the passage a quote names, scrolls it into view and gives it the keyboard's focus, so a reader who opened it from a
	 *  field reads and moves from it. A passage that crosses an element's bounds isn't wrapped: the document's selection selects it. */
	private revealQuote(link: TQuoteAnchor): void {
		const container = this.contentEl();
		if (!container) return;
		const offsets = this.#locator(container)(link);
		if (!offsets) return;
		const range = rangeForOffsets(container, offsets.start, offsets.end);
		if (!range) return;
		this.unselect();
		const mark = document.createElement("span");
		mark.className = QUOTE_SELECTED;
		mark.tabIndex = -1;
		mark.setAttribute(CONCERN_ATTRIBUTE.concern, SHU_CONCERNS["annotated-body-selected"]);
		try {
			range.surroundContents(mark);
		} catch {
			const selection = document.getSelection();
			selection?.removeAllRanges();
			selection?.addRange(range);
			if (range.startContainer.parentElement !== null) revealInDocument(range.startContainer.parentElement, PASSAGE_REVEAL);
			return;
		}
		this.#selected = mark;
		revealInDocument(mark, PASSAGE_REVEAL);
		mark.focus({ preventScroll: true });
	}

	render(): TemplateResult {
		const cards = this.show ? this.placedCards.filter(({ annotation }) => this.#kindVisible(annotation)) : [];
		// The rail (gutter) is reserved whenever the gutter is shown, with or without notes: the text column's width, and so its
		// wrapping, stay put as notes come and go. The authoring affordance is NOT in the rail: it floats over the content
		// at the selection (see renderAuthoring), so it appears in the same place whether or not the document has annotations.
		return html`
			<style>${ANNOTATED_BODY_STYLE}</style>
			${this.anchoredCount > 0 ? html`<span data-concern=${SHU_CONCERNS["annotation-highlight"]} hidden></span>` : html``}
			${this.renderKinds()}
			${callRefusalTpl(this.#call, SHU_CONCERNS["annotation-refusal"])}
			<div class="annotated-body-row">
			<div class="annotated-scroll"><div class="annotated-layout">
				<div class="annotated-content" data-concern=${SHU_CONCERNS["annotated-content"]}></div>
				${this.ready ? html`` : html`<div class="annotation-preparing" data-concern=${SHU_CONCERNS["annotation-preparing"]}>Preparing ${this.sourceLabel || "document"}…</div>`}
				${this.renderAuthoring()}
				${
					!this.show
						? html``
						: html`<div class="annotation-rail" data-concern=${SHU_CONCERNS["annotation-rail"]}>
					${cards.map(
						({ annotation: a, top }) => html`<div
							class="annotation-card ${this.selectedKey === annotationKey(a) ? "selected" : ""}" data-concern=${SHU_CONCERNS["annotation-card"]}
							data-note-id=${a.id}
							data-annotation-kind=${annotationKindKey(a)}
							style="top: ${Math.round(top)}px"
							@click=${() => this.selectCard(annotationKey(a))}
						>
							<button type="button" class="annotation-card-quote">“${a.exact}”</button>
							${this.#staleIds.has(annotationKey(a)) ? this.modifiedMark(a) : nothing}
							${this.#renderAnnotating(a)}
							${a.body ? html`<div class="annotation-card-body">${safeHTML(renderContentHtml(a.body, MEDIA_TYPE.markdown, refContext))}</div>` : html``}
							${cardAuthor(a)}
							${(a.links ?? []).map(
								(link) => html`<button
										type="button" class="annotation-card-link" data-concern=${SHU_CONCERNS["annotation-card-link"]}
										@click=${(e: Event) => {
											e.stopPropagation();
											this.revealQuote(link);
										}}
										>${SYMBOLS.leadsTo.glyph} “${link.exact}”</button
									>`,
							)}
						</div>`,
					)}
					</div>`
				}
				</div>
			${this.renderStale()}
			</div>
			${
				this.show && this.#scrollEl
					? html`<shu-scrollbar
						class="annotation-glyph-rail" data-concern=${SHU_CONCERNS["annotation-glyph-rail"]}
						.total=${this.#railTotal}
						.window=${this.#railWindow}
						.markers=${this.#railMarkers}
						.showPosition=${false}
					></shu-scrollbar>`
					: html``
			}
			</div>
			`;
	}

	private renderRecord(annotation: TAnnotationView): TemplateResult | typeof nothing {
		const { type, id, record } = annotation;
		const catalog = hasCatalog();
		if (catalog && classIriOf(type) === AS_NOTE) return nothing;
		const title = catalog ? instanceLabel(record, getRels(type), getTitledBy(type), id) : id;
		const entries: Record<string, string | string[]> = catalog ? extractFieldEntries(record, type) : {};
		const titles = catalog ? titleFields(type) : [];
		const fields = catalog ? getPropertyOrder(type).filter((field) => field !== getIdField(type) && !titles.includes(field) && entries[field] !== undefined) : [];
		return html`<div class="annotation-record">
			${recordRef({ persistedAs: type, id }, `${type} ${title}`)}
			${fields.length === 0 ? nothing : html`<dl>${fields.map((field) => html`<dt>${field}</dt><dd>${Array.isArray(entries[field]) ? entries[field].join(", ") : entries[field]}</dd>`)}</dl>`}
		</div>`;
	}

	private renderKinds(): TemplateResult | typeof nothing {
		const { kinds } = annotationListOf([...this.#holding, ...this.pending]);
		if (!this.show || kinds.length === 0) return nothing;
		return html`<fieldset class="annotation-kinds" data-concern=${SHU_CONCERNS["annotation-kinds"]}>
			<legend>Annotations</legend>
			${kinds.map(
				(kind) => html`<label><input
				type="checkbox"
				.checked=${this.#kindVisible(kind)}
				data-annotation-kind=${annotationKindKey(kind)}
				@change=${(event: Event) => {
					const key = annotationKindKey(kind);
					const hidden = this.state.hiddenKinds.filter((held) => held !== key);
					if (!(event.currentTarget as HTMLInputElement).checked) hidden.push(key);
					this.setState({ hiddenKinds: hidden });
				}}
			/>${kind.type} · ${kind.rel} (${kind.total})</label>`,
			)}
		</fieldset>`;
	}

	#kindVisible(kind: Pick<TAnnotationView, "type" | "rel">): boolean {
		return !this.state.hiddenKinds.includes(annotationKindKey(kind));
	}

	/** The notes on an earlier text of the Body whose quote the rendered text doesn't read, which the view lists beside the text. */
	@state() private accessor unplacedStale: TAnnotationView[] = [];

	/** The alignment of the rendered text with the stored text, kept while both read as they did. */
	#aligned: TTextAlignment | undefined = undefined;

	/** Returns the alignment of the text `container` renders with the stored text it renders. */
	#alignment(container: HTMLElement): TTextAlignment {
		const rendered = container.textContent;
		const held = this.#aligned;
		if (held !== undefined && held.stored === this.content && held.rendered === rendered) return held;
		this.#aligned = alignTexts(this.content, rendered);
		return this.#aligned;
	}

	/** Returns where the text `container` renders reads a quote: a quote of the stored text, placed on the rendered characters it
	 *  renders, or, for a quote of another form of the Body, the rendered text's own occurrence of it. */
	#locator(container: HTMLElement): (quote: TQuoteAnchor) => TTextRange | null {
		const alignment = this.#alignment(container);
		return (quote) => renderedQuote(alignment, quote) ?? locateQuoteOffsets(alignment.rendered, quote.exact, quote.prefix, quote.suffix);
	}

	/** The notes the view highlights: the current ones, the ones on an earlier text under their mark, and the ones the reader is writing. */
	#placed(): TAnnotationView[] {
		return [...this.#held.current, ...this.#held.stale, ...this.pending].filter((annotation) => this.#kindVisible(annotation));
	}

	/** The annotations that hold (`heldAnnotations`), as `willUpdate` reads them from `annotations`. */
	#holding: TAnnotationView[] = [];
	/** The notes of the Body the view shows, by their state, and the notes of the stale ones, as `willUpdate` splits them. */
	#held: TNotesIn = { current: [], stale: [] };
	#staleIds: ReadonlySet<string> = new Set();

	/** A note card's statement that the text was modified after the note quoted it, with its stale badge. */
	private modifiedMark(note: TAnnotationView): TemplateResult {
		return html`<div class="annotation-card-modified" data-concern=${SHU_CONCERNS["annotation-card-modified"]}>${this.staleBadge(note)} The text was modified after this note quoted it.</div>`;
	}

	/** The stale badge of `note`, which opens the note's anchor: the digest of the text the note quoted and the Body it quoted. */
	private staleBadge(note: TAnnotationView): TemplateResult {
		return stateBadgeTpl({
			badge: noteStaleBadge(note),
			concern: pageConcern("annotation-stale-badge", note.id),
			sentence: STALE_SENTENCE,
			about: { persistedAs: note.type, id: note.id },
		});
	}

	/** The notes that quote an earlier text of the Body whose quote the text doesn't read now, listed beside it with their mark and
	 *  their quote. */
	private renderStale(): TemplateResult | typeof nothing {
		const stale = this.unplacedStale.filter((annotation) => this.#kindVisible(annotation));
		if (!this.show || stale.length === 0) return nothing;
		return html`<section class="annotations-stale" data-concern=${SHU_CONCERNS["annotation-stale-notes"]}>
			<h4>Notes on an earlier text</h4>
			<ul>${stale.map(
				(a) =>
					html`<li data-concern=${SHU_CONCERNS["annotation-stale-note"]} data-note-id=${a.id}>${this.staleBadge(a)} “${a.exact}”${this.renderRecord(a)}${a.body ? html` ${a.body}` : nothing}</li>`,
			)}</ul>
		</section>`;
	}

	/** The authoring affordances, floating over the content at the selection: an "Annotate" button and a button for each call the record
	 *  offers on a selected passage, once a selection is offered, then the input the chosen one fills. Positioned at the selection's own
	 *  x/y (not in the rail), so they appear in the same place whether or not the document already has annotations. Present only when
	 *  the body holds its individual (sourceLabel). */
	private renderAuthoring(): TemplateResult {
		if (!this.draft || !this.sourceLabel || this.quoted === null) return html``;
		const pos = `top: ${Math.round(this.draft.top)}px; left: ${Math.round(this.draft.left)}px`;
		if (this.drafting) {
			const input = this.draftCall === undefined ? undefined : this.#passageCalls().find(([rel]) => rel === this.draftCall)?.[1].link.waypointFills?.input;
			return html`<div class="annotation-compose" data-concern=${SHU_CONCERNS["annotation-compose"]} style="${pos}">
				<input type="text" data-concern=${SHU_CONCERNS["annotation-compose-input"]} placeholder=${input === undefined ? "Add a note…" : `${input}…`} .value=${this.draftText} @keydown=${this.onDraftKeydown} @input=${(
					e: Event,
				) => {
					this.draftText = (e.target as HTMLInputElement).value;
				}} @blur=${() => {
					// What the reader wrote stays open where the focus moves away, and an empty input closes.
					if (this.draftText === "") this.drafting = false;
				}} />
			</div>`;
		}
		// A press on a control keeps the reader's selection, and the control acts on the click that follows, which Enter or Space also sends.
		const keepSelection = (e: Event) => e.preventDefault();
		const compose = (draftCall: string | undefined) => () => {
			this.draftText = "";
			this.draftCall = draftCall;
			this.drafting = true;
		};
		return html`<div class="annotation-affordances" style="${pos}">
			<button type="button" class="annotation-add" @mousedown=${keepSelection} @click=${compose(undefined)}>${SHU_SYMBOLS.add.glyph} Annotate</button>
			${this.#passageCalls().map(([rel, { summary, requires }]) => {
				const lacks = pageLacks(requires);
				return html`<button
					type="button" class="annotation-add" data-concern=${SHU_CONCERNS["annotation-passage-call"]}
					data-rel=${rel}
					title=${lacks === undefined ? summary : lockedStepTitle(summary, lacks)}
					?disabled=${this.#call.calling}
					@mousedown=${keepSelection}
					@click=${compose(rel)}
				>${(lacks === undefined ? SHU_SYMBOLS.add : SYMBOLS.locked).glyph} ${summary}</button>`;
			})}
		</div>`;
	}

	/** The calls the record offers on a passage a reader selects, by their rels: each that states what it does, as a control does, and
	 *  whose step the page holds, with the action it requires. */
	#passageCalls(): [string, TOfferedControl][] {
		const links = this.#record.value?.links;
		return Object.entries(links === undefined ? {} : links).flatMap(([rel, link]): [string, TOfferedControl][] => {
			const control = link.waypointFills?.selection === undefined ? undefined : controlOf(link);
			return control === undefined ? [] : [[rel, control]];
		});
	}

	/** Calls the record's call on a passage that `rel` names with the draft's passage and the value the reader wrote, then reads the
	 *  record's annotations again so what it wrote shows anchored. */
	async #callOnPassage(rel: string, value: string): Promise<void> {
		const { draft } = this;
		const call = this.#passageCalls().find(([held]) => held === rel);
		if (!draft || !value.trim() || call === undefined || this.#call.calling) return;
		this.#closeDraft();
		this.rootSelection()?.removeAllRanges();
		await this.#follow(call[1].link, value, draft.exact);
		if (this.#call.refusal !== undefined) this.#reopen(draft, rel, value);
	}

	/** Follows `link` with its one open input taking `value`, and its selection taking `selected` where it takes one, then reads the
	 *  record's annotations again. A refusal shows until the next call. */
	async #follow(link: TCallLink, value: string, selected?: string): Promise<void> {
		const step = findStep(link.method);
		if (step === undefined || this.#call.calling) return;
		await this.#call.call(link.method, filledCall(step, link, value, `<shu-annotated-body> calls ${link.method}, which`, selected), pageConcern("annotation-refusal"));
	}

	/** What a card shows of the record of an annotation: a tagging's chip, or the record's type, title and fields. */
	#renderAnnotating(annotation: TAnnotationView): TemplateResult | typeof nothing {
		const concept = taggedConcept(annotation);
		return concept === undefined ? this.renderRecord(annotation) : this.#tagChip(annotation, concept);
	}

	/** A tagging's chip: its concept, which opens the Concept, and the control that opens the recall the tagging's read offers. The recall
	 *  takes the reason a reader states in its form: it removes the reader's own tagging, and states when another reader's stopped holding
	 *  with the correction that states why. The form shows the refusal of a recall refused. A tagging whose read doesn't offer a recall
	 *  shows its concept alone. */
	#tagChip(tagging: TAnnotationView, concept: string): TemplateResult {
		const link = callsAmongLinksOf(tagging.record)[RECORD_REL.recall];
		const recall = link === undefined ? undefined : controlOf(link);
		const lacks = recall === undefined ? undefined : pageLacks(recall.requires);
		const open = recall !== undefined && this.recalling === tagging.id;
		return html`<div class="annotation-tag" data-concern=${SHU_CONCERNS["annotation-tag"]}>
			${recordRef({ persistedAs: CONCEPT_LABEL, id: concept }, concept)}
			${
				recall === undefined
					? nothing
					: iconToggle({
							concern: pageConcern("annotation-tag-recall"),
							symbol: lacks === undefined ? SYMBOLS.revoked : SYMBOLS.locked,
							title: lacks === undefined ? recall.summary : lockedStepTitle(recall.summary, lacks),
							expanded: open,
							press: (e) => {
								e.stopPropagation();
								this.recalling = open ? undefined : tagging.id;
							},
						})
			}
		</div>
		${recall !== undefined && open ? this.#recallForm(recall) : nothing}`;
	}

	/** The form of the recall `recall` names, whose one open input, the reason, a reader states in place. A recall that returns closes
	 *  the form and reads the record's annotations again, so a tagging that stopped holding isn't shown. */
	#recallForm({ link, summary }: TOfferedControl): TemplateResult {
		const step = findStep(link.method);
		const inline = step !== undefined && openInputsOf(step, link).length === 1;
		return html`<shu-step-caller
			step=${link.method}
			params=${JSON.stringify(link.params === undefined ? {} : link.params)}
			?inline=${inline}
			verb=${summary}
			.fills=${link.waypointFills}
			@step-success=${() => {
				this.recalling = undefined;
				void refreshAnnotations(this.sourceLabel, this.sourceId);
			}}
			@step-cancel=${() => {
				this.recalling = undefined;
			}}
		></shu-step-caller>`;
	}
}

/** The flat offset (over a container's textContent) of a DOM point (node + offset): the inverse of rangeForOffsets,
 *  used to turn a live selection's boundaries into the offsets from which a TextQuoteSelector's prefix/suffix are sliced. */
function offsetOfPoint(container: HTMLElement, node: Node, offset: number): number {
	const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
	let pos = 0;
	for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
		if (n === node) return pos + offset;
		pos += n.data.length;
	}
	// A non-text point (element boundary): count text up to it via a range from the container start.
	const r = document.createRange();
	r.setStart(container, 0);
	r.setEnd(node, offset);
	return r.toString().length;
}

/** Map flat text offsets (over a container's textContent) to a DOM Range, walking text nodes to find the boundaries. */
function rangeForOffsets(container: HTMLElement, start: number, end: number): Range | null {
	const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
	let pos = 0;
	let startNode: Text | null = null;
	let startOffset = 0;
	let endNode: Text | null = null;
	let endOffset = 0;
	for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
		const len = node.data.length;
		if (!startNode && pos + len > start) {
			startNode = node;
			startOffset = start - pos;
		}
		if (pos + len >= end) {
			endNode = node;
			endOffset = end - pos;
			break;
		}
		pos += len;
	}
	if (!startNode || !endNode) return null;
	const range = document.createRange();
	range.setStart(startNode, startOffset);
	range.setEnd(endNode, endOffset);
	return range;
}

defineElement(SHU_TAG.ANNOTATED_BODY, ShuAnnotatedBody);
