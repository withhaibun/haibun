/**
 * <shu-text-editor>: a text of a record that several people edit at the same time (collab-crdt.md). It shows the draft of the text in an editor,
 * who wrote in it, how the page's words stand with the instance, and the control that saves the draft as the record's text.
 *
 * A record's view loads it where a person first edits a text. It edits a text of any type, which the view gives it as `drafted`.
 */
import { css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import { locateQuoteOffsets } from "@haibun/core/lib/domains/quote-anchor.js";
import { principalAddress, type TAnnotationView } from "@haibun/core/lib/domains/resources.js";
import { SHU_CONCERNS } from "../../../domains/concern-targets.js";
import { FORK_LABEL, SAVE_LABEL, SHU_TAG } from "../../../domains/elements.js";
import { TextEditorSchema } from "../../../domains/schemas.js";
import { liveStatus } from "../../components/accessible-attributes.js";
import { refusalTpl } from "../../components/load-renders.js";
import { ShuElement, type TLinkedData } from "../../components/shu-element.js";
import { MEANING_SAID, phraseTpl } from "../../components/phrase.js";
import { recordRef, typeRef } from "../../components/shu-ref.js";
import { shuBaseStyles } from "../../components/styles.js";
import { defineElement } from "../../controllers/element-controller.js";
import { linkVocabulary, searchLinkTargets } from "../../controllers/read-controller.js";
import { getAvailableSteps } from "../../controllers/registry-controller.js";
import { refusedRead } from "../../domains/refusal.js";
import { DraftController } from "../controllers/draft-controller.js";
import type { TForksText } from "../pipelines/draft-records.js";
import { statedLines, type TStatedLine } from "../derivations/text-completions.js";
import { draftText } from "../derivations/draft-state.js";
import { DRAFT_SAID, DRAFT_STATUS, NOTHING_UNSAVED, REPLACED_TEXT_LABEL, type TDraftedText, type TDraftStatus, type TDraftView } from "../domains/draft-session.js";
import { DraftTextView, type TQuotedRange } from "./draft-text-view.js";

/** What a press of the control that keeps the draft's text does, and the note that states it. */
const SAVE_TITLE = "Write this text to the record, with the changes of everyone who edited it";
const FORK_TITLE = "Send this text as a new record that replies where this one did";
const saveNote = (): TemplateResult => html`A save keeps the text it replaces as a ${typeRef(REPLACED_TEXT_LABEL)}. ${phraseTpl("sharedText")}`;
const forkNote = (): TemplateResult => html`This record was sent, so your text goes out as a ${phraseTpl("fork", "fork")} of it.`;

/** The states in which this device holds words that the site doesn't, which the guide explains. */
const KEPT_HERE: ReadonlySet<TDraftStatus> = new Set([DRAFT_STATUS.unreachable, DRAFT_STATUS.refused]);

/** What the editor states where some changes of the draft aren't shown. */
export const INCOMPLETE = "A change of this draft was made on one that the page can't read, so some words aren't shown.";
export const OTHERS_WAIT = "This device keeps words that another person typed in this text, which the site doesn't hold.";
const unreadableSaid = (ids: readonly string[]): string =>
	`The page left out ${ids.length} of the draft's updates, since they aren't changes of this text that one writer made: ${ids.join(", ")}.`;

/** What a mark on a quoted passage states. */
const quotedSaid = ({ type, id }: TAnnotationView): string => `Quoted by ${type} ${id}, whose quote is stale once a change of this passage is saved`;

/** Returns where `text`, a draft of the Body `body`, holds the passages that `annotations` quote of it. */
const quotedRanges = (annotations: readonly TAnnotationView[], body: string, text: string): TQuotedRange[] =>
	annotations.flatMap((annotation) => {
		if (annotation.source !== body) return [];
		const at = locateQuoteOffsets(text, annotation.exact, annotation.prefix, annotation.suffix);
		return at === null || at.start === at.end ? [] : [{ ...at, said: quotedSaid(annotation) }];
	});

/** Reads the lines the page's steps and waypoints state, once for an editor. */
const readLines = async (): Promise<readonly TStatedLine[]> => statedLines(await getAvailableSteps());

export class ShuTextEditor extends ShuElement<typeof TextEditorSchema> {
	/** The text the editor edits. */
	@property({ attribute: false }) accessor drafted: TDraftedText | undefined;
	/** Makes a new record of the text, where saving an edit of the record forks it. The control is then named `Fork`. */
	@property({ attribute: false }) accessor fork: TForksText | undefined;
	/** The annotations that quote the text. */
	@property({ attribute: false }) accessor quotes: readonly TAnnotationView[] = [];
	readonly #draft = new DraftController(this);
	#editor: { readonly view: DraftTextView; doc: unknown; quotes: unknown } | undefined;
	#lines: Promise<readonly TStatedLine[]> | undefined;
	/** Whether the editor of the draft that opens takes the keyboard: where the person asked to edit, or was typing in the draft before it. */
	#takesFocus = true;

	constructor() {
		super(TextEditorSchema, { saving: false });
	}

	static styles = [
		shuBaseStyles,
		css`
			:host { display: block; min-width: 0; }
			.draft-bar { display: flex; flex-wrap: wrap; align-items: center; gap: var(--shu-space-2) var(--shu-space-4); margin-block-end: var(--shu-space-2); }
			.draft-notes { font-size: var(--shu-font-sm); color: var(--shu-fg-muted); margin: var(--shu-space-2) 0; }
		`,
	];

	/** The record whose text the person edits, with the text as the page holds it, so a conversation about the pane reads what the person sees. */
	summarizeForContext(): TLinkedData | null {
		const { drafted } = this;
		const session = this.#draft.session;
		if (drafted === undefined || session === undefined) return null;
		const { record, field } = drafted;
		return { "@type": record.label, "@id": record.id, [field]: draftText(session.document.get()).toString() };
	}

	protected override willUpdate(changed: PropertyValues<this>): void {
		super.willUpdate(changed);
		const { drafted } = this;
		if (drafted === undefined || this.#draft.edits(drafted)) return;
		this.#takesFocus = this.#editor?.view.focused ?? this.#takesFocus;
		this.#endEditor();
		// The session forks by what the view states as it is pressed, since the view learns after the draft opens whether the record was sent.
		this.#draft.open(drafted, async (text) => await this.fork?.(text));
	}

	protected override updated(changed: PropertyValues<this>): void {
		super.updated(changed);
		const session = this.#draft.session;
		const { drafted } = this;
		const place = this.renderRoot.querySelector<HTMLElement>(".draft-text");
		if (session === undefined || drafted === undefined || place === null) return;
		const opened = this.#editor === undefined;
		this.#editor ??= {
			view: new DraftTextView(place, `The ${drafted.field} of ${drafted.record.label} ${drafted.record.id}`, {
				lines: () => (this.#lines ??= readLines()),
				links: searchLinkTargets,
				vocabulary: linkVocabulary,
			}),
			doc: undefined,
			quotes: undefined,
		};
		const editor = this.#editor;
		const doc = session.document.get();
		if (editor.doc !== doc) editor.view.edit(draftText(doc));
		if (editor.doc !== doc || editor.quotes !== this.quotes) editor.view.showQuotes((text) => quotedRanges(this.quotes, drafted.body, text));
		Object.assign(editor, { doc, quotes: this.quotes });
		if (opened && this.#takesFocus) editor.view.focus();
	}

	protected override onDisconnected(): void {
		this.#endEditor();
	}

	/** Ends the editor of a draft that the element no longer shows, since the next draft is shown in a place of its own. */
	#endEditor(): void {
		this.#editor?.view.end();
		this.#editor = undefined;
	}

	/** Opens the draft again where the page puts the element elsewhere, since the session ended as the element left. */
	protected override onConnected(): void {
		this.requestUpdate();
	}

	async #save(): Promise<void> {
		this.setState({ saving: true });
		try {
			await (this.fork === undefined ? this.#draft.session?.save() : this.#draft.session?.fork());
		} finally {
			this.setState({ saving: false });
		}
	}

	render(): TemplateResult {
		const session = this.#draft.session;
		if (session === undefined) return html``;
		const view = session.view.get();
		const { refusal, held, unsaved } = view;
		const forks = this.fork !== undefined;
		const said = view.status === DRAFT_STATUS.following && !unsaved ? NOTHING_UNSAVED : DRAFT_SAID[view.status];
		return html`<div class="draft-bar">
				<button type="button" title=${forks ? FORK_TITLE : SAVE_TITLE} data-concern=${SHU_CONCERNS["draft-save"]} ?disabled=${!unsaved || this.state.saving} @click=${() => void this.#save()}>${forks ? FORK_LABEL : SAVE_LABEL}</button>
				<span data-concern=${SHU_CONCERNS["draft-status"]} ${liveStatus("draft")}>${said}</span>
				${KEPT_HERE.has(view.status) ? phraseTpl("unsentWords", MEANING_SAID) : nothing}
				${writersTpl(view)}
			</div>
			${
				refusal === undefined
					? nothing
					: refusalTpl(
							refusedRead(refusal, () => void session.again()),
							{ target: SHU_CONCERNS["draft-refusal"] },
						)
			}
			${held ? html`<div class="draft-text" data-concern=${SHU_CONCERNS["draft-text"]}></div>` : nothing}
			<div class="draft-notes">
				<p>${forks ? forkNote() : saveNote()}</p>
				${view.incomplete ? html`<p>${INCOMPLETE}</p>` : nothing}
				${view.othersWait ? html`<p>${OTHERS_WAIT} ${phraseTpl("unsentWords", MEANING_SAID)}</p>` : nothing}
				${view.unreadable.length > 0 ? html`<p>${unreadableSaid(view.unreadable)}</p>` : nothing}
			</div>`;
	}
}

/** The principals that wrote in the draft, each a link to its record. */
const writersTpl = ({ writers }: TDraftView): TemplateResult | typeof nothing =>
	writers.length === 0
		? nothing
		: html`<span data-concern=${SHU_CONCERNS["draft-writers"]}>Written by ${writers.map((writer, at) => html`${at === 0 ? nothing : ", "}${recordRef(principalAddress(writer), writer)}`)}</span>`;

defineElement(SHU_TAG.TEXT_EDITOR, ShuTextEditor);
