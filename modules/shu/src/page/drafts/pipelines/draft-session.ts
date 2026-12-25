/**
 * One page's session of a text that several people edit at the same time (collab-crdt.md). It holds the draft's document, which the editor
 * edits, and its calls: it reads the draft's records, sends what the person types a pause at a time, adds what others send, and saves the
 * merged text where the person asks for it.
 *
 * The session makes one call after another, so a read never applies to a state that another call is changing. What the person types
 * meanwhile goes into the document at once, and into the next update.
 */
import * as Y from "yjs";
import { base64url } from "@haibun/core/lib/domains/base64.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { TEXT_DRAFT_UPDATE_OCTETS } from "@haibun/core/lib/domains/text-draft.js";
import { Cell, type ICell } from "@haibun/core/lib/machines/cell.js";
import type { TClock } from "../../ports.js";
import { carriedChange, collectedState, draftDocument, draftText, holdsChangesOf, lacksChange, lineFeeds, sharedState, updateOctets } from "../derivations/draft-state.js";
import { DRAFT_STATUS, type TDraftView } from "../domains/draft-session.js";
import type { TDraftRead, TDraftRecordsPort, TKeptWords, TKeptWordsPort, TNotTaken, TReached, TWrittenUpdate } from "../ports.js";

/** How long a person's typing pauses before the page sends it as one update, in milliseconds. */
export const TYPING_PAUSE_MS = 1_000;
/** The octets of typing that the page sends without waiting for a pause. */
export const TYPING_OCTETS = 4_096;
/** How long the page waits before it calls an instance again that didn't respond, in milliseconds. */
export const CALL_AGAIN_MS = 5_000;
/** The most updates of one draft. A page that would write one more offers to save the text, which removes the updates it saves. */
export const TEXT_DRAFT_UPDATES = 1_000;
/** How often a call is made again where the text or its draft changed since the page read them. */
const MOST_CALLS = 5;

/** The origin of a change that the page read or computed, and that nobody typed in it. */
const READ = Symbol("read");

/** What a session calls: the draft's records, the device's store of unsent words, and the page's clock. */
export type TDraftSessionPorts = { readonly records: TDraftRecordsPort; readonly kept: TKeptWordsPort; readonly clock: TClock };

const OPENING: TDraftView = { status: DRAFT_STATUS.opening, held: false, writers: [], unsent: false, unsaved: false, unreadable: [], incomplete: false, others: 0 };

/** The refusal of a draft whose first text, or the text a saved state was written on, the caller may not read. */
export const UNREAD_START = "this draft starts from an earlier text that your key may not read, so its text can't be shown";
/** The refusal of a draft that holds the most updates a draft may. The words stay on the device until a person saves the text. */
export const MOST_UPDATES = `this draft holds the most updates a draft may, ${TEXT_DRAFT_UPDATES}. Save the text, which removes the updates it holds`;
/** The refusal of a change, or of a draft's whole text with its changes, that holds more octets than an update may. */
export const MOST_OCTETS = `this change of the draft holds more than ${TEXT_DRAFT_UPDATE_OCTETS} bytes, the most an update may. Copy the text, and write it in parts`;
/** The refusal of a text whose draft changed with each call the page made. */
export const CHANGED_EACH_TIME = `the text changed each of the ${MOST_CALLS} times this page wrote to it. Try again`;

