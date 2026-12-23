/**
 * Completion of a typed link a reader writes in a text field: while the text before the cursor is a link's text, the field offers the records
 * of the site's store the link can name, and a pick replaces the link's text with the completed link. Where the search reads none, the field
 * states why and offers nothing.
 */
import type { ReactiveController, ReactiveControllerHost } from "lit";
import { completedLink, linkDraft, type TLinkDraft, type TLinkHit, type TLinkVocabulary } from "@haibun/core/lib/mdld/domains/typed-links.js";
import type { TLinkTargets, TSearchLinkTargets } from "@haibun/core/lib/domains/link-completion.js";
import { indexAfterKey } from "../derivations/item-steps.js";
import { isEntered } from "../domains/keys.js";
/** A text field a reader writes in. */
type TField = HTMLTextAreaElement | HTMLInputElement;

export class LinkCompletionController implements ReactiveController {
	readonly #host: ReactiveControllerHost;
	readonly #search: TSearchLinkTargets;
	readonly #vocab: () => TLinkVocabulary;
	/** The draft the field holds at its cursor, the field, the search's read of it, and the hit the keys focus. */
	#draft: { draft: TLinkDraft; field: TField; read?: TLinkTargets } | undefined;
	#focus = 0;
	/** The count of reads started, so a read that returns after a later one started is dropped. */
	#reads = 0;

	constructor(host: ReactiveControllerHost, search: TSearchLinkTargets, vocab: () => TLinkVocabulary) {
		this.#host = host;
		this.#search = search;
		this.#vocab = vocab;
		host.addController(this);
	}

	/** A host that leaves the page drops the read under way, so it isn't drawn. */
	hostDisconnected(): void {
		this.#reads++;
		this.#draft = undefined;
	}

	/** Reads the link the field holds at its cursor, and searches the store for the records it can name. */
	async read(field: TField): Promise<void> {
		const draft = linkDraft(field.value.slice(0, field.selectionStart ?? field.value.length), this.#vocab());
		const at = ++this.#reads;
		// The field holds its own text, so a keystroke draws the host again only where the list it showed changes.
		const showed = this.#draft?.read !== undefined;
		this.#draft = draft === undefined ? undefined : { draft, field };
		this.#focus = 0;
		if (showed) this.#host.requestUpdate();
		if (draft === undefined) return;
		const read = await this.#search(draft);
		if (at !== this.#reads) return;
		this.#draft = { draft, field, read };
		this.#host.requestUpdate();
	}

	/** The records offered, empty while none is read. */
	get hits() {
		const read = this.#draft?.read;
		return read !== undefined && "hits" in read ? read.hits : [];
	}

	/** Moves the focus through the offered records, picks the focused one, or puts the list away, for a key the list takes. Returns
	 *  whether the list took the key, so the field doesn't also act on it. */
	keydown(e: KeyboardEvent): boolean {
		const count = this.hits.length;
		if (count === 0) return false;
		// The field keeps Home and End for its caret; the other keys a list takes move the focus among the offered records.
		const moved = e.key === "Home" || e.key === "End" ? undefined : indexAfterKey(this.#focus, count, e.key);
		if (moved !== undefined) this.#focus = moved;
		else if (isEntered(e) || e.key === "Tab") this.pick(this.#focus);
		else if (e.key === "Escape") this.#draft = undefined;
		else return false;
		e.preventDefault();
		this.#host.requestUpdate();
		return true;
	}

	/** Replaces the link's text, from its `[` to the cursor, with the link to the offered record at `at`, and states the field's change. */
	pick(at: number): void {
		const held = this.#draft;
		const hit = this.hits[at];
		if (held === undefined || hit === undefined) return;
		const { draft, field } = held;
		const link = completedLink(draft, hit);
		const end = field.selectionStart ?? field.value.length;
		field.value = `${field.value.slice(0, draft.from)}${link}${field.value.slice(end)}`;
		field.setSelectionRange(draft.from + link.length, draft.from + link.length);
		this.#draft = undefined;
		field.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
	}

	/** What the field offers: the records the search read with the one the keys focus, and whether more ids start with the draft, or why it
	 *  reads none. Undefined outside a link's text and while a search is under way. */
	get offered(): { readonly hits: readonly TLinkHit[]; readonly focus: number; readonly more?: true } | { readonly unread: string } | undefined {
		const read = this.#draft?.read;
		if (read === undefined) return undefined;
		return "unread" in read ? read : { ...read, focus: this.#focus };
	}
}
