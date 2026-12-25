/**
 * The editing surface of a draft's text: CodeMirror over the draft's Yjs text (collab-crdt.md). A view loads this module where a person first
 * edits a text, so a page that only reads doesn't hold the editor.
 *
 * The keys are CodeMirror's own. Tab leaves the editor, as it leaves any other field, so the keyboard isn't held in it. The list of
 * completions takes a key only once a person moves into it with an arrow, so Enter in prose writes a line break.
 */
import { autocompletion, snippetCompletion, type Completion, type CompletionContext, type CompletionResult } from "@codemirror/autocomplete";
import { defaultKeymap } from "@codemirror/commands";
import { Compartment, EditorState, StateEffect, StateField, type Range } from "@codemirror/state";
import { Decoration, EditorView, keymap, tooltips, type DecorationSet } from "@codemirror/view";
import { yCollab, yUndoManagerKeymap } from "y-codemirror.next";
import type * as Y from "yjs";
import type { TSearchLinkTargets } from "@haibun/core/lib/domains/link-completion.js";
import { completedLink, linkDraft, type TLinkVocabulary } from "@haibun/core/lib/mdld/domains/typed-links.js";
import { CHANGED_PARTS, textChanges } from "../derivations/text-changes.js";
import { linesStarting, type TStatedLine } from "../derivations/text-completions.js";

/** A passage of the text that a record quotes: where it is, and what quotes it. */
export type TQuotedRange = { readonly start: number; readonly end: number; readonly said: string };

/** What the editor completes a text from. */
export type TTextSources = { readonly lines: () => Promise<readonly TStatedLine[]>; readonly links: TSearchLinkTargets; readonly vocabulary: () => TLinkVocabulary };

/** The class of a passage that a record quotes. */
export const QUOTED_PASSAGE = "quoted-passage";

const showQuotes = StateEffect.define<readonly TQuotedRange[]>();

/** The passages a record quotes, each of which moves with the text as a person edits around it. */
const quotedPassages = StateField.define<DecorationSet>({
	create: () => Decoration.none,
	update: (shown, { changes, effects }) => effects.reduce((held, effect) => (effect.is(showQuotes) ? Decoration.set(effect.value.map(quoteMark), true) : held), shown.map(changes)),
	provide: (field) => EditorView.decorations.from(field),
});

const quoteMark = ({ start, end, said }: TQuotedRange): Range<Decoration> => Decoration.mark({ class: QUOTED_PASSAGE, attributes: { title: said } }).range(start, end);

const THEME = EditorView.theme({
	"&": { border: "var(--shu-border-w) solid var(--shu-border)", borderRadius: "var(--shu-radius)", background: "var(--shu-bg)", color: "var(--shu-fg)" },
	"&.cm-focused": { outline: "var(--shu-border-w) solid var(--shu-accent)" },
	".cm-content": { fontFamily: "inherit", caretColor: "var(--shu-fg)" },
	[`.${QUOTED_PASSAGE}`]: { textDecoration: "underline dotted", textDecorationColor: "var(--shu-accent)" },
	".cm-tooltip": { background: "var(--shu-bg)", color: "var(--shu-fg)", border: "var(--shu-border-w) solid var(--shu-border)" },
	".cm-tooltip-autocomplete ul li[aria-selected]": { background: "var(--shu-bg-hover)", color: "var(--shu-fg)" },
	".cm-completionDetail": { fontStyle: "normal", color: "var(--shu-fg-muted)" },
});

export class DraftTextView {
	readonly #view: EditorView;
	/** The editor's connection to the text it edits. */
	readonly #edited = new Compartment();

	/** Shows an editor in `parent`, named `label` to assistive technology. */
	constructor(parent: HTMLElement, label: string, sources: TTextSources) {
		const extensions = [
			keymap.of([...yUndoManagerKeymap, ...defaultKeymap]),
			EditorView.lineWrapping,
			EditorView.contentAttributes.of({ "aria-label": label }),
			autocompletion({ override: [(context) => linkCompletions(context, sources), (context) => lineCompletions(context, sources)], selectOnOpen: false, icons: false }),
			tooltips({ position: "fixed" }),
			quotedPassages,
			this.#edited.of([]),
			THEME,
		];
		const root = parent.getRootNode();
		this.#view = new EditorView({ parent, state: EditorState.create({ extensions }), ...(root instanceof ShadowRoot ? { root } : {}) });
	}

	/** Edits `text` in place of the text before it, as when a draft starts again from a saved text. The cursor and the scroll stay beside the words they were at. */
	edit(text: Y.Text): void {
		// The editor leaves the text before it first, which then doesn't take the change to the next.
		this.#view.dispatch({ effects: this.#edited.reconfigure([]) });
		const changes = textChanges(this.#view.state.doc.toString(), text.toString(), CHANGED_PARTS.typed).map(({ at, removed, inserted }) => ({
			from: at,
			to: at + removed.length,
			insert: inserted,
		}));
		// C-DECISION: the cursors of other people aren't shown, so the editor is given no awareness. A cursor isn't a record, and would need a channel beside the records.
		this.#view.dispatch({ changes, effects: this.#edited.reconfigure(yCollab(text, null)) });
	}

	/** Marks the passages `quotes` finds in the text. */
	showQuotes(quotes: (text: string) => readonly TQuotedRange[]): void {
		this.#view.dispatch({ effects: showQuotes.of(quotes(this.#view.state.doc.toString())) });
	}

	/** Whether the keyboard is in the text. */
	get focused(): boolean {
		return this.#view.hasFocus;
	}

	focus(): void {
		this.#view.focus();
	}

	end(): void {
		this.#view.destroy();
	}
}

/** Offers the records that the typed link at the cursor can name, each of which completes the link. */
async function linkCompletions(context: CompletionContext, { links, vocabulary }: TTextSources): Promise<CompletionResult | null> {
	const line = context.state.doc.lineAt(context.pos);
	const draft = linkDraft(line.text.slice(0, context.pos - line.from), vocabulary());
	if (draft === undefined) return null;
	const found = await links(draft);
	// A search that reads none states why in the list, as a line that a pick leaves the text as it is.
	const options: Completion[] =
		"unread" in found
			? [{ label: found.unread, apply: () => undefined }]
			: found.hits.map((hit) => ({ label: hit.typed === undefined ? hit.title : hit.id, detail: hit.persistedAs, apply: completedLink(draft, hit) }));
	return { from: line.from + draft.from, options, filter: false };
}

/** Offers the lines that the text before the cursor starts, each with a stop at each of its values. */
async function lineCompletions(context: CompletionContext, { lines }: TTextSources): Promise<CompletionResult | null> {
	const line = context.state.doc.lineAt(context.pos);
	const before = line.text.slice(0, context.pos - line.from);
	const options = linesStarting(before, await lines()).map(({ phrase, snippet, detail }) => snippetCompletion(snippet, { label: phrase, detail }));
	return options.length === 0 ? null : { from: line.from + before.length - before.trimStart().length, options, filter: false };
}