export class DraftSession {
	/** What an editor states of the draft. */
	readonly view: ICell<TDraftView> = new Cell(OPENING);
	/** The document an editor edits. A draft that starts again from a saved text is a new document, which holds what the person typed. */
	readonly document: ICell<Y.Doc> = new Cell(this.#held(new Y.Doc()));
	/** The shared state the document holds, which each page computes alike, or undefined where the page hasn't read the draft. */
	#base: Uint8Array | undefined;
	#read: TDraftRead | undefined;
	/** The updates the page read, by their ids, each with its change, or without one where its octets aren't a change of the text. */
	readonly #updates = new Map<string, { readonly written: TWrittenUpdate; readonly change: Uint8Array | undefined }>();
	/** What was typed in the page, or kept by an ended session, that no update the instance holds states. */
	#unsent: Uint8Array[] = [];
	#calls: Promise<unknown> = Promise.resolve();
	#cancelNext: (() => void) | undefined;
	#ended = false;

	constructor(private readonly ports: TDraftSessionPorts) {}

	/** Reads the draft, and adds the words that ended sessions of this text left on the device. Where the instance doesn't respond, the page edits the
	 *  words the last session left. */
	open(): Promise<void> {
		return this.#next(async () => {
			const [first, ...rest] = await this.ports.kept.takeLeft();
			const read = await this.#readAgain();
			if (first === undefined) return;
			if (!read && this.#base === undefined) {
				this.#base = first.base;
				this.#unsent = [first.unsent];
				this.#replace(draftDocument([first.state]));
			} else this.#carry(first);
			for (const words of rest) this.#carry(words);
			await this.#keep();
			this.#show({});
			if (read) await this.#send();
		});
	}

	/** Reads the updates `ids` name, which the page heard of. */
	heard(ids: readonly string[]): Promise<void> {
		return this.#next(async () => {
			const unheld = ids.filter((id) => !this.#updates.has(id));
			const read = this.#read;
			if (unheld.length === 0 || read?.draft === undefined) return;
			const updates = await this.ports.records.updates(read.draft.id, unheld);
			if (updates.ok) this.#take({ ...read, updates: updates.value });
			else this.#refuse(updates);
		});
	}

	/** Reads the draft again and sends what the instance doesn't hold: where the page heard of a write of the text or of its drafts, where its event
	 *  stream opens again, and where the person asks for it after a refusal. */
	again(): Promise<void> {
		return this.#next(async () => {
			if (await this.#readAgain()) await this.#send();
		});
	}

	/** Writes the draft's text as the record's. The page first writes the draft's whole state, which takes the place of the updates it holds, and
	 *  removes those updates once the text is written. Returns whether the record holds the text. */
	// C-DECISION: a person saves a draft, and a timer never does, since a write states who made it.
	save(): Promise<boolean> {
		return this.#next(async () => {
			// The page reads the text first, so it writes the level the record is held at now.
			if (!(await this.#readAgain())) return false;
			return await this.#whileCurrent(async (read) => {
				const text = draftText(this.document.get()).toString();
				const [{ digest: source }, digest] = [itemAt(read.texts, read.texts.length - 1), this.ports.records.digestOf(text)];
				if (digest === source) return { ok: true, value: undefined };
				const draft = await this.#started(read);
				if (!draft.ok) return draft;
				const [merged, sent] = [[...this.#updates.keys()], this.#unsent.length];
				const state = collectedState([Y.encodeStateAsUpdate(this.document.get())]);
				if (state.length > TEXT_DRAFT_UPDATE_OCTETS) return refusedHere(MOST_OCTETS);
				const stated = await this.ports.records.send(draft.value, { sourceDigest: source, digest, update: base64url(state) });
				if (!stated.ok) return stated;
				const saved = await this.ports.records.save(text, source);
				if (!saved.ok) return saved;
				await this.#hold(sent);
				return await this.#removeSaved(merged.filter((id) => id !== stated.value));
			});
		});
	}

	/** Ends the session, and sends what the person typed last. The device keeps the words the instance doesn't hold, which the next session of the text sends. */
	end(): void {
		this.#ended = true;
		this.#cancelNext?.();
		void this.#next(() => this.#send()).then(() => this.ports.kept.end());
	}

	/** Makes `call` once each earlier one has ended. */
	#next<T>(call: () => Promise<T>): Promise<T> {
		const made = this.#calls.then(call);
		// The call's failure is the caller's to state, and the next call is made after it.
		this.#calls = made.catch(() => undefined);
		return made;
	}

	/** Returns `doc`, which passes on what a person types in it. */
	#held(doc: Y.Doc): Y.Doc {
		doc.on("update", (change: Uint8Array, origin: unknown) => {
			if (origin === READ) return;
			this.#unsent.push(change);
			void this.#keep();
			this.#show({});
			if (this.view.get().status !== DRAFT_STATUS.refused) this.#sendAfter(this.#unsent.reduce((octets, { length }) => octets + length, 0) < TYPING_OCTETS ? TYPING_PAUSE_MS : 0);
		});
		return doc;
	}

	#replace(doc: Y.Doc): void {
		this.document.set(this.#held(doc));
	}

	/** Sends the unsent words `ms` milliseconds after the last call of this. */
	#sendAfter(ms: number): void {
		this.#cancelNext?.();
		if (this.#ended) return;
		this.#cancelNext = this.ports.clock.after(ms, () => {
			this.#cancelNext = undefined;
			void this.#next(() => this.#send());
		});
	}

	/** Reads the draft whole, apart from the updates the page holds. Returns whether the instance returned it. */
	async #readAgain(): Promise<boolean> {
		const read = await this.ports.records.read(new Set(this.#updates.keys()));
		if (!read.ok) return this.#refuse(read);
		return this.#take(read.value);
	}

	/** Adds what a read found to the document. Where the draft's shared state no longer holds the one the page typed on, as where a text another
	 *  page wrote starts the draft again, the document starts again from it with the words the instance doesn't hold. */
	#take(read: TDraftRead): boolean {
		const current = itemAt(read.texts, read.texts.length - 1);
		if (this.#read?.draft !== undefined && this.#read.draft.id !== read.draft?.id) this.#updates.clear();
		for (const written of read.updates) this.#updates.set(written.id, { written, change: updateOctets(written) });
		const draft = read.draft ?? { sourceDigest: current.digest, generatedAtTime: new Date(this.ports.clock.now()).toISOString() };
		const next = sharedState(read.texts, { draft, updates: [...this.#updates.values()].map(({ written }) => written) });
		if (next === undefined) return this.#refuse(refusedHere(UNREAD_START));
		this.#read = read;
		const doc = this.document.get();
		if (this.#base !== undefined && !holdsChangesOf(next, this.#base)) {
			this.#unsent = this.#unsent.length === 0 ? [] : [carriedChange({ base: this.#base, state: Y.encodeStateAsUpdate(doc) }, next)];
			this.#replace(draftDocument([next, ...this.#unsent]));
		}
		this.#base = next;
		this.#apply([next, ...[...this.#updates.values()].flatMap(({ change }) => change ?? [])]);
		// A refusal of the words the page holds stays shown until the instance takes them.
		this.#show(this.#unsent.length > 0 && this.view.get().status === DRAFT_STATUS.refused ? {} : { status: DRAFT_STATUS.following, refusal: undefined });
		return true;
	}

	#apply(changes: readonly Uint8Array[]): void {
		const doc = this.document.get();
		doc.transact(() => {
			for (const change of changes) Y.applyUpdate(doc, change, READ);
		}, READ);
	}

	/** Adds the words an ended session left: its change, where the draft still holds the state they were typed on, and otherwise the same words changed
	 *  in the state the draft holds now. */
	#carry(words: TKeptWords): void {
		if (this.#base === undefined) return;
		const change = holdsChangesOf(this.#base, words.base) ? words.unsent : carriedChange(words, this.#base);
		this.#unsent.push(change);
		this.#apply([change]);
	}

	/** Calls `call` with what the page read last, and reads again and repeats it where it is refused and the text or its draft has changed since.
	 *  Returns whether the instance took it. */
	async #whileCurrent(call: (read: TDraftRead) => Promise<TReached<void>>): Promise<boolean> {
		if (this.#read === undefined && !(await this.#readAgain())) return false;
		for (let made = 0; made < MOST_CALLS; made++) {
			const read = this.#read;
			if (read === undefined) return false;
			const outcome = await call(read);
			if (outcome.ok) return true;
			if (!outcome.reached) return this.#refuse(outcome);
			if (!(await this.#readAgain())) return false;
			if (sameDraft(read, this.#read)) return this.#refuse(outcome);
		}
		return this.#refuse(refusedHere(CHANGED_EACH_TIME));
	}

	/** Returns the id of the draft, which is created on the text the page read where nobody has started one. */
	async #started({ draft, texts }: TDraftRead): Promise<TReached<string>> {
		if (draft !== undefined) return { ok: true, value: draft.id };
		const started = await this.ports.records.start(itemAt(texts, texts.length - 1).digest);
		if (!started.ok) return started;
		if (!(await this.#readAgain()) || this.#read?.draft === undefined) return { ok: false, reached: true, refusal: this.view.get().refusal ?? { error: UNREAD_START } };
		return { ok: true, value: this.#read.draft.id };
	}

	/** Sends the words the instance doesn't hold as one update. */
	async #send(): Promise<void> {
		if (this.#unsent.length === 0) return;
		await this.#whileCurrent(async (read) => {
			const draft = await this.#started(read);
			if (!draft.ok) return draft;
			const sent = this.#unsent.length;
			const update = Y.mergeUpdates(this.#unsent);
			if (update.length > TEXT_DRAFT_UPDATE_OCTETS) return refusedHere(MOST_OCTETS);
			if (this.#updates.size >= TEXT_DRAFT_UPDATES) return refusedHere(MOST_UPDATES);
			const written = await this.ports.records.send(draft.value, { sourceDigest: itemAt(read.texts, read.texts.length - 1).digest, update: base64url(update) });
			if (!written.ok) return written;
			await this.#hold(sent);
			return { ok: true, value: undefined };
		});
	}

	/** Notes that the instance holds the first `count` of the unsent changes. */
	async #hold(count: number): Promise<void> {
		this.#unsent.splice(0, count);
		await this.#keep();
		this.#show({ status: DRAFT_STATUS.following, refusal: undefined });
	}

	#keep(): Promise<void> {
		const base = this.#base;
		const words = this.#unsent.length === 0 || base === undefined ? undefined : { base, state: Y.encodeStateAsUpdate(this.document.get()), unsent: Y.mergeUpdates(this.#unsent) };
		return this.ports.kept.keep(words);
	}

	/** Reads the text the page saved, and removes the updates it holds. Where the instance refuses a removal, the text stays saved and the refusal is shown. */
	async #removeSaved(ids: readonly string[]): Promise<TReached<void>> {
		await this.#readAgain();
		for (const id of ids) {
			const removed = await this.ports.records.remove(id);
			if (!removed.ok) {
				this.#show({ refusal: removed.refusal });
				break;
			}
			this.#updates.delete(id);
		}
		return { ok: true, value: undefined };
	}

	/** Shows why the instance didn't take a call, and calls it again later where it wasn't reached. Returns false, as the call's outcome. */
	#refuse({ reached, refusal }: TNotTaken): false {
		this.#show({ status: reached ? DRAFT_STATUS.refused : DRAFT_STATUS.unreachable, refusal });
		if (!reached) this.#againAfter(CALL_AGAIN_MS);
		return false;
	}

	#againAfter(ms: number): void {
		this.#cancelNext?.();
		if (!this.#ended) this.#cancelNext = this.ports.clock.after(ms, () => void this.again());
	}

	#show(changed: Partial<TDraftView>): void {
		const updates = [...this.#updates.values()].sort((a, b) => a.written.generatedAtTime.localeCompare(b.written.generatedAtTime));
		const doc = this.document.get();
		const texts = this.#read?.texts;
		this.view.set({
			...this.view.get(),
			held: this.#base !== undefined,
			writers: [...new Set(updates.flatMap(({ written }) => written.writer ?? []))],
			unsent: this.#unsent.length > 0,
			unsaved: texts !== undefined && draftText(doc).toString() !== lineFeeds(itemAt(texts, texts.length - 1).content),
			unreadable: updates.filter(({ change }) => change === undefined).map(({ written }) => written.id),
			incomplete: lacksChange(doc),
			others: this.#read?.others ?? 0,
			...changed,
		});
	}
}

/** The refusal of a call the page doesn't make, for the reason `error` states. */
const refusedHere = (error: string): TNotTaken => ({ ok: false, reached: true, refusal: { error } });

/** Whether two reads found the same text and the same draft of it, so a call that the first read made wasn't refused for a change between them. */
const sameDraft = (one: TDraftRead, other: TDraftRead | undefined): boolean =>
	other !== undefined && one.draft?.id === other.draft?.id && one.texts.length === other.texts.length && one.texts.at(-1)?.digest === other.texts.at(-1)?.digest;
