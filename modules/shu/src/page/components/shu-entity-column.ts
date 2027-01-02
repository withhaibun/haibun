/**
 * <shu-entity-column>: Displays a single individual with edges.
 * Fetches individual+edges via RPC on open. Renders once per navigation.
 * HATEOAS rel-based links, each addressing the pane it opens. Fully type-agnostic, driven by schema metadata.
 */
import { instructed } from "@haibun/core/lib/domains/refusal-terms.js";
import type { AccessQueryLevel } from "@haibun/core/lib/domains/access-levels.js";
import { settingsAreaCss, settingsAreaTpl } from "./settings-area.js";
import "./shu-field.js";
import { taskStatesOfReadTpl } from "./task-states-mark.js";
import type { TTaskStatesOfRead } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import { labelledAs } from "./accessible-attributes.js";
import { edgePathKey, pageConcern, SHU_CONCERNS, type TPageConcern } from "../../domains/concern-targets.js";
import { html, css, unsafeCSS, nothing, type PropertyValues, type TemplateResult } from "lit";
import { state } from "lit/decorators.js";
import { callsAmongLinksOf } from "../derivations/card-model.js";
import { provideRecord } from "../controllers/record-context.js";
import { jsonTpl, literalWithJson, RECORD_JSON } from "./json-disclosure.js";
import { jsonCarried, RecordsSchema, isRecord } from "@haibun/core/lib/domains/json-text.js";
import { segmentedGroup } from "./segmented-group.js";
import { disclosure, iconToggle, listWith, shuBaseStyles, SHU_METADATA_CSS, SHU_PANE_HEIGHT_CSS } from "./styles.js";
import { SHOW_CONTROLS_FIELD, ShuElement, type TColumnAction, type TLinkedData } from "./shu-element.js";
import { BODY_FRAME_TITLE, OPEN_THREAD_LABEL, SHU_EVENT, SHU_TAG, TIME_SYNC_CLASS } from "../../domains/elements.js";
import { defineElement, loadedOnFirstUse } from "../controllers/element-controller.js";
import { MarkdownRendererController } from "../controllers/markdown-renderer-controller.js";
import {
	AnnotationListSchema,
	DOMAIN_ANNOTATIONS,
	LinkRelations,
	REL_PRESENTATION,
	SEQ_PATH_LABEL,
	getRelPresentation,
	isReplyEdge,
	isSubPropertyOf,
	PROVENANCE_RELS,
	WRITING_ACTIVITY_RELS,
	statedLevel,
	type TAnchorSource,
	type TAnnotationView,
	type TPart,
	type TQuoteAnchor,
} from "@haibun/core/lib/domains/resources.js";
import { EntityColumnSchema, type TQuestionAgain } from "../../domains/schemas.js";
import { anIndividual, type TContextPattern } from "@haibun/core/lib/conversation/domains/context-patterns.js";
import { EntityController } from "../controllers/entity-controller.js";
import { unread, type TEntityResult, type TEntityView, type TAnnotationDraft } from "../domains/entity.js";
import type { TRecordFrame } from "@haibun/core/lib/records/domains/axioms.js";
import { elementIdOf, fragmentReads, isFragment, pageOfPassage, pdfPage, type TFragment } from "@haibun/core/lib/domains/media-fragments.js";
import { catalog, fileCallOf, refContext } from "../controllers/catalog-controller.js";
import { formatInstant, isDateValue, readerZone } from "../derivations/time-format.js";
import { propertyVocabulary } from "../../derivations/ontology-projection.js";
import { linkTpl, revealNamedElement, openRef, refHref } from "./ref-navigation.js";
import { addressWithoutTypeRefusal, paneHref } from "../derivations/pane-kinds.js";
import { passageTpl } from "./passage-link.js";
import { ANCHOR_STATE } from "@haibun/core/lib/domains/quote-anchor.js";
import { individualRemedy, REF_DENOTES, type TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { pageAddress } from "../controllers/route-controller.js";
import { counted, RECORD_REL, statedTotal, type TCallLink, type TCounted } from "@haibun/core/lib/domains/hypermedia.js";
import { isJsonMedia, MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { HYPERMEDIA, productData } from "@haibun/core/lib/domains/protocol.js";
import { ClockController } from "../controllers/clock-controller.js";
import { TimelineViewController } from "../controllers/timeline-view-controller.js";
import { appAccessLevel } from "../controllers/view-query-controller.js";
import { contextOfType } from "../graph/controllers/context-controller.js";
import { readOutcome, recordClaimsRead, recordEvidenceRead } from "../controllers/read-controller.js";
import { OfferedSteps } from "../controllers/pane-access-controller.js";
import type { TDraftedText } from "../drafts/domains/draft-session.js";
import { FollowedReadController } from "../controllers/followed-read-controller.js";
import { TargetCountsController } from "../controllers/target-counts-controller.js";
import { linkTextOf } from "../controllers/record-titles-controller.js";
import { LEVEL_AND_WINDOW } from "../controllers/selection-controller.js";
import { countAt, statusExpression } from "../derivations/target-counts.js";
import type { TEvidence, TRecordClaim } from "../domains/claims.js";
import { correctionBadgeTpl, modelDerivedBadgeTpl, stateBadgeTpl } from "./state-badge.js";
import { assumedBadge, claimBadge, revokedBadge } from "../derivations/state-badge.js";
import type { TCorrectionRead, TModelDerivation, TStaleness } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import { BODY_READING_STYLE } from "../derivations/markdown.js";
import { fieldRef, fileRef, nameTpl, recordRef, statementRef, typeRef } from "./shu-ref.js";
import { markdownTpl } from "./shu-markdown.js";
import { incomingGroupKey, IncomingGroupsController } from "../controllers/incoming-groups-controller.js";
import type { TCardModel, TIncomingGroup } from "../derivations/card-model.js";
import { openedByCard } from "./shu-record-card.js";
import { recordLevel } from "@haibun/core/lib/quad-types.js";
import { phraseTpl } from "./phrase.js";
import { deploymentHasSharedCaches } from "../controllers/hydration-controller.js";
import { readByEveryone, recordAccessTpl, SHARED_CACHES_KEEP, SHARED_CACHES_KEEP_NONE } from "./shu-access-level.js";
import { readersLinkTpl } from "./authority-link.js";
import { bodyFrameSource } from "../derivations/body-frame.js";
import { idOf, linkedTitleOf, recordOf, isVisibleKey, extractFieldEntries, extractBodyLiterals, governanceFields } from "../controllers/record-controller.js";
import { persistedTypeOf } from "@haibun/core/lib/records/derivations/concern-type.js";
import { isReferenceEdge, isReferenceList, referenceOf } from "../derivations/record-fields.js";
import { preferredReading, readingsOf, type TReading } from "@haibun/core/lib/records/derivations/bodies.js";
import type { TCallOutcome, TWritten } from "../pipelines/call-step.js";
import { readPageAgain, refusedRead, refusalAmong, type TPageRefusal } from "../domains/refusal.js";
import { loadRefusalTpl, readEarlierTpl, refusalTpl } from "./load-renders.js";
import { SCOPE_NOTICE, scopeNoticeTpl, type TNoticeControl } from "./shu-scope-notice.js";
import { WINDOW_BY } from "@haibun/core/lib/records/domains/time-window.js";
import { includeInWindow, pageWindowSaid, pageWindowStated, selectWindow, openWindowSetting } from "../controllers/page-window-controller.js";
import { WindowMembershipController } from "../controllers/window-membership-controller.js";
import { placedAt } from "../derivations/page-window.js";
import { referenceTpl } from "./reference-statement.js";
import { referenceCauseOf, unheldTargets } from "../derivations/reference.js";
import { recordKey } from "@haibun/core/lib/records/domains/unit.js";
import { REMEDY } from "@haibun/core/lib/rpc-wire.js";
import { remedyCallForm } from "./offered-call.js";
import { pairingForRefusalTpl } from "./pairing-link.js";
import { unaddressedRecord } from "../controllers/pane-controller.js";
import { waitingTpl } from "./empty-state.js";
import { conversations, recordSteps } from "../controllers/registry-controller.js";
import { questionAgainOf } from "../derivations/cell-again.js";
import type { TForksText } from "../drafts/pipelines/draft-records.js";
import { staleCellTpl } from "./shu-cell-again.js";
import { RECORD_CHANGES_CSS, recordChangesTpl } from "./record-changes.js";
import { changedRecords, changesOf } from "../derivations/record-changes.js";
import { normalizeStepKey } from "../derivations/steps.js";
import type { ShuRecordSteps } from "./shu-record-steps.js";
import "./shu-record-steps.js";
import { curieOf, referencedIds, type TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { RDF_TYPE_TERM } from "@haibun/core/lib/domains/vocabularies.js";
import { safeHTML } from "../derivations/safe-html.js";

type VertexData = Record<string, unknown>;
type EdgeData = { type: string; target: VertexData; direction?: "out" | "in" };

/** The label of the control that picks which reading of a record's body shows. */
const READING_LABEL = "Readings";
/** The inline annotated body and its annotator, loaded at the first body a reader reads with its annotations inline. The
 *  element upgrades once its module loads, with the properties the column set on it. A single-file bundle holds the
 *  module, and reads it without a fetch. */
const annotatedBody = loadedOnFirstUse(() => import("./shu-annotated-body.js").then(() => undefined));
/** The editor of a record's text, loaded where a person first edits one. */
const textEditor = loadedOnFirstUse(() => import("../drafts/components/shu-text-editor.js").then(() => undefined));
/** The control that opens the editor of a text, and what it does. */
export const EDIT_TEXT_LABEL = "Edit";
const EDIT_TEXT_TITLE = "Edit this text with everyone else who is editing it";

/** The frame of a Class or Property record: its axioms in DL notation, one to a line, and then its Manchester syntax. A record of
 *  another type doesn't state a frame. */
const frameTpl = (frame: TRecordFrame | undefined): TemplateResult | typeof nothing =>
	frame === undefined ? nothing : html`<pre data-concern=${SHU_CONCERNS["entity-frame"]}>${[...frame.lines, "", frame.manchester].join("\n")}</pre>`;

/** What a view shows of a value: a template, or text. */
type TShown = TemplateResult | string;

/** What sets off each item of a list after the first. */
const LIST_SEPARATOR = ", ";

/** `items` in their order, each after the first set off by `separator`. */
const listed = (items: readonly TShown[], separator: string): TemplateResult[] => items.map((item, at) => html`${at === 0 ? nothing : separator}${item}`);

/** The `data-copy` key of the record's body. A field's key is its name. */
const BODY_COPY_KEY = "@body";
/** Returns the text a field's value copies as: a list's items joined, else the value as text. */
const copyTextOf = (value: unknown): string => {
	if (Array.isArray(value)) return value.map(copyTextOf).join(LIST_SEPARATOR);
	return referenceOf(value)?.text ?? (value === null || value === undefined ? "" : String(value));
};

/** The key of the details' disclosure of the vocabulary of the record's fields, which its open state persists under. */
const VOCABULARY_KEY = "record-vocabulary";

/** What a record's header names the time it was published. */
const PUBLISHED_LABEL = "Date";

/** Where a reason's first statement ends, before the detail that supports it: a parenthesis, or a stop, colon or semicolon. */
const REASON_DETAIL = /\s\(|[.:;]\s/;

/** How many targets a reference group shows before the rest collapse behind a summary naming how many. */
const TARGETS_FOLD_AT = 4;

/** A reference group's rendered targets: the first `TARGETS_FOLD_AT`, and the rest behind a disclosure naming how many. */
export function foldedTargets(targets: readonly TShown[], more: (content: TemplateResult, count: number) => TemplateResult): TemplateResult {
	if (targets.length <= TARGETS_FOLD_AT) return html`${listed(targets, LIST_SEPARATOR)}`;
	const rest = targets.slice(TARGETS_FOLD_AT);
	return html`${listed(targets.slice(0, TARGETS_FOLD_AT), LIST_SEPARATOR)}${more(html`${listed(rest, LIST_SEPARATOR)}`, rest.length)}`;
}

/** The refusal of products of `domain` about the column's record, where the column holds no presenter for that domain. */
export const noPresenterRefusal = (domain: string): string =>
	`<shu-entity-column> can't show products of the domain ${domain} about its record: it has no presenter for that domain`;

/** The remedy of products that list a body without its text, and state no record to read it from. */
export const READ_WITH_TEXT = instructed("read the body by a step that returns its text");

/** The statement of a record whose copy lists a body in `media` and doesn't hold its text, as a graph view's sample of the record doesn't. */
export const bodyWithoutTextRefusal = (media: string): string => `this copy of the record doesn't hold the text of its ${media} body`;

/** The control that shows `more` further records of a group. */
export const showMoreSaid = (more: number): string => `Show ${more} more`;
/** Names a card by its record, so a column tells which of its cards is selected. */
const cardKey = ({ address: { persistedAs, id } }: Pick<TCardModel, "address">): string => curieOf({ label: persistedAs, id });

export class ShuEntityColumn extends ShuElement<typeof EntityColumnSchema> {
	static attributeFields = SHOW_CONTROLS_FIELD;
	/** The instant the column shows. A record after it dims. */
	// A move of the cursor renders the column again, since whether the record is after the cursor is part of its render.
	readonly #timeline = new TimelineViewController(this, { onMove: () => this.requestUpdate() });
	static styles = [
		shuBaseStyles,
		RECORD_CHANGES_CSS,
		// A statement about where the view came from, not a control: it doesn't have a border, background or radius, which read as
		// a button.
		// The view-settings surface shows only while the view's `showControls` holds, as the document column's does.
		// A record's header reads as a message's: its title, then a grid of who it is from and to and when.
		// A reference group collapsed the same way: the first few targets stay visible, and the rest open on demand.
		// Provenance mark (from the served @context): a standard/consumer vocabulary shows its prefix; haibun's own reads faint.
		// Locally-rendered (black-on-white) bodies invert in dark themes so they read natively; a text/html body is the original
		// document with its own colours and never inverts (see renderContentIframe).
		css`
		:host { ${unsafeCSS(SHU_PANE_HEIGHT_CSS)} padding: var(--shu-space-3) var(--shu-space-4); }
		/* The record's sections keep their content's height and the column scrolls, so a body longer than the column is never squeezed
		   under the sections after it; the content area grows to the column's height, which a framed body fills. */
		.entity-content { display: flex; flex-direction: column; flex: 1 0 auto; }
		.entity-content > * { flex-shrink: 0; }
		.entity-header { padding: var(--shu-space-2) 0; }
		.entity-title { margin: var(--shu-space-1) 0 var(--shu-space-2); font-size: var(--shu-font-lg); font-weight: 600; line-height: 1.3; overflow-wrap: anywhere; }
		.entity-title-row { display: flex; align-items: baseline; gap: var(--shu-space-2); }
		.entity-title-row .entity-title { flex: 1; }
		.entity-heading { margin: 0 0 var(--shu-space-2); font-size: var(--shu-font-sm); }
		.entity-heading dt::first-letter { text-transform: uppercase; }
		.record-details { padding-bottom: var(--shu-space-2); margin-bottom: var(--shu-space-2); border-bottom: var(--shu-border-w) solid var(--shu-border); }
		.entity-from-store { align-self: flex-start; margin-bottom: var(--shu-space-1); ${unsafeCSS(SHU_METADATA_CSS)} }
		.body-reading { padding: var(--shu-space-3); color: var(--shu-fg-muted); font-style: italic; }
		.entity-type { font-weight: 600; color: var(--shu-accent); font-size: var(--shu-font-sm); margin-right: var(--shu-space-4); }
		.entity-id { color: var(--shu-fg-muted); word-break: break-all; }
		.entity-summary { display: flex; flex-wrap: wrap; gap: var(--shu-space-1) var(--shu-space-5); padding: var(--shu-space-1) 0 var(--shu-space-2); ${unsafeCSS(SHU_METADATA_CSS)} }
		.summary-field:first-child { font-weight: 500; }
		.references { padding: var(--shu-space-2) 0; margin: var(--shu-space-1) 0; }
		.ref-links { display: flex; flex-wrap: wrap; gap: var(--shu-space-4); }
		.ref-group, .role-row { padding: var(--shu-space-1) 0; display: flex; flex-wrap: wrap; gap: var(--shu-space-2); align-items: baseline; }
		.ref-type { color: var(--shu-fg-faded); font-size: var(--shu-font-sm); min-width: calc(6 * var(--shu-space-5)); }
		.roles-explanation { padding: var(--shu-space-2) 0; margin: var(--shu-space-1) 0; border-bottom: var(--shu-border-w) solid var(--shu-border); }
		.roles-explanation .section-label { display: block; ${unsafeCSS(SHU_METADATA_CSS)} margin-bottom: var(--shu-space-1); }
		.role-phrase { color: var(--shu-fg-muted); min-width: calc(6 * var(--shu-space-6)); }
		.ref-count { color: var(--shu-fg-faded); }
		${unsafeCSS(settingsAreaCss())}
		.settings-area { margin-inline: 0; }
		:host(:not([data-show-controls])) .settings-area { display: none; }
		.content-toolbar { display: flex; gap: var(--shu-space-2); padding: var(--shu-space-1) 0; align-items: center; }
		.hidden { display: none; }
		.detail-table { width: 100%; border-collapse: collapse; }
		.detail-table td { padding: var(--shu-space-1) var(--shu-space-2); vertical-align: top; overflow-wrap: anywhere; }
		.fields-table { margin: var(--shu-space-1) 0 var(--shu-space-2); }
		.field-json { margin: 0; padding: var(--shu-space-2); background: var(--shu-bg-soft); border-radius: var(--shu-radius); font-size: var(--shu-font-sm); white-space: pre-wrap; word-break: break-word; overflow-x: auto; }
		.literal-body { margin: var(--shu-space-2) 0 0; padding: var(--shu-space-2); background: var(--shu-bg-soft); border-radius: var(--shu-radius); white-space: pre-wrap; word-break: break-word; overflow-x: auto; }
		.relation-cell { width: calc(5 * var(--shu-space-6)); }
		.vocab { font-size: var(--shu-font-xs); padding: 0 var(--shu-space-1); border-radius: var(--shu-radius); }
		.vocab-standard { color: var(--shu-accent); background: var(--shu-accent-soft); }
		.vocab-haibun { color: var(--shu-fg-faded); }
		.body-container { display: flex; flex-direction: column; }
		/* A framed body doesn't state its height, so it takes the rest of the column. A body the page draws keeps its text's height, so what follows it is beside it. */
		.body-container:has(> .body-iframe) { flex: 1; min-height: var(--shu-body-min-h); }
		.body-iframe { flex: 1; width: 100%; min-height: 0; border: none; background: var(--shu-document-bg); }
		.body-content { ${unsafeCSS(BODY_READING_STYLE)} overflow-wrap: anywhere; }
		/* U-DECISION: an inverted body takes the surface whose inversion is the theme's own, so a dark theme shows it on --shu-bg rather
		   than on the black that an inverted white surface becomes. An original HTML document keeps its white surface. */
		`,
	];
	static persistFields = ["showAnnotations", "showControls", "openDisclosures"] as const;

	protected override get persistKey(): string | null {
		const address = this.#address;
		return address === undefined ? null : JSON.stringify([address.persistedAs, address.id]);
	}

	private vertex: VertexData | null = null;
	/** The record the column shows, which the controls inside it read. */
	readonly #record = provideRecord(this);
	/** The record `#record` last provided, so a render that shows the same record doesn't provide it again. */
	#providedFrom: { vertex: VertexData | null; persistedAs: string | undefined; individualId: string | undefined } | undefined = undefined;
	/** The body text the column shows, which a copy of the body takes. */
	#copiedBody = "";

	/** A copy of a field takes its value as text, and a copy of the body takes the body's text. */
	override copyOf(key: string): string {
		return key === BODY_COPY_KEY ? this.#copiedBody : copyTextOf(this.vertex?.[key]);
	}
	private edges: EdgeData[] = [];
	private incomingCount: TCounted = counted(0);
	/** The record's staleness to the reader, undefined until a read of the record returns. */
	#stale: TStaleness | undefined = undefined;
	/** The record's held correction to the reader, undefined until a read of the record returns. */
	#corrected: TCorrectionRead | undefined = undefined;
	/** Whether a model took part in the record, as its read states it. */
	#modelDerived: TModelDerivation | undefined = undefined;
	/** The record's task states as its read states them, or undefined before the read. */
	#taskStates: TTaskStatesOfRead | undefined = undefined;
	private predicateLinkCount = 0;
	/** Annotations anchored in the open individual's body, projected from the entity view; empty until resolved. */
	private annotationsList: TAnnotationView[] = [];
	/** A passage to reveal once the body renders, set by a Text Fragment reference into this individual. */
	private revealTarget: TQuoteAnchor | null = null;
	/** A part of the individual's media a reference names, as a PDF's page, at which a file the individual offers opens. */
	private fragment: TFragment | null = null;
	/** The id of the element of the body a reference names, such as a heading's anchor, which the view scrolls to once the body shows it. */
	private revealElement: string | undefined = undefined;
	/** The reading a reader switched to, by its key. A record that does not list it shows its preferred reading. */
	private chosenReading: string | null = null;
	/** The Body whose text the person edits. */
	@state() private accessor editedBody: string | undefined;
	/** Full augmented products from getIndividualWithEdges (individual + edges + incomingCount + `_type/_summary/_description/_links/_seqPath`). Retained for the `<script type="application/ld+json">` block in render so an agent reading the page sees the same hypermedia, and returned on demand by `summarizeForContext`. */
	private products: Record<string, unknown> | null = null;

	/** The open record's products, the linked data the page embeds, with the text of each body its unit embeds. Null while
	 *  the products are read. */
	summarizeForContext(): TLinkedData | null {
		return this.#augmentedProducts();
	}

	/** The record the column opens, once its products are read. */
	override presents(): readonly TRecordName[] {
		const address = this.#address;
		return this.products === null || address === undefined ? [] : [{ label: address.persistedAs, id: address.id }];
	}

	/** The address of the record the column is set to show, or undefined where it shows the products of a step that don't state a record. */
	get #address(): TIndividualAddress | undefined {
		const { persistedAs, individualId } = this.state;
		return persistedAs === undefined || individualId === undefined ? undefined : { persistedAs, id: individualId };
	}

	/** The level the record the column shows was read at, or undefined where it shows what a call returned. */
	#readAt: AccessQueryLevel | undefined = undefined;

	override get summaryLevel(): AccessQueryLevel {
		return this.#readAt ?? super.summaryLevel;
	}

	override subjectRecord(): Readonly<Record<string, unknown>> | undefined {
		return this.vertex ?? undefined;
	}

	#augmentedProducts(): Record<string, unknown> | null {
		if (this.products === null) return null;
		const address = this.#address;
		if (address === undefined) return this.products;
		const steps = recordSteps(address.persistedAs, address.id, this.vertex?._links as Record<string, TCallLink> | undefined);
		if (steps.length === 0) return this.products;
		const existingLinks = (this.products._links as Record<string, unknown> | undefined) ?? {};
		const mergedLinks: Record<string, unknown> = { ...existingLinks };
		for (const step of steps) {
			const key = step.rel ?? normalizeStepKey(step.method);
			if (mergedLinks[key] === undefined) {
				mergedLinks[key] = step;
			}
		}
		return { ...this.products, _links: mergedLinks };
	}
	/** The one data path for this individual: its entity, the annotations anchored in it, and how it resolved (live /
	 *  cache / offline), kept fresh over SSE. The column never fetches / falls back / reloads annotations itself. */
	private readonly entity = new EntityController(this, (view) => this.applyView(view));

	constructor() {
		super(EntityColumnSchema, { loading: false, showAnnotations: true, annotateMode: false, showControls: false, openDisclosures: [] });
	}

	/** Whether the record's valid time is after the instant this column shows, so it renders dimmed (CA4D11). A record
	 *  that doesn't state a valid time isn't after it. */
	#isFuture(): boolean {
		if (this.vertex === null) return false;
		const at = recordOf(this.vertex, this.state.persistedAs).madeAt;
		return at !== null && this.#timeline.isFuture(at);
	}

	/** Render arbitrary products as an individual view without RPC fetch. Releases the entity handle: these products are
	 *  the view now, so a live change to the individual last opened here must not replace them. */
	openProducts(products: Record<string, unknown>): void {
		this.entity.release();
		this.#readAt = undefined;
		this.#refusal = undefined;
		this.#missed = undefined;
		const { [HYPERMEDIA.UNDO]: _undo, ...data } = productData(products);
		const label = persistedTypeOf(data) ?? persistedTypeOf({ "@type": products[HYPERMEDIA.TYPE] });
		this.vertex = data;
		this.edges = [];
		this.#frame = undefined;
		this.incomingCount = counted(0);
		this.#stale = undefined;
		this.products = products;
		this.annotationsList = [];
		this.setState({ individualId: recordOf(data, label).statedId, persistedAs: label, loading: false, fromStore: undefined });
		this.#statedError = this.statedError();
		void this.#servedContext.follow(label);
		void this.#claimsRead.follow(undefined);
		void this.#incoming.follow(undefined);
		void this.#membership.follow(undefined);
	}

	/** Write a note the reader authored in the body, and re-resolve so it reads back anchored. The body reports what was
	 *  selected and written; the individual (and the entity handle that reaches it) is the column's, so the write is too. */
	private readonly annotateDraft = (draft: TAnnotationDraft): Promise<TWritten> => this.entity.annotate(draft);

	/** The frame that states a Class or Property record, as the axioms pane shows it; undefined for a record of another type. */
	#frame: TRecordFrame | undefined;

	/** Why the record wasn't read, where its read was refused. The entity handle makes the read, which every view of the record shares, so no
	 *  `LoadController` of this column's holds it. */
	#refusal: TPageRefusal | undefined = undefined;
	/** Why the record wasn't read again, where the column still shows what an earlier read returned. */
	#missed: TPageRefusal | undefined = undefined;

	/** Project the entity handle's view onto the render fields: the entity (applied for the field table/roles/body), the
	 *  annotations anchored in it, and the read's status and provenance the render branches read. */
	private applyView(view: TEntityView): void {
		if (view.entity) this.applyEntity(view.entity);
		this.#readAt = view.readAt;
		this.annotationsList = view.annotations;
		const refusal = view.refusal === undefined ? undefined : refusedRead(view.refusal, () => void this.#readAgain());
		[this.#refusal, this.#missed] = view.entity === undefined ? [refusal, undefined] : [undefined, refusal];
		this.setState({ loading: unread(view), fromStore: view.provenance === "cache" || view.provenance === "offline" ? view.provenance : undefined });
	}

	/** The claims the reasoner made about the record the column shows, and the passages the record cites as evidence of its values. One whose read is
	 *  refused leaves the other shown. */
	readonly #claimsRead = new FollowedReadController<TRecordName, [claims: TCallOutcome<TRecordClaim[]>, evidence: TCallOutcome<TEvidence[]>]>(
		this,
		async ({ label, id }) => ({ ok: true, value: await Promise.all([recordClaimsRead(label, id), recordEvidenceRead(label, this.edges)]) }),
		() => this.pane?.requestUpdate(),
	);
	get #claims(): readonly TRecordClaim[] {
		const claims = this.#claimsRead.page?.[0];
		return claims?.ok === true ? claims.value : [];
	}
	get #evidence(): readonly TEvidence[] {
		const evidence = this.#claimsRead.page?.[1];
		return evidence?.ok === true ? evidence.value : [];
	}
	/** Why the claims or the passages weren't read, where a read of them was refused. */
	get #claimsRefusal(): TPageRefusal | undefined {
		return refusalAmong(this.#claimsRead.page ?? [], () => void this.#claimsRead.refresh());
	}
	/** The claims the fields shown don't carry as their status: those of the whole record, and of a field the column doesn't show. Set as
	 *  each render lays out the fields. */
	#unplaced: readonly TRecordClaim[] = [];

	/** The counts by status of the records of each type a ticker's record names in its target collection, which follow the records as
	 *  the event stream reports them. */
	readonly #targets = new TargetCountsController(this, LEVEL_AND_WINDOW);

	/** The records that reach the record the column shows, in a group for each relation that points at its type. */
	readonly #incoming = new IncomingGroupsController(this);

	/** Whether the page's window of time holds the record the column shows, undefined until it is read. */
	readonly #membership = new WindowMembershipController(this);

	/** The notice that the page's window doesn't hold the record, which stays readable since the reader opened it by name, with what shows a window that does. */
	#outsideTpl(): TemplateResult | typeof nothing {
		const stated = pageWindowStated();
		if (stated === undefined || this.vertex === null) return nothing;
		if (this.#membership.page !== false) return loadRefusalTpl(this.#membership);
		const time = stated.by === WINDOW_BY.written ? placedAt(this.vertex, catalog().type(this.state.persistedAs)?.validTimeField, stated.basis) : undefined;
		const controls: TNoticeControl[] = [
			...(stated.at === null ? [] : [{ does: "now" as const, press: () => selectWindow({ at: null }) }]),
			...(time === undefined ? [{ does: "change" as const, press: openWindowSetting }] : [{ does: "include" as const, press: () => includeInWindow(time) }]),
		];
		return scopeNoticeTpl(SCOPE_NOTICE.outside, html`This record is outside the window of time the page shows: ${pageWindowSaid()?.said}.`, controls);
	}

	/** Returns the types the open record names in the edge field its type maps to `targetCollection`, or an empty list where its type
	 *  doesn't map one, as a record other than a ticker's doesn't. */
	private targetTypes(persistedAs: string): string[] {
		const field = catalog().type(persistedAs)?.edgeOf(LinkRelations.TARGET_COLLECTION.rel);
		const held = field === undefined ? undefined : this.vertex?.[field];
		return Array.isArray(held) ? held.filter((type): type is string => typeof type === "string") : [];
	}

	/** Apply one entity result (from the shared store or a fresh fetch) to the render fields. */
	private applyEntity(result: TEntityResult): void {
		this.vertex = result.vertex;
		this.edges = result.edges as EdgeData[];
		this.#frame = result.frame;
		this.incomingCount = result.incomingCount;
		this.#stale = result.stale;
		this.#corrected = result.corrected;
		this.#modelDerived = result.modelDerived;
		this.#taskStates = result.taskStates;
		this.products = result;
		this.#statedError = this.statedError();
		// The pane is titled by the record's title once the record is read, rather than by its id.
		this.titlePane(() => this.recordTitle());
		const address = this.#address;
		if (address === undefined) return;
		const { persistedAs, id } = address;
		void this.#claimsRead.follow({ label: persistedAs, id }, result);
		void this.#servedContext.follow(persistedAs);
		void this.#membership.follow({ label: persistedAs, id }, result);
		this.#targets.follow(this.targetTypes(persistedAs));
		void this.#incoming.follow(result.incomingCount.total > 0 ? { label: persistedAs, id } : undefined, result);
	}

	/** The reason the open record states for its failure, as a refused verification does, shown first as the page shows a
	 *  refusal: its first statement, with the control that opens why the step that wrote the record was refused. The whole
	 *  reason reads in its field. Derived once as the record loads, so the refusal shown is one object across renders. */
	#statedError: TPageRefusal | undefined = undefined;

	/** The markdown renderer the column renders a body with; the body shows it is reading until it loads. */
	readonly #markdown = new MarkdownRendererController(this);

	private statedError(): TPageRefusal | undefined {
		const label = this.state.persistedAs;
		const fields = this.vertex === null ? {} : extractFieldEntries(this.vertex, label);
		const reason = Object.entries(fields).find(([k]) => catalog().type(label)?.fields[k] === LinkRelations.ERROR.rel)?.[1];
		if (typeof reason !== "string" || reason === "") return undefined;
		const generating = this.edges.find((e) => catalog().relationOf(e.type, label) === LinkRelations.WAS_GENERATED_BY.rel);
		const error = itemAt(reason.split(REASON_DETAIL, 1), 0);
		if (generating === undefined) return { error, remedy: instructed("read the whole reason in the record's fields") };
		const step = idOf(generating.target);
		return { error, step, remedy: individualRemedy({ persistedAs: SEQ_PATH_LABEL, id: step }) };
	}

	/** The open record's title, by the title of a record its edges point at where its type is titled by an edge. */
	private recordTitle(): string {
		if (this.vertex === null) throw new Error("<shu-entity-column> has no record yet, so it can't give the record's title");
		return recordOf(this.vertex).named(linkedTitleOf(this.edges));
	}

	/** Show the part of the open individual a reference names: a quoted passage is revealed in its body, and a fragment of
	 *  its media is where a file it offers opens. The re-request path of a reference to a part. */
	revealPart(part: TPart): void {
		const element = isFragment(part) ? elementIdOf(part) : undefined;
		if (element !== undefined) {
			this.revealElement = element;
			this.requestUpdate();
			return;
		}
		if (isFragment(part)) {
			this.fragment = part;
			this.requestUpdate();
			return;
		}
		// The latest reference determines where a file the record offers opens: at the page of the passage it quotes.
		this.fragment = null;
		this.revealTarget = part;
		this.setState({ showAnnotations: true });
	}

	/** Open an individual by ID through the entity handle: it serves a cached copy at once, else fetches (then falls back
	 *  to the persisted browser store when offline), and resolves the annotations anchored in it: one path, one shared
	 *  copy and one live subscription per individual. `applyView` projects each resolved state onto the render fields. */
	async open(id: string, label: string, selector?: TPart): Promise<void> {
		this.fragment = null;
		if (selector) this.revealPart(selector);
		this.#refusal = undefined;
		this.#missed = undefined;
		if (label === "") {
			this.setState({ individualId: undefined, persistedAs: undefined });
			this.#refusal = unaddressedRecord(addressWithoutTypeRefusal(id));
			return;
		}
		this.setState({ individualId: id, persistedAs: label });
		const readLevel = appAccessLevel();
		// The column states its subject as it opens, so a read that settles later doesn't replace a type the reader chose since.
		this.dispatchEvent(new CustomEvent(SHU_EVENT.CONTEXT_CHANGE, { detail: { patterns: [anIndividual(label, id)], readLevel, label }, bubbles: true, composed: true }));
		await this.entity.open(label, id);
	}

	override paneSubject(): TContextPattern[] | null {
		const address = this.#address;
		return address === undefined ? null : [anIndividual(address.persistedAs, address.id)];
	}

	/** The record's steps, which the column actions drawer lists while this column is active. */
	override columnActions(): TColumnAction[] {
		const steps = this.renderRoot.querySelector<ShuRecordSteps>(SHU_TAG.RECORD_STEPS);
		return steps === null ? [] : steps.offers();
	}

	/** The records the column's record names that the store holds only as references. */
	// C-DECISION: a copy the page reads offline states only what the page holds, so a record it lacks may still be in the store, and its link isn't marked.
	#unheld: ReadonlySet<string> = new Set();

	/** Provides the record the column shows, by its address, the calls it offers, the records it names that the store doesn't hold and those that changed after it was written, where it shows one record. */
	protected override willUpdate(changed: PropertyValues): void {
		super.willUpdate(changed);
		const { persistedAs, individualId, fromStore } = this.state;
		const vertex = this.vertex;
		this.#unheld = fromStore === "offline" ? new Set() : unheldTargets(this.edges);
		const from = this.#providedFrom;
		if (from !== undefined && from.vertex === vertex && from.persistedAs === persistedAs && from.individualId === individualId) return;
		this.#providedFrom = { vertex, persistedAs, individualId };
		const address = this.#address;
		this.#record.setValue(
			vertex === null || address === undefined ? undefined : { address, links: callsAmongLinksOf(vertex), unheld: this.#unheld, changed: changedRecords(changesOf(this.#stale)) },
		);
	}

	/** Scrolls to the element of the body a reference names, once the body shows it. */
	protected override updated(changed: PropertyValues): void {
		super.updated(changed);
		if (this.revealElement === undefined || this.shadowRoot === null) return;
		if (revealNamedElement(this.shadowRoot, this.revealElement)) this.revealElement = undefined;
	}

	render(): TemplateResult {
		const { loading, persistedAs, individualId } = this.state;
		this.predicateLinkCount = 0;

		if (loading) return waitingTpl(html`Reading ${persistedAs} ${individualId}…`, this.entity.view.reading);
		const refusal = this.#refusal;
		const reference = referenceCauseOf(refusal);
		if (reference !== undefined) return html`${referenceTpl(reference)}${refusal?.remedy.do === REMEDY.call ? remedyCallForm(refusal.remedy, this.#readAgain) : nothing}`;
		if (refusal !== undefined) return html`${refusalTpl(refusal)}${pairingForRefusalTpl(refusal)}`;
		if (!this.vertex) {
			if (individualId === undefined) return waitingTpl(html`Waiting for the record to show…`);
			throw new Error(`<shu-entity-column> is set to show ${persistedAs}:${individualId}, but it has no record, no refusal and no read in progress for it`);
		}

		const fields = extractFieldEntries(this.vertex, persistedAs);
		// Renderable body sub-resources (email/file/note content) make this a full view, never a stub: the
		// body is the substance even when there are few scalar fields, so it must always reach renderContentIframe.
		const contentIframe = this.renderContentIframe();
		// Literal body-presentation content (a SeqPath's stepText → content): the field table drops body-presentation
		// fields, and the iframe path only renders linked bodies, so these inline scalars need their own block or vanish.
		const bodyLiterals = this.renderBodyLiterals(persistedAs);
		const governance = this.renderGovernance(persistedAs);
		const address = this.#address;
		const isStub =
			address !== undefined && Object.values(fields).filter((v) => (Array.isArray(v) ? v.length > 0 : v)).length <= 1 && contentIframe === undefined && bodyLiterals.length === 0;
		// A record with a body reads as its body under its header, as a message does, and what else it states is in its details.
		// A record without one reads as its fields.
		const readsAsBody = contentIframe !== undefined || bodyLiterals.length > 0;
		this.#identifiedByField(persistedAs, fields);
		const header = this.renderHeader(persistedAs, fields);
		const headed = new Set(header.fields);

		let identity: TemplateResult;
		let reading: TemplateResult;
		let stated: TemplateResult;
		if (isStub) {
			identity = html`<div class="entity-header" data-concern=${SHU_CONCERNS["entity-stub"]}><span class="entity-type">${address.persistedAs}</span><span class="entity-id">${address.id}</span></div>`;
			reading = html``;
			stated = html`${this.renderRoles()}`;
			this.#unplaced = this.#claims;
		} else {
			// The fields the type's declaration states first, in its order, read as the record's reading, and each other field of the record
			// is in its details. A field that a claim names reads with the claim's status, where the record lacks its value.
			const edgeField = (k: string): boolean => catalog().targetsOf(k, persistedAs) !== undefined;
			const hasValue = (k: string): boolean => copyTextOf(fields[k]) !== "" || this.#claims.some((claim) => claim.field === k);
			const first = this.#primaryFields(persistedAs, fields).filter(
				(k) => !headed.has(k) && !edgeField(k) && k !== this.#idHidden && !this.#isProvenance(persistedAs, k) && hasValue(k),
			);
			const ofRecord = (keys: readonly string[]): TemplateResult | typeof nothing =>
				keys.length === 0
					? nothing
					: html`<table class="detail-table fields-table" data-concern=${SHU_CONCERNS["entity-fields"]}>${keys.map((k) => this.#fieldRow(k, fields[k]))}</table>`;
			const others = Object.keys(fields).filter((k) => !first.includes(k) && !headed.has(k) && !edgeField(k) && k !== this.#idHidden);
			this.#unplaced = this.#claims.filter(({ field }) => field === undefined || !(first.includes(field) || others.includes(field) || headed.has(field)));
			identity = html`${header.template}`;
			const primary = html`${this.renderRoles()}${ofRecord(first)}`;
			reading = html`${readsAsBody ? nothing : primary}${this.renderTargetCounts()}${this.renderItemsTable()}${bodyLiterals}`;
			stated = html`${readsAsBody ? primary : nothing}${ofRecord(others)}`;
		}

		// What the record states beyond its reading, which the pane shows while it shows its details. A Class or Property record states
		// its frame first, and the record's vocabulary and its whole representation close them.
		const details = this.detailsShown
			? html`<section class="record-details" ${labelledAs("Record details")} data-concern=${SHU_CONCERNS["record-details"]}>${frameTpl(this.#frame)}${stated}${this.renderLinks(false)}${governance}${this.renderVocabulary()}${this.recordDisclosure(RECORD_JSON, pageConcern("record-json"), "Data", jsonTpl(this.vertex))}</section>`
			: nothing;
		const recordStepsBar =
			address !== undefined
				? html`<shu-record-steps label=${address.persistedAs} record-id=${address.id} .links=${this.vertex._links} .level=${this.vertex[LinkRelations.ACCESS_LEVEL.rel]} .fragment=${this.fragment} .fileAt=${this.fileAt} @step-success=${this.#readAgain}></shu-record-steps>`
				: nothing;

		// U-DECISION: a record reads in one order whether or not its details show: its identity, its primary actions, what changed since a stale one was written, why it failed
		// where it states that, its reading (its body, or its fields where it doesn't hold one), what links it, and then its details,
		// so opening the details doesn't move the body below the metadata.
		const refused = this.#statedError === undefined ? nothing : refusalTpl(this.#statedError);
		const missed = this.#missed === undefined ? nothing : html`${readEarlierTpl(this.#missed)}${pairingForRefusalTpl(this.#missed)}`;
		return html`${safeHTML(this.emitHypermediaScript(this.#augmentedProducts() ?? this.products))}${this.renderColumnSettings()}<div class="entity-content ${this.#isFuture() ? TIME_SYNC_CLASS.FUTURE : ""}" data-concern=${SHU_CONCERNS["entity-details"]}>${this.#outsideTpl()}${missed}${this.renderFromStore()}${identity}${recordStepsBar}${this.#changesTpl()}${refused}${reading}${this.#renderEditedBody(contentIframe)}${this.renderIncoming()}${this.renderLinks(true)}${details}</div>`;
	}

	/** The field that shows the record's id as a link to the record, and the id field where another field shows it. A record whose id field and
	 *  another field hold one value, as a Person's id and its mailbox do, shows the value once, in the other field. An edge isn't that field, since it
	 *  reads as its target's title. Set as each render begins. */
	#idShownIn: string | undefined = undefined;
	#idHidden: string | undefined = undefined;

	#identifiedByField(persistedAs: string | undefined, fields: Record<string, string | string[]>): void {
		const idField = catalog().type(persistedAs)?.idField;
		const id = idField === undefined ? "" : copyTextOf(fields[idField]);
		const twin =
			id === ""
				? undefined
				: this.#primaryFields(persistedAs, fields).find((k) => k !== idField && catalog().targetsOf(k, persistedAs) === undefined && copyTextOf(fields[k]) === id);
		[this.#idShownIn, this.#idHidden] = twin === undefined ? [idField, undefined] : [twin, idField];
	}

	/** Whether the field `k` states where the record came from or when it was written, which its details hold. */
	#isProvenance(persistedAs: string | undefined, k: string): boolean {
		const rel = catalog().type(persistedAs)?.fields[k];
		return rel === LinkRelations.GENERATED_AT_TIME.rel || (rel !== undefined && PROVENANCE_RELS.has(rel));
	}

	/** The fields of the record that its type's declaration states first, in the declaration's order: its properties and edges
	 *  (`primaryFieldsOf`). A record of a name that isn't a declared type, as a step's products are, states its own fields in their order. */
	#primaryFields(persistedAs: string | undefined, fields: Record<string, string | string[]>): readonly string[] {
		return catalog().type(persistedAs)?.primaryFields ?? Object.keys(fields);
	}

	/** The row of the field `k`, which holds `value`, in a record's field table: its name, its value and its status. A field the record
	 *  lacks reads as an empty value with the status of the claim that names it. */
	#fieldRow(k: string, value: string | string[] | undefined): TemplateResult {
		if (value !== undefined && this.isTypeField(k)) return this.typeRow(k, value);
		return html`<tr><td class="relation-cell"><span>${this.predicateLink(k)}</span></td><td data-concern=${SHU_CONCERNS["entity-field"]} data-concern-key=${k} data-copy=${k}>${this.#fieldValues(k, value)}</td></tr>`;
	}

	/** The values of the field `k`, with the passages that quote them and the status of the claims of the field. */
	#fieldValues(k: string, value: string | string[] | undefined): TemplateResult {
		const shown = value === undefined ? [] : [value].flat();
		return html`${listed(
			shown.map((item) => this.fieldValueTpl(item, k)),
			LIST_SEPARATOR,
		)}${value === undefined ? nothing : html`${this.#partySource(k)}${this.fieldEvidence(k, value)}`}${this.fieldStatus(k, shown)}`;
	}

	/** The record's header, as a message's: its name as its title, then its other key fields (a relation that declares the summary
	 *  presentation, as an Action's status does), who it is from and to, and when it was published, each as the type's declaration
	 *  maps it, with the fields it shows. */
	private renderHeader(persistedAs: string | undefined, fields: Record<string, string | string[]>): { template: TemplateResult; fields: string[] } {
		const type = catalog().type(persistedAs);
		const withRel = (rel: string): string[] => Object.keys(fields).filter((k) => type?.fields[k] === rel && copyTextOf(fields[k]) !== "");
		const [titleField] = (type?.titleFields ?? []).filter((k) => copyTextOf(fields[k]) !== "");
		const titles = titleField === undefined ? [] : [titleField];
		const published = withRel(LinkRelations.PUBLISHED.rel);
		const isKey = (k: string) => getRelPresentation(type?.fields[k] ?? k) === REL_PRESENTATION.summary;
		const keyed = Object.keys(fields).filter((k) => !titles.includes(k) && copyTextOf(fields[k]) !== "" && isKey(k));
		const zone = readerZone();
		const now = new Date();
		const lines = [
			...keyed.map(
				(k) => html`<dt>${this.predicateLink(k)}</dt><dd data-concern=${SHU_CONCERNS["entity-field"]} data-concern-key=${k} data-copy=${k}>${this.#fieldValues(k, fields[k])}</dd>`,
			),
			...this.#actorLines(),
			...published.flatMap((k) =>
				[fields[k]]
					.flat()
					.filter((v): v is string => v !== undefined)
					.map(
						(v) =>
							html`<dt>${PUBLISHED_LABEL}</dt><dd><time datetime=${v} title=${v} data-concern=${SHU_CONCERNS["entity-field"]} data-concern-key=${k} data-copy=${k}>${isDateValue(v) ? formatInstant(v, now, zone) : v}</time></dd>`,
					),
			),
		];
		// A type titled by an edge is headed by a link to the record the edge reaches, titled as that record is: the edge's own value
		// is a reference to it. The heading states the field's page target, and the edge's row its edge's. A type titled by a field is
		// headed by the field's value.
		const through = type?.titledBy?.through === true;
		const reached = (k: string): TShown => {
			const target = this.edges.find((edge) => edge.type === k)?.target;
			return target === undefined ? this.fieldValueTpl(copyTextOf(fields[k]), k) : this.edgeTargetLink(k, target, recordOf(target).titled());
		};
		const titled = titles.map(
			(k) =>
				html`<h2 class="entity-title" data-concern=${SHU_CONCERNS["entity-field"]} data-concern-key=${k} data-copy=${k}>${through ? reached(k) : nameTpl(copyTextOf(fields[k]), type?.mediaOf(k))}${this.fieldEvidence(k, fields[k] ?? [])}${this.fieldStatus(k, fields[k] ?? [])}</h2>`,
		);
		// The record's level marks its header, beside its title, so a reader sees how widely it is shared before reading it, and
		// whether that is the level its type declares.
		const level = this.vertex === null ? undefined : recordAccessTpl(persistedAs, this.vertex);
		const [record, readAt] = [this.#address, this.vertex === null ? undefined : recordLevel(this.vertex)];
		const readers = record === undefined || readAt === undefined ? undefined : readersLinkTpl(record, readAt);
		const template = html`${level === undefined ? titled : html`<div class="entity-title-row">${titled}${level}</div>`}${readers === undefined ? nothing : html`<div>${readers}</div>`}${
			lines.length === 0 ? nothing : html`<dl class="entity-heading" data-concern=${SHU_CONCERNS["entity-heading"]}>${lines}</dl>`
		}`;
		return { template, fields: [...titles, ...keyed, ...published] };
	}

	/** The records that a party which the field `field` names was read from, where a source states the party, so a reader sees that nobody signed for the name. A record that names no source shows none.
	 *  C-DECISION: the source is what the record was derived from, which the instance's import states, and not a text of the record that names one. */
	#partySource(field: string): TemplateResult | typeof nothing {
		if (catalog().type(this.state.persistedAs)?.partyFromSource(field) !== true) return nothing;
		const sources = this.edges.filter((edge) => edge.direction !== "in" && catalog().relationOf(edge.type, this.state.persistedAs) === LinkRelations.WAS_DERIVED_FROM.rel);
		if (sources.length === 0) return nothing;
		return html` <span data-concern=${SHU_CONCERNS["party-source"]}>stated in ${listed(
			sources.map((edge) => this.renderEdgeTarget(edge.target, edge.type)),
			LIST_SEPARATOR,
		)}</span>`;
	}

	/** Who the record is from and who it is to: its source actors, then its target actors, each edge's targets on one line. */
	#actorLines(): TemplateResult[] {
		const from = catalog().fromActorEdges;
		const to = catalog().toActorEdges;
		const byEdge = new Map<string, EdgeData[]>();
		for (const e of this.#roleEdges().filter((e) => from.has(e.type) || to.has(e.type))) {
			const group = byEdge.get(e.type);
			if (group) group.push(e);
			else byEdge.set(e.type, [e]);
		}
		return [...byEdge.entries()]
			.sort(([a], [b]) => Number(to.has(a)) - Number(to.has(b)))
			.map(
				([type, edges]) =>
					html`<dt>${this.#rolePhrase(type)}</dt><dd>${listed(
						edges.map((e) => this.renderEdgeTarget(e.target, e.type)),
						LIST_SEPARATOR,
					)}${this.#partySource(type)}</dd>`,
			);
	}

	/** The part of a file of `mediaType` at which a link the record offers opens it: the part a reference named, or the page of
	 *  a PDF the revealed passage is on, as the record's text marks each page's beginning. */
	private readonly fileAt = (mediaType: string): TFragment | undefined => {
		if (this.fragment !== null) return this.fragment;
		const body = this.annotatableBody();
		const page = this.revealTarget && body ? pageOfPassage(body.text, this.revealTarget) : undefined;
		const at = page === undefined ? undefined : pdfPage(page);
		return at && fragmentReads(at, mediaType) ? at : undefined;
	};

	/** Reads the record the column shows again. Products that don't state a record have no read. */
	#readAgain = async (): Promise<void> => {
		const address = this.#address;
		if (address !== undefined) await this.open(address.id, address.persistedAs);
	};

	/** Where the view came from when it was not fetched: a copy held this session, or the browser store when offline.
	 *  Absent for a live fetch, so its presence shows a reader why the view appeared without one. */
	private renderFromStore(): TemplateResult {
		const { fromStore } = this.state;
		if (!fromStore) return html``;
		const label = fromStore === "offline" ? "from the browser store (offline)" : "from a copy held this session";
		return html`<div class="entity-from-store" data-concern=${SHU_CONCERNS["entity-from-store"]}>${label}</div>`;
	}

	/** Render arrays of objects as tables (e.g. a list's items). Skips `hasBody` (rendered as iframes), JSON-LD keywords, and underscore-projected keys. */
	private renderItemsTable(): TemplateResult[] {
		if (!this.vertex) return [];
		const { persistedAs } = this.state;
		return Object.entries(this.vertex).flatMap(([k, v]) => {
			// An edge field's targets are its links, which the header, roles and references show.
			if (!isVisibleKey(k, persistedAs) || catalog().targetsOf(k, persistedAs) || !Array.isArray(v) || v.length === 0 || typeof v[0] !== "object" || isReferenceList(v)) return [];
			const items = RecordsSchema.parse(v);
			// Inner table: items don't have a per-row label, fall back to projection-only filter.
			const keys = Object.keys(itemAt(items, 0)).filter((key) => isVisibleKey(key));
			// An item that names its type and identity is a record, and its row opens it.
			const records = items.some((item) => typeof item["@type"] === "string" && typeof item["@id"] === "string");
			// U-DECISION: an item's value that names a record links it through recordRef, as a field's value does; a literal object
			// shows as the structure it has, since it isn't a resource of its own.
			const cell = (val: unknown): TShown => {
				const reference = referenceOf(val);
				if (reference !== undefined) return recordRef({ persistedAs: reference.name.label, id: reference.name.id });
				return typeof val === "object" && val !== null ? jsonTpl(val) : String(val ?? "");
			};
			const recordCell = (item: Record<string, unknown>): TShown =>
				linkTpl(typeof item["@type"] === "string" ? refHref({ kind: REF_DENOTES.individual, target: { persistedAs: item["@type"], id: idOf(item) } }) : undefined, idOf(item));
			const rows = items.map((item) => html`<tr>${records ? html`<td>${recordCell(item)}</td>` : nothing}${keys.map((key) => html`<td>${cell(item[key])}</td>`)}</tr>`);
			return [
				html`<table class="detail-table items-table"><thead><tr>${records ? html`<th>@id</th>` : nothing}${keys.map((key) => html`<th>${key}</th>`)}</tr></thead><tbody>${rows}</tbody></table>`,
			];
		});
	}

	/** Render an edge target as a link to it, which states the page target of its edge's relation. A record that carries bytes (its type
	 *  declares a content call, as a File's does) shows through the page's one file reference, so the image a record links shows in its column. */
	private renderEdgeTarget(target: VertexData, edgeType: string): TShown {
		const concern = pageConcern("edge", edgeType);
		const address = this.edgeTargetAddress(edgeType, target);
		return address === undefined || fileCallOf(address.persistedAs, address.id) === undefined
			? this.edgeTargetLink(edgeType, target, recordOf(target).titled(), concern)
			: fileRef(address, recordOf(target).titled(), concern);
	}

	/** The link to an edge's target, and after a step that wrote a version of the record the link to who performed that step, as its record states. */
	#linkedTarget(target: VertexData, edgeType: string): TShown {
		const link = this.renderEdgeTarget(target, edgeType);
		const performedBy = WRITING_ACTIVITY_RELS.has(edgeType) ? catalog().type(SEQ_PATH_LABEL)?.edgeOf(LinkRelations.PERFORMED_BY.rel) : undefined;
		const [performer] = performedBy === undefined ? [] : referencedIds(target[performedBy]);
		if (performedBy === undefined || performer === undefined) return link;
		return html`${link} performed by ${fieldRef(SEQ_PATH_LABEL, performedBy, performer, pageConcern("edge", edgePathKey(edgeType, performedBy)))}`;
	}

	/** The address of an edge's target, typed by the edge's range where it names one type and by the target otherwise. A target
	 *  whose type neither states isn't addressed, so it shows without a link rather than as a record of another type. */
	private edgeTargetAddress(edgeType: string, target: VertexData): TIndividualAddress | undefined {
		const persistedAs = catalog().type(this.state.persistedAs)?.reachedBy(edgeType) ?? persistedTypeOf(target);
		return persistedAs === undefined ? undefined : { persistedAs, id: idOf(target) };
	}

	/** A link named `text` to an edge's target, an absent target where the store holds it only as a reference. */
	private edgeTargetLink(edgeType: string, target: VertexData, text: string, concern?: TPageConcern): TShown {
		const address = this.edgeTargetAddress(edgeType, target);
		if (address === undefined) return text;
		const unheld = this.#unheld.has(recordKey({ label: address.persistedAs, id: address.id }));
		const said = linkTextOf(address, text);
		return linkTpl(refHref({ kind: REF_DENOTES.individual, target: address }), said, { concern, unheld, ...(said === address.id ? {} : { title: address.id }) });
	}

	/** Plain-language names for the roles CORE's own general rels name. A consumer edge's phrase comes from its declared
	 *  edge label in the concern catalog (`edgePhrase`): this view doesn't name a consumer vocabulary. */
	private static readonly ROLE_PHRASE: Record<string, string> = {
		delegator: "Delegated by",
		performedBy: "Performed by",
		controller: "Controlled by",
		wasAttributedTo: "Attributed to",
		attributedTo: "Attributed to",
		author: "Written by",
	};

	/** The records of each type a ticker's record names in its target collection, by status: under each type, a link to the type's
	 *  pane filtered to each status, with the count of its records at that status once they are counted. */
	private renderTargetCounts(): TemplateResult | typeof nothing {
		const { followed } = this.#targets;
		if (followed.length === 0) return nothing;
		return html`<div class="roles-explanation"><span class="section-label">Records by status</span>${followed.map(
			({ target: { type, statusField, statuses }, count }) =>
				html`<div class="role-row"><span class="role-phrase">${type}</span> ${listed(
					statuses.map((status) => {
						const held = countAt({ counts: count.page }, status);
						return linkTpl(
							`${paneHref({ paneType: "type", persistedAs: type })}&x=${encodeURIComponent(statusExpression(statusField, status))}`,
							`${status}${held === undefined ? "" : ` (${held})`}`,
						);
					}),
					" · ",
				)}</div>${loadRefusalTpl(count)}`,
		)}</div>`;
	}

	/** The record's role edges: one per relation and party, as a role is one fact per (rel, party), so a rel repeated to the same
	 *  party shows once, as renderLinks dedups its targets. Reads the role edges (the catalog controller's roleEdgeLabelSet). */
	#roleEdges(): EdgeData[] {
		const roles = catalog().roleEdges;
		const seen = new Set<string>();
		return this.edges.filter((e) => {
			if (!roles.has(e.type) || !isReferenceEdge(e.type)) return false;
			const key = `${e.type}${idOf(e.target)}`;
			return seen.has(key) ? false : (seen.add(key), true);
		});
	}

	/** The plain-language phrase for the role an edge names: CORE's own, else its declared label, else its name. */
	#rolePhrase(type: string): string {
		return ShuEntityColumn.ROLE_PHRASE[type] ?? catalog().edgePhrase(type) ?? type;
	}

	/** The node's roles in plain language other than who it is from and to, which its header states, so the roles are explained
	 *  rather than left as raw rels. */
	private renderRoles(): TemplateResult | typeof nothing {
		const from = catalog().fromActorEdges;
		const to = catalog().toActorEdges;
		const rows = this.#roleEdges()
			.filter((e) => !from.has(e.type) && !to.has(e.type))
			.map((e) => html`<div class="role-row"><span class="role-phrase">${this.#rolePhrase(e.type)}</span> ${this.renderEdgeTarget(e.target, e.type)}</div>`);
		if (rows.length === 0) return nothing;
		return html`<div class="roles-explanation"><span class="section-label">Roles</span>${rows}</div>`;
	}

	/** The records that reach the record, in a group for each relation that points at its type: the relation, how many records reach it
	 *  through the relation, and the card of the first. A control shows more of them, and the count links to every record that reaches the
	 *  record, where it holds more than the cards show. A group the type gives a title is headed by it, and one it shows
	 *  whole shows the text of its records. A refusal of a group's read reads again with its control. */
	private renderIncoming(): TemplateResult | typeof nothing {
		const address = this.#address;
		const { groups, refusal } = this.#incoming;
		if (address === undefined || (groups.length === 0 && refusal === undefined)) return nothing;
		const all = paneHref({ paneType: "filter-incoming", persistedAs: address.persistedAs, subject: address.id });
		const groupTpl = (group: TIncomingGroup): TemplateResult => {
			const total = statedTotal(group.counts);
			const more = this.#incoming.moreOf(group);
			const count = group.counts.total > group.cards.length || group.counts.saturated ? linkTpl(all, `(${total})`) : html`<span class="ref-count">(${total})</span>`;
			return html`<section class="incoming-group" data-concern=${SHU_CONCERNS["entity-incoming"]} data-concern-key=${incomingGroupKey(group)}>
				<h3 class="section-label">${group.title === undefined ? html`${typeRef(group.from)} ${group.phrase}` : group.title} ${count}</h3>
				${group.cards.map((model) => html`<shu-record-card .model=${model} .whole=${group.whole === true} .selected=${this.pressedCard === cardKey(model)} @row-click=${(e: Event) => this.#onCardPress(e, model)}></shu-record-card>`)}
				${more > 0 ? html`<button type="button" class="link" data-concern=${SHU_CONCERNS["entity-incoming-more"]} @click=${() => void this.#incoming.showMore(group)}>${showMoreSaid(more)}</button>` : nothing}
			</section>`;
		};
		return html`<div class="incoming">${groups.map(groupTpl)}${refusal === undefined ? nothing : refusalTpl(refusal)}</div>`;
	}

	/** The card a reader pressed last, which shows the calls its record offers, as a selected card of the index does. */
	@state() private accessor pressedCard: string | undefined = undefined;

	/** Selects the card a reader pressed and opens the record it is headed by, as a press on a card of the index does. */
	#onCardPress(e: Event, model: TCardModel): void {
		e.stopPropagation();
		this.pressedCard = cardKey(model);
		openRef(e, { kind: REF_DENOTES.individual, target: openedByCard(model) });
	}

	/** The record's outgoing links. `declared` takes the links its type declares, with what links here and its replies, which
	 *  close its reading; otherwise the links the store adds to every record, such as its provenance, which its details hold. */
	private renderLinks(declared: boolean): TemplateResult | typeof nothing {
		// Exclude edges already shown in the summary section
		const { persistedAs } = this.state;
		const summaryFields = new Set(catalog().type(persistedAs)?.summaryFields);
		const roles = catalog().roleEdges;
		const outgoing = this.edges.filter(
			(e) => !summaryFields.has(e.type) && isReferenceEdge(e.type) && !roles.has(e.type) && (catalog().type(persistedAs)?.targetsOf(e.type) !== undefined) === declared,
		);

		if (outgoing.length === 0 && (!declared || this.incomingCount.total === 0)) return nothing;

		// Deduplicate targets for display, inReplyTo takes priority over references
		const seen = new Set<string>();
		const grouped = new Map<string, Array<{ target: VertexData; edgeType: string }>>();
		const sorted = [...outgoing].sort((a, b) => (isReplyEdge(b.type) ? 1 : 0) - (isReplyEdge(a.type) ? 1 : 0));
		for (const e of sorted) {
			const tid = idOf(e.target);
			if (seen.has(tid)) continue;
			seen.add(tid);
			const group = grouped.get(e.type) || [];
			group.push({ target: e.target, edgeType: e.type });
			grouped.set(e.type, group);
		}
		const groups = Array.from(grouped.entries()).map(
			([type, items]) =>
				html`<div class="ref-group"><span class="ref-type">${declared ? type : this.#rolePhrase(type)}</span>${foldedTargets(
					items.map((i) => this.#linkedTarget(i.target, i.edgeType)),
					(content, count) =>
						this.recordDisclosure(JSON.stringify([SHU_CONCERNS["entity-more-references"], type]), pageConcern("entity-more-references"), "More references", content, count),
				)}</div>`,
		);
		if (!declared) return html`<div class="references" data-concern=${SHU_CONCERNS["entity-provenance"]}>${groups}</div>`;

		const address = this.#address;
		const linksHere =
			address !== undefined && this.incomingCount.total > 0
				? linkTpl(
						paneHref({ paneType: "filter-incoming", persistedAs: address.persistedAs, subject: address.id }),
						html`What links here <span class="ref-count">(${statedTotal(this.incomingCount)})</span>`,
						{ linkClass: "section-label links-here-link" },
					)
				: nothing;
		// U-DECISION: what links here counts every record that points at this one, and the replies link opens its thread, which a type
		// holds where it declares the edges that thread its records. A record of a type that doesn't thread links its incoming records
		// alone, so a reader doesn't read an incoming link as a reply.
		const threads = (catalog().type(persistedAs)?.threadEdges ?? []).length > 0;
		const hasReplies = threads && (this.edges.some((e) => isReplyEdge(e.type)) || this.incomingCount.total > 0);
		const replies =
			hasReplies && address !== undefined
				? linkTpl(paneHref({ paneType: "thread", persistedAs: address.persistedAs, subject: address.id }), OPEN_THREAD_LABEL, { linkClass: "section-label thread-link" })
				: nothing;
		const links = linksHere === nothing && replies === nothing ? nothing : html`<nav class="ref-links">${linksHere}${replies}</nav>`;

		return html`<div class="references" data-concern=${SHU_CONCERNS["ref-section"]}>${groups}${links}</div>`;
	}

	/**
	 * Renders the readings of the linked Body sub-resources (`vertex.hasBody`), each form of each Body, as one content iframe
	 * with a switcher where there are several. Each reading renders by its media type, for a Note's markdown, an Email's
	 * markdown, plain text and HTML, a Proposal's rationale and a File's markdown alike.
	 */
	private renderContentIframe(): TemplateResult | undefined {
		const vertex = this.vertex;
		if (!vertex) return undefined;
		// The record names its bodies and the media type of each of their forms, so the switcher is drawn from the listing whether or not the
		// copy shown holds the text of each.
		const available = readingsOf(this.state.persistedAs, vertex);
		const active = this.shownReading();
		if (active === undefined) return undefined;

		const switcher =
			available.length > 1
				? html`<div class="content-toolbar">${segmentedGroup(
						READING_LABEL,
						available.map((b) => ({ value: b.key, label: b.media, concern: pageConcern("body-reading-switch") })),
						active.key,
						(key) => this.switchBody(key),
					)}</div>`
				: nothing;
		const raw = active.text;
		const held = (content: TemplateResult) => html`<div class="body-container">${switcher}${content}</div>`;
		const reading = held(html`<div class="body-reading" data-concern=${SHU_CONCERNS["body-reading"]}>Reading ${active.media}…</div>`);
		// The read of the record returns the text of its bodies, so a held copy may lack a text until that read ends. A copy that lacks it after offers the read.
		if (raw === undefined) return this.state.fromStore === "cache" && this.#missed === undefined ? reading : held(refusalTpl(this.#withoutText(active.media)));
		if (raw === "") return undefined; // an empty body leaves the body area out, rather than showing an empty frame
		const renderer = this.#markdown.renderer;
		if (renderer === undefined) return reading;
		// A body the page renders shows inline, so each of its links is the page's link component and opens a column. Only a foreign HTML
		// document keeps a sandboxed frame, since its scripts and styles aren't the page's.
		const located = catalog().type(this.state.persistedAs)?.locatingField;
		const path = located === undefined ? undefined : vertex[located];
		const document = typeof path === "string" ? { path } : undefined;
		const shown =
			active.media === MEDIA_TYPE.html
				? html`<iframe title=${BODY_FRAME_TITLE} class="body-iframe" data-reading=${active.key} sandbox="allow-same-origin allow-top-navigation-by-user-activation" src=${bodyFrameSource(raw, pageAddress())} data-concern=${SHU_CONCERNS["body-frame"]}></iframe>`
				: html`<div class="body-content" data-reading=${active.key} data-concern=${SHU_CONCERNS["body-content"]}>${safeHTML(renderer.renderContentHtml(raw, active.media, refContext, document))}</div>`;
		this.#copiedBody = raw;
		const body = html`<div class="body-container" data-copy=${BODY_COPY_KEY}>${switcher}${shown}</div>`;
		// A JSON body is a document's data, as a signed capability is, so it starts closed as the record's Data does.
		return isJsonMedia(active.media) ? this.recordDisclosure(SHU_CONCERNS["body-document"], pageConcern("body-document"), "Document", body) : body;
	}

	/** The refusal of a body in `media` whose text the copy shown doesn't hold, with the read of the record as its remedy. Products that don't state a
	 *  record have no read, so a step that returns their text is the remedy. */
	#withoutText(media: string): TPageRefusal {
		const error = bodyWithoutTextRefusal(media);
		const address = this.#address;
		return address === undefined ? { error, remedy: READ_WITH_TEXT } : { error, remedy: readPageAgain(`${address.persistedAs} ${address.id}`, () => void this.#readAgain()) };
	}

	/** The reading the reader is shown: the one the reader switched to, where this
	 *  record lists it, and otherwise the preferred reading. Undefined where the record doesn't link a body. */
	private shownReading(): TReading | undefined {
		const available = this.vertex === null ? [] : readingsOf(this.state.persistedAs, this.vertex);
		const chosen = available.find((reading) => reading.key === this.chosenReading);
		return chosen === undefined ? preferredReading(available) : chosen;
	}

	/** The reading shown, where it is text (markdown or plain), with its text once read and its stored Body with the Body's digest:
	 *  what an annotation's quote is anchored against, rendered inline so the annotator can highlight it. Null where the reading
	 *  shown is not text, such as an original HTML email, which stays in the sandboxed iframe, where its text has not been read,
	 *  or where its Body isn't stored, as a step's products carry their own text. */
	private annotatableBody(): { text: string; media: string; quoted: TAnchorSource } | null {
		const b = this.shownReading();
		if (b === undefined || (b.media !== MEDIA_TYPE.markdown && b.media !== MEDIA_TYPE.plain)) return null;
		const { text, digest } = b;
		return text === undefined || digest === undefined ? null : { text, media: b.media, quoted: { id: b.body, digest } };
	}

	/** Show or hide the annotation gutter. On without annotations yet enters authoring (the inline view needs a note or
	 *  a draft to show); off also drops any pending passage reveal, since the reveal renders in the gutter. */
	private toggleAnnotationGutter(show: boolean, held: number): void {
		if (!show) this.revealTarget = null;
		this.setState({ showAnnotations: show, annotateMode: show && held === 0 });
	}

	/** How the column presents the products of each domain a step returns about its record, by the domain. The annotations the record's
	 *  annotations step returned show in its body, which enters authoring where they are empty. A domain the column doesn't present
	 *  isn't a domain of this table. */
	readonly #presenters: Readonly<Record<string, (products: Record<string, unknown>) => void>> = {
		[DOMAIN_ANNOTATIONS]: (products) => {
			// U-DECISION: the step's annotations replace the list the column read as it opened. The step read them last, so a press of
			// Get annotations refreshes the notes shown; the entity controller's next view replaces them again from the same store.
			this.annotationsList = AnnotationListSchema.parse(productData(products)).annotations;
			this.toggleAnnotationGutter(true, this.annotationsList.length);
		},
	};

	/** Presents products about the open record through the presenter of their domain. */
	presentAbout(products: Record<string, unknown>): void {
		const domain = String(products[HYPERMEDIA.TYPE]);
		const present = this.#presenters[domain];
		if (present === undefined) throw new Error(noPresenterRefusal(domain));
		present(products);
	}

	/** The steps the column offers beside its record's. */
	readonly #offered = new OfferedSteps(this, () => this.pane);

	/** The text the reading shown holds as a person edits it with others: where its type keeps the texts an edit replaces, and the record offers its edit call. */
	#editableText(): TDraftedText | undefined {
		const shown = this.annotatableBody();
		const address = this.#address;
		if (this.vertex === null || shown === null || address === undefined) return undefined;
		const { persistedAs: label, id } = address;
		if (callsAmongLinksOf(this.vertex)[RECORD_REL.edit] === undefined) return undefined;
		const { media, quoted } = shown;
		const field = catalog().type(label)?.editedField(id, { body: quoted.id, media });
		return field === undefined ? undefined : { record: { label, id }, field, body: quoted.id, accessLevel: statedLevel(this.vertex[LinkRelations.ACCESS_LEVEL.rel]) };
	}

	/** What makes the fork of the record shown, where its type declares that saving an edit of a sent record forks it and the record was sent to a conversation's target: it sends
	 *  the text again as the record's question was sent (`QUESTION_AGAIN`), and ends the edit. Undefined where saving changes the record in place. */
	#forksText(): TForksText | undefined {
		const { vertex } = this;
		if (vertex === null || catalog().type(this.state.persistedAs)?.forksWhenSent !== true) return undefined;
		const again = questionAgainOf(
			this.address(),
			vertex,
			this.addressees(),
			conversations().map(({ targetType }) => targetType),
		);
		if (again === undefined) return undefined;
		// X-DECISION: the fork is sent by the one way a question is sent again, and the Ask view shows its turn or its refusal with the words.
		return (prompt) => {
			document.dispatchEvent(new CustomEvent(SHU_EVENT.QUESTION_AGAIN, { detail: { ...again, prompt } satisfies TQuestionAgain }));
			this.editedBody = undefined;
			return Promise.resolve();
		};
	}

	/** The body area with the control that edits its text, and the editor in the body's place while the person edits. */
	#renderEditedBody(contentIframe: TemplateResult | undefined): TemplateResult | typeof nothing {
		const text = this.#editableText();
		if (text === undefined) return this.renderBodyArea(contentIframe);
		const editing = this.editedBody === text.body;
		if (editing) void textEditor();
		// An edit writes the record, and the draft that holds it until it is saved.
		const { [RECORD_REL.edit]: edit, [RECORD_REL.create]: create } = callsAmongLinksOf(this.vertex ?? {});
		const [writes, ...drafts] = [edit, create].flatMap((link) => (link === undefined ? [] : [link.method]));
		if (writes === undefined) return this.renderBodyArea(contentIframe);
		const offered = this.#offered.named(writes, ...drafts);
		const press = () => {
			this.editedBody = editing ? undefined : text.body;
		};
		return html`<div class="content-toolbar">${iconToggle({ label: EDIT_TEXT_LABEL, title: EDIT_TEXT_TITLE, on: editing, concern: pageConcern("edit-text"), offered, press })}</div>
			${editing ? html`<shu-text-editor .drafted=${text} .fork=${this.#forksText()} .quotes=${this.annotationsList}></shu-text-editor>` : this.renderBodyArea(contentIframe)}`;
	}

	/** The body area. A text body (markdown / plain) that carries annotations, with the gutter on (the default when any
	 *  exist), renders inline via shu-annotated-body: the passages highlighted and the notes shown in a margin rail
	 *  beside them. Any other case (without annotations, gutter off, or a non-text body such as an original HTML email) keeps
	 *  the sandboxed body iframe. The column's settings and the record's annotations step turn the gutter on. */
	private renderBodyArea(contentIframe: TemplateResult | undefined): TemplateResult | typeof nothing {
		if (contentIframe === undefined) return nothing;
		const annBody = this.annotatableBody();
		const showInline = annBody && this.state.showAnnotations && (this.annotationsList.length > 0 || this.state.annotateMode || this.revealTarget !== null);
		if (showInline) {
			void annotatedBody();
			return html`<shu-annotated-body
					.content=${annBody.text}
					.mediaType=${annBody.media}
					.sourceId=${this.state.individualId}
					.sourceLabel=${this.state.persistedAs}
					.quoted=${annBody.quoted}
					.annotations=${this.annotationsList}
					.annotate=${this.annotateDraft}
					.show=${true}
					.revealTarget=${this.revealTarget}
				></shu-annotated-body>`;
		}
		return contentIframe;
	}

	/** The column's view-settings surface, shown only under the pane's ⚙ (the pane sets `data-show-controls`), like the
	 *  document column's controls. Offers the Show-annotations option for any annotatable text body: on (the default) is
	 *  the inline annotated reading + authoring view; off returns to the plain body iframe. */
	private renderColumnSettings(): TemplateResult {
		if (this.annotatableBody() === null) return html``;
		const count = this.annotationsList.length;
		return settingsAreaTpl(
			"Record settings",
			html`<shu-field label=${count > 0 ? `show annotations (${count})` : "show annotations"} trailing
				><input type="checkbox" data-concern=${SHU_CONCERNS["annotation-toggle"]} .checked=${this.state.showAnnotations} @change=${this.onToggleAnnotations}
			/></shu-field>`,
			pageConcern("entity-controls"),
		);
	}

	private onToggleAnnotations(e: Event): void {
		this.toggleAnnotationGutter((e.target as HTMLInputElement).checked, this.annotationsList.length);
	}

	/** The record's governance fields: who may see it, what it allows, whether it is revoked. The field table drops them
	 *  (their rel indicates this section), so without this they don't render. */
	private renderGovernance(persistedAs: string | undefined): TemplateResult | typeof nothing {
		if (!this.vertex) return nothing;
		// U-DECISION: a governance field reads as a row of the field table, its name in one cell and its value in the next, so a name and
		// its value don't run together, as "accessLevelprivate" did.
		const rows = Object.entries(governanceFields(this.vertex, persistedAs)).map(
			([k, v]) => html`<tr><td class="relation-cell"><span>${k}</span></td><td>${this.fieldValueTpl(v, k)}${this.revokedTpl(persistedAs, k, v)}</td></tr>`,
		);
		const level = this.vertex[LinkRelations.ACCESS_LEVEL.rel];
		const copies =
			deploymentHasSharedCaches() && level !== undefined
				? html`<tr><td class="relation-cell"><span>${phraseTpl("sharedCaches")}</span></td><td>${readByEveryone(level) ? SHARED_CACHES_KEEP : SHARED_CACHES_KEEP_NONE}</td></tr>`
				: nothing;
		return rows.length === 0 ? nothing : html`<table class="detail-table fields-table" data-concern=${SHU_CONCERNS["entity-governance"]}>${rows}${copies}</table>`;
	}

	/** The revoked badge beside the governance field `field` of a `persistedAs` record, where the field states the record's revocation at
	 *  `value`: it opens the status list that publishes the record's status, or the record. Products that don't state a record state no
	 *  record's revocation. */
	private revokedTpl(persistedAs: string | undefined, field: string, value: string): TemplateResult | typeof nothing {
		const about = this.#address;
		if (about === undefined || (catalog().type(persistedAs)?.fields[field] ?? field) !== LinkRelations.REVOKED.rel) return nothing;
		const badge = revokedBadge(about, this.edges, (key) => this.fieldIri(key));
		return html` ${stateBadgeTpl({ badge, concern: pageConcern("entity-field-revoked", field), sentence: `the record was revoked at ${value}`, about })}`;
	}

	/**
	 * Render literal body-presentation content: an inline scalar whose rel has presentation `body` (a SeqPath's
	 * `stepText`, mapped to `content`), as plain text blocks in the body area. isVisibleKey routes body-presentation
	 * fields out of the field table, but renderContentIframe only handles linked `hasBody` sub-resources, so a literal
	 * `content` value otherwise doesn't render.
	 */
	private renderBodyLiterals(persistedAs: string | undefined): TemplateResult[] {
		if (!this.vertex) return [];
		return Object.entries(extractBodyLiterals(this.vertex, persistedAs)).map(
			([k, v]) =>
				html`<div class="literal-body" data-concern=${SHU_CONCERNS["entity-body"]} data-concern-key=${k}>${
					catalog().type(persistedAs)?.mediaOf(k) === MEDIA_TYPE.markdown ? markdownTpl(v) : literalWithJson(v)
				}</div>`,
		);
	}

	/** A field's resource value links to its record. Structured literals render as JSON, and scalar values retain their field links. */
	private fieldValueTpl(value: string, propertyName: string): TShown {
		const trimmed = value.trim();
		const carried = (trimmed.startsWith("{") && trimmed.endsWith("}")) || (trimmed.startsWith("[") && trimmed.endsWith("]")) ? jsonCarried(trimmed) : undefined;
		if (carried !== undefined) {
			const reference = referenceOf(carried);
			const statement = statementRef(carried);
			if (statement !== undefined) return statement;
			return reference === undefined
				? html`<div class="field-json" data-concern=${SHU_CONCERNS["field-json"]} data-concern-key=${propertyName}>${jsonTpl(carried)}</div>`
				: recordRef({ persistedAs: reference.name.label, id: reference.name.id });
		}
		const label = this.state.persistedAs;
		const type = catalog().type(label);
		const level = (type?.fields[propertyName] ?? propertyName) === LinkRelations.ACCESS_LEVEL.rel && this.vertex !== null ? recordAccessTpl(label, this.vertex) : undefined;
		if (level !== undefined) return level;
		if (propertyName === this.#idShownIn && label !== undefined) return linkTpl(refHref({ kind: REF_DENOTES.individual, target: { persistedAs: label, id: value } }), value);
		if (catalog().rangeOf(label, propertyName) === "iri" || type?.queryable.includes(propertyName)) return this.valueLink(value, propertyName);
		return fieldRef(label, propertyName, value);
	}

	/** The served context document, narrowed to the type the column shows. A record states only the document's address as its
	 *  `@context`, so the column reads the document itself, once per type, through the page's one reader of it. Where the document can't be
	 *  read, the column marks no provenance: the vocabulary each field is written in comes from that document and nowhere else. */
	readonly #servedContext = new FollowedReadController<string, Record<string, unknown>>(
		this,
		(label) => readOutcome(() => contextOfType(label)),
		() => this.pane?.requestUpdate(),
	);

	/** The type's scoped @context (field → {@id, @type?}) from the served context document: the server resolves each field to
	 *  its genuine vocabulary IRI there, so the view reads provenance/representation from it rather than guessing. Undefined
	 *  for an ad-hoc view without a served context. */
	private scopedContext(): Record<string, unknown> | undefined {
		const { persistedAs } = this.state;
		const scoped = persistedAs === undefined ? undefined : this.#servedContext.page?.[persistedAs];
		const inner = isRecord(scoped) ? scoped["@context"] : undefined;
		// A type conforming to standard context(s) states its scoped @context as a JSON-LD 1.1 array [url…, {haibun terms}];
		// the field definitions this view marks are in the object member (the last element). A plain object stands alone.
		if (Array.isArray(inner)) return inner.find(isRecord);
		return isRecord(inner) ? inner : undefined;
	}

	/** The IRI the served @context gives a field. */
	private fieldIri(propertyName: string): string | undefined {
		const term = this.scopedContext()?.[propertyName];
		const iri = isRecord(term) ? term["@id"] : undefined;
		return typeof iri === "string" ? iri : undefined;
	}

	/** The vocabulary of each field the served @context names, as the record's details state it: the field, the prefix of the
	 *  vocabulary its genuine IRI is in, where haibun's own reads faint and a standard or consumer vocabulary shows its prefix
	 *  (prov, schema, …), and the IRI. Empty where the context doesn't name a field. */
	// U-DECISION: the vocabulary marks leave the field labels and read in the details, one disclosure holding the term of each field,
	// so a field's label reads as its name alone and the provenance of each term is one activation away.
	private renderVocabulary(): TemplateResult | typeof nothing {
		const scoped = this.scopedContext();
		const terms = (scoped === undefined ? [] : Object.keys(scoped)).flatMap((field) => {
			const iri = this.fieldIri(field);
			return iri === undefined ? [] : [{ field, iri, vocabulary: propertyVocabulary(iri) }];
		});
		if (terms.length === 0) return nothing;
		const rows = terms.map(
			({ field, iri, vocabulary }) =>
				html`<tr><td class="relation-cell"><span>${field}</span></td><td><span class="vocab vocab-${vocabulary.source}" data-concern=${SHU_CONCERNS.vocab} data-concern-key=${field}>${vocabulary.prefix}</span> ${iri}</td></tr>`,
		);
		return this.recordDisclosure(VOCABULARY_KEY, pageConcern("record-vocabulary"), "Vocabulary", html`<table class="detail-table fields-table">${rows}</table>`, terms.length);
	}

	/** The status of a field beside its value: the verdict of the claim the reasoner made of it, described by the claim's sentence,
	 *  or assumed where a passage of outside input quotes its value and a claim hasn't determined it. Empty otherwise. */
	private fieldStatus(field: string, value: string | string[]): TemplateResult | typeof nothing {
		const concern = pageConcern("entity-field-status", field);
		const claim = this.#claims.find((held) => held.field === field);
		if (claim !== undefined) return html` ${this.#claimBadgeTpl(claim)}`;
		const values = new Set([value].flat());
		const quoted = this.#evidence.find(({ quote, state }) => values.has(quote.exact) && state === ANCHOR_STATE.current);
		if (quoted === undefined) return nothing;
		return html` ${stateBadgeTpl({ badge: assumedBadge(quoted), concern, sentence: `the ${field} rests on the passage that quotes it`, about: this.address() })}`;
	}

	/** The record the column shows, which a badge of it or of its fields is about. */
	private address(): TIndividualAddress {
		const address = this.#address;
		if (address === undefined) throw new Error("<shu-entity-column> shows products that don't state a record, so no badge is about one");
		return address;
	}

	/** The record's stated states, which the pane's shared Details view shows beside the view's declaration: whether its read read its staleness, its held
	 *  correction, whether a model took part in it, its task states with what it waits for, and the claims its fields don't show, or null where its read states none. */
	override inspectionStates(): TemplateResult | null {
		const stated =
			this.#stalenessUnread() ||
			this.#corrected !== undefined ||
			this.#modelDerived !== undefined ||
			this.#taskStates !== undefined ||
			this.#claimsRefusal !== undefined ||
			this.#unplaced.length > 0;
		return stated ? this.readStatesTpl() : null;
	}

	private readStatesTpl(): TemplateResult {
		const corrected = this.#corrected === undefined ? nothing : correctionBadgeTpl(this.#corrected, this.address(), pageConcern("record-correction", this.state.individualId));
		const derived =
			this.#modelDerived === undefined ? nothing : modelDerivedBadgeTpl(this.#modelDerived, this.address(), pageConcern("record-model-derived", this.state.individualId));
		const tasks = this.#taskStates === undefined ? nothing : taskStatesOfReadTpl(this.#taskStates);
		return html`${this.#stalenessUnread() ? this.#staleTpl() : nothing}${corrected}${derived}${tasks}${this.#claimsTpl()}`;
	}

	/** The claims the record's fields don't show, each as a badge beside the record's heading: a claim of the whole record, as its consistency
	 *  with the ontology, and a claim of a field the record doesn't show. Where the claims weren't read, the refusal, which reads them again. */
	#claimsTpl(): TemplateResult | typeof nothing {
		const refusal = this.#claimsRefusal;
		if (refusal !== undefined) return refusalTpl(refusal);
		const seen = new Set<string>();
		const claims = this.#unplaced.filter(({ field, test, verdict }) => {
			const key = JSON.stringify([field, test, verdict]);
			return seen.has(key) ? false : (seen.add(key), true);
		});
		return html`${claims.map((claim) => html`<div class="claim">${this.#claimBadgeTpl(claim)} <span class="claim-test">${claim.test}</span></div>`)}`;
	}

	/** The badge of `claim`, which opens the derivation of the step that made it, under the status of its field where it is of one. */
	#claimBadgeTpl(claim: TRecordClaim): TemplateResult {
		const concern = claim.field === undefined ? pageConcern("entity-claim-status") : pageConcern("entity-field-status", claim.field);
		return stateBadgeTpl({ badge: claimBadge(claim), concern, sentence: claim.test, about: this.address() });
	}

	/** Whether the record's read didn't read its staleness, as of a copy the page holds. */
	#stalenessUnread(): boolean {
		return this.#stale !== undefined && "unread" in this.#stale && this.vertex !== null;
	}

	/** What changed since the record was written, where its read states it stale: its badge, the control that evaluates it again and the changes. */
	#changesTpl(): TemplateResult | typeof nothing {
		const stale = this.#stale;
		if (stale === undefined || "unread" in stale || stale.invalidation === null) return nothing;
		return recordChangesTpl(html`${this.#staleTpl()}`, changesOf(stale));
	}

	/** The staleness badge of the record, where its read states it isn't current, and the control that evaluates a stale cell again. */
	#staleTpl(): TemplateResult | typeof nothing {
		const { vertex } = this;
		if (this.#stale === undefined || vertex === null) return nothing;
		return staleCellTpl(this.address(), vertex, this.addressees(), this.#stale, pageConcern("record-staleness", this.state.individualId));
	}

	/** The records the record's `addressedTo` edges name, each typed as its edge's target is addressed. */
	private addressees(): TIndividualAddress[] {
		const label = this.state.persistedAs;
		return this.edges.flatMap(({ type, target, direction }) => {
			if (direction === "in" || !isSubPropertyOf(catalog().relationOf(type, label), LinkRelations.ADDRESSED_TO.rel)) return [];
			const persistedAs = catalog().type(label)?.reachedBy(type) ?? persistedTypeOf(target);
			return persistedAs === undefined ? [] : [{ persistedAs, id: idOf(target) }];
		});
	}

	/** The link from a field to each passage that quotes its value in the record's source Body, which opens the Body with the passage
	 *  selected, named by where the passage is and the step that extracted it, or the passage's stale mark where the Body changed after
	 *  the passage quoted it. Empty where a passage doesn't quote the value. */
	private fieldEvidence(field: string, value: string | string[]): TemplateResult[] {
		const values = new Set([value].flat());
		const concerns = { link: pageConcern("entity-field-evidence", field), stale: pageConcern("entity-field-evidence-stale", field) };
		return this.#evidence.filter(({ quote }) => values.has(quote.exact)).map((evidence) => html` ${passageTpl(evidence, `the ${field}`, concerns, "col-link evidence")}`);
	}

	private recordDisclosure(key: string, concern: TPageConcern | undefined, name: string, content: TemplateResult, count?: number): TemplateResult {
		return disclosure(name, content, this.state.openDisclosures.includes(key), {
			count,
			concern,
			onToggle: (open) => this.setState({ openDisclosures: listWith(this.state.openDisclosures, key, open) }),
		});
	}

	/** True when the served @context states this field as `rdf:type`, whose values are the entity's classes rather than ordinary data. */
	private isTypeField(propertyName: string): boolean {
		return this.fieldIri(propertyName) === RDF_TYPE_TERM;
	}

	/** Render the rdf:type field the standard JSON-LD way: named `@type`, its values the entity's classes: each a link
	 *  that opens the class's type column, so an entity carrying several classes has each one explorable. */
	private typeRow(propertyName: string, value: string | string[]): TemplateResult {
		const links = [value]
			.flat()
			.filter((c) => c)
			.map((c) => linkTpl(refHref({ kind: REF_DENOTES.type, target: { domain: c } }), c, { concern: pageConcern("type-value") }));
		return html`<tr><td class="relation-cell"><span>@type</span></td><td data-concern=${SHU_CONCERNS["entity-field"]} data-concern-key=${propertyName}>${listed(links, LIST_SEPARATOR)}</td></tr>`;
	}

	/** A field's value as a link: to the record an edge of that relation points at, or else to the records whose field
	 *  holds the same value. */
	private valueLink(value: string, propertyName: string): TShown {
		const { persistedAs } = this.state;
		const target = catalog().rangeOf(persistedAs, propertyName) === "iri" ? this.edges.find((e) => e.type === propertyName && e.direction === "out")?.target : undefined;
		if (target) return this.edgeTargetLink(propertyName, target, value);
		return persistedAs === undefined ? value : linkTpl(paneHref({ paneType: "filter-eq", persistedAs, predicate: propertyName, value }), value);
	}

	/** A field's name as a link to the records of this type, ordered by that field, and the name alone for products without a type. */
	private predicateLink(propertyName: string): TShown {
		const { persistedAs } = this.state;
		if (persistedAs === undefined) return propertyName;
		const concern = pageConcern(this.predicateLinkCount === 0 ? "predicate-link-first" : "predicate-link");
		this.predicateLinkCount++;
		return linkTpl(paneHref({ paneType: "filter-prop", persistedAs, predicate: propertyName }), propertyName, { concern, linkClass: "pred-link" });
	}

	readonly #clock = new ClockController(this);

	/** Show the reading a reader switched to, and read its text where it has not been read. */
	private switchBody(key: string): void {
		this.chosenReading = key;
		this.requestUpdate();
	}
}

defineElement(SHU_TAG.ENTITY_COLUMN, ShuEntityColumn);
