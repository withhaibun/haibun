/**
 * One page's session of a text that several people edit at the same time (collab-crdt.md). It holds the draft's document, which the editor
 * edits, and its calls: it reads the draft's records, sends what the person types a pause at a time, adds what others send, and saves the
 * merged text where the person asks for it.
 *
 * The session makes one call after another, so a read never applies to a state that another call is changing. What the person types
 * meanwhile goes into the document at once, and into the next update.
 */
import { instructed } from "@haibun/core/lib/domains/refusal-terms.js";
import * as Y from "yjs";
import { base64url } from "@haibun/core/lib/domains/base64.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { TEXT_DRAFT_UPDATE_CHANGES, TEXT_DRAFT_UPDATE_OCTETS } from "@haibun/core/lib/domains/text-draft.js";
import { draftChangeIn, draftClientOf } from "@haibun/core/lib/domains/draft-change.js";
import { Cell, type ICell } from "@haibun/core/lib/machines/cell.js";
import { PAGE_AGAIN, type TPageRefusal } from "../../domains/refusal.js";
import type { TClock } from "../../ports.js";
import {
	carryInto,
	clashingIn,
	DRAFT_CHANGES,
	DRAFT_OCTETS,
	draftDocument,
	holdsChangesOf,
	lacksChange,
	lineFeeds,
	PAST_COMPUTED,
	REPLACED_CHANGES,
	sharedState,
	unsavedIn,
	wordsOf,
	type TSharedState,
} from "../derivations/draft-state.js";
import { DRAFT_STATUS, type TDraftView } from "../domains/draft-session.js";
import type { TDraftRead, TDraftRecordsPort, TKeptWords, TKeptWordsPort, TNotTaken, TReached, TTypedWords, TWrittenUpdate } from "../ports.js";
import { UnsentWords } from "./unsent-words.js";

/** How long a person's typing pauses before the page sends it as one update, in milliseconds. */
export const TYPING_PAUSE_MS = 1_000;
/** The octets of typing that the page sends without waiting for a pause. */
export const TYPING_OCTETS = 4_096;
/** How long the page waits before it calls an instance again that didn't respond, in milliseconds. */
export const CALL_AGAIN_MS = 5_000;
/** The most changes of a draft that a page adds to. A page that would add one more offers to save the text, which ends the draft. Pages that write at
 *  the same time pass it by what each sends, and a page that saves sends its last words past it. */
export const SENT_CHANGES = 600;
/** The parts of a text that words typed on another state of the draft change, which one update holds. */
const CARRIED_PARTS = Math.floor(TEXT_DRAFT_UPDATE_CHANGES / REPLACED_CHANGES);
/** How often a call is made again where the text or its draft changed since the page read them. */
const MOST_CALLS = 5;

/** The origin of a change that the page read or computed, and that nobody typed in it. */
const READ = Symbol("read");

/** What a session calls: the draft's records, the device's store of unsent words, who writes at the page now, the page's clock, and the names of the records it writes. */
export type TDraftSessionPorts = {
	readonly records: TDraftRecordsPort;
	readonly kept: TKeptWordsPort;
	readonly writer: () => Promise<string>;
	readonly clock: TClock;
	readonly newName: () => string;
};

const OPENING: TDraftView = { status: DRAFT_STATUS.opening, held: false, writers: [], unsent: false, unsaved: false, unreadable: [], othersWait: false, incomplete: false };

/** The refusal of a draft that holds the most changes a page adds to. The words stay on the device until a person saves the text. */
export const MOST_CHANGES: TPageRefusal = {
	error: `this draft holds ${SENT_CHANGES} changes, the most before its text is saved`,
	remedy: instructed("save the text, and the words you typed are sent"),
};
/** The refusal of a change that holds more octets than an update may. */
export const MOST_OCTETS: TPageRefusal = {
	error: `this change of the draft holds more than ${TEXT_DRAFT_UPDATE_OCTETS} bytes, the most an update may`,
	remedy: instructed("copy the text, and write it in parts"),
};
/** The refusal of a text whose draft changed with each call the page made. */
export const CHANGED_EACH_TIME: TPageRefusal = { error: `the text changed each of the ${MOST_CALLS} times this page wrote to it`, remedy: instructed("save the text again") };

/** The refusal of a write of a session that `typed` typed in, on a page that writes as `now`. */
export const otherWriterRefusal = (typed: string, now: string): TPageRefusal => ({
	error: `this text was opened by ${typed} and the page now writes as ${now}, so what was typed isn't sent. This device keeps it for ${typed}`,
	remedy: instructed(`pair this browser with ${typed} again, and open the text`),
});

/** What the page read of the draft, with the state it computed of it, and that state's octets. */
type TFollowed = { readonly read: TDraftRead; readonly state: TSharedState; readonly octets: Uint8Array };

export class DraftSession {
	/** What an editor states of the draft. */
	readonly view: ICell<TDraftView> = new Cell(OPENING);
	/** The document an editor edits. A draft that starts again from a saved text is a new document, which holds what the person typed. */
	readonly document: ICell<Y.Doc>;
	#followed: TFollowed | undefined;
	/** The state of the draft that the document holds beside what the person typed, or undefined where the page has read no text. */
	#shared: Uint8Array | undefined;
	/** The updates the page read, by their ids. */
	readonly #updates = new Map<string, TWrittenUpdate>();
	readonly #unsent: UnsentWords;
	#calls: Promise<unknown> = Promise.resolve();
	#cancelNext: (() => void) | undefined;
	#ended = false;
	/** Whether the document holds the words that ended sessions left, so a person types after them. */
	#opened = false;
	/** Why the session writes nothing: another person writes at the page than the one that typed in it. Undefined where the same person does. */
	#stopped: TPageRefusal | undefined;

	constructor(private readonly ports: TDraftSessionPorts) {
		this.#unsent = new UnsentWords(ports.newName);
		this.document = new Cell(this.#held(new Y.Doc()));
	}

	/** Reads the draft, and adds the words that ended sessions of this text and writer left on the device. Where the instance doesn't respond, the page edits the
	 *  words the last session left. */
	open(): Promise<void> {
		return this.#next(async () => {
			const read = await this.#readAgain();
			// The words are their writer's own, so a page that writes as another person by now leaves them where they are.
			const { words: left, othersWait } = (await this.#compareWriters()) === undefined ? await this.ports.kept.takeLeft() : { words: [], othersWait: false };
			for (const words of left) this.#carry(words);
			this.#opened = true;
			this.#show({ othersWait });
			if (left.length === 0) return;
			await this.#keep();
			if (read) await this.#send(SENT_CHANGES);
		});
	}

	/** Reads the updates `ids` name, which the page heard of. */
	heard(ids: readonly string[]): Promise<void> {
		return this.#next(async () => {
			const unheld = ids.filter((id) => !this.#updates.has(id));
			if (unheld.length === 0 || this.#followed === undefined) return;
			const taken = await this.#readNamed(this.#followed, unheld);
			if (!taken.ok) this.#refuse(taken);
		});
	}

	/** Reads the draft again and sends what the instance doesn't hold: where the page heard of a write of the text or of its drafts, where its event
	 *  stream opens again, and where the person asks for it after a refusal. */
	again(): Promise<void> {
		return this.#next(async () => {
			await this.#compareWriters();
			if (await this.#readAgain()) await this.#send(SENT_CHANGES);
		});
	}

	/** Writes the draft's text as the record's. The page first sends what the person typed, and states which updates the text holds, so a page that reads an
	 *  update the text lacks adds its words to the text. It then removes the drafts whose words the text holds. Returns whether the record holds the text. */
	// C-DECISION: a person saves a draft, and a timer never does, since a write states who made it.
	// C-DECISION: a save states the updates it holds and no state of the draft. Each page computes the draft of the saved text from that text, so a writer
	// can't give a page a state of their own, and a page adopts no save whose updates don't make the text.
	save(): Promise<boolean> {
		return this.#next(async () => {
			// The page reads the text first, so it writes the level the record is held at now.
			if (!(await this.#readAgain()) || !(await this.#send(DRAFT_CHANGES))) return false;
			const saved = await this.#whileCurrent(async ({ read, state }) => {
				const [{ digest: source }, text] = [itemAt(read.texts, read.texts.length - 1), wordsOf(state.shown)];
				const digest = this.ports.records.digestOf(text);
				if (digest === source) return { ok: true, value: undefined };
				const draft = await this.#started();
				if (!draft.ok) return draft;
				const stated = await this.#write((records) => records.send(draft.value, { nonce: this.ports.newName(), sourceDigest: source, digest, saved: unsavedIn(state) }));
				return stated.ok ? await this.#write((records) => records.save(text, source)) : stated;
			});
			return saved && (await this.#removeDrafts("ended"));
		});
	}

	/** Makes a new record of the draft's text, where saving an edit of the record forks it, and removes the drafts that hold the text, since the record stays as it was
	 *  sent. The page first sends what the person typed. Returns whether the new record was made. */
	fork(): Promise<boolean> {
		return this.#next(async () => {
			if (!(await this.#readAgain()) || !(await this.#send(DRAFT_CHANGES))) return false;
			const forked = await this.#whileCurrent(({ state }) => this.#write((records) => records.fork(wordsOf(state.shown))));
			return forked && (await this.#removeDrafts("open"));
		});
	}

	/** Ends the session, and sends what the person typed last. The device gives the words the instance doesn't hold to the next session of the text from now, as one that opens
	 *  at once: words that both send are one update. */
	end(): void {
		this.#ended = true;
		this.#cancelNext?.();
		this.ports.kept.end();
		void this.#next(() => this.#send(SENT_CHANGES));
	}

	/** Makes `call` once each earlier one has ended. */
	#next<T>(call: () => Promise<T>): Promise<T> {
		const made = this.#calls.then(call);
		// The call's failure is the caller's to state, and the next call is made after it.
		this.#calls = made.catch(() => undefined);
		return made;
	}

	/** Returns `doc`, in which the person types as the client of the next update, and which passes on what they type. */
	#held(doc: Y.Doc): Y.Doc {
		doc.clientID = this.#unsent.client;
		doc.on("update", (change: Uint8Array, origin: unknown) => {
			if (origin === READ) return;
			this.#unsent.type(change);
			void this.#keep();
			this.#show({});
			void this.#compareWriters();
			if (this.view.get().status !== DRAFT_STATUS.refused) this.#sendAfter(this.#unsent.octets < TYPING_OCTETS ? TYPING_PAUSE_MS : 0);
		});
		return doc;
	}

	/** Compares the person that opened the session with the one that writes at the page now, and shows the session as stopped while they differ. Returns why it is stopped. */
	// C-DECISION: the instance records a write as made by whoever's delegation signs it, and a page can read another person's delegations without a reload. So the session compares the two itself, as
	// each letter is typed and before each write.
	async #compareWriters(): Promise<TPageRefusal | undefined> {
		const [typed, now] = await Promise.all([this.ports.kept.writer, this.ports.writer()]);
		const was = this.#stopped;
		this.#stopped = typed === now ? undefined : otherWriterRefusal(typed, now);
		if (was?.error !== this.#stopped?.error) this.#show({ status: DRAFT_STATUS.following, refusal: undefined });
		return this.#stopped;
	}

	/** Makes `write`, a write of the draft's records or of the text, where the person that opened the session writes at the page. Each write that the session makes goes through here. */
	async #write(write: (records: TDraftRecordsPort) => Promise<TReached<void>>): Promise<TReached<void>> {
		const refusal = await this.#compareWriters();
		return refusal === undefined ? await write(this.ports.records) : { ok: false, reached: true, refusal };
	}

	/** Sends the unsent words `ms` milliseconds after the last call of this. */
	#sendAfter(ms: number): void {
		this.#cancelNext?.();
		if (this.#ended) return;
		this.#cancelNext = this.ports.clock.after(ms, () => {
			this.#cancelNext = undefined;
			void this.#next(() => this.#send(SENT_CHANGES));
		});
	}

	/** Reads the text and its drafts, with the updates the page doesn't hold. Returns whether the page follows what it read. */
	async #readAgain(): Promise<boolean> {
		const read = await this.ports.records.read(new Set(this.#updates.keys()));
		if (read.ok) for (const id of this.#updates.keys()) if (!read.value.ids.has(id)) this.#updates.delete(id);
		const taken = read.ok ? this.#take(read.value) : read;
		return taken.ok || this.#refuse(taken);
	}

	/** Reads the updates `ids` name, and adds them to what `followed` read. */
	async #readNamed({ read }: TFollowed, ids: readonly string[]): Promise<TReached<void>> {
		const updates = await this.ports.records.updates(ids);
		return !updates.ok ? updates : this.#take({ ...read, ids: new Set([...read.ids, ...updates.value.map(({ id }) => id)]), updates: updates.value });
	}

	/** Takes what a read found. The device then keeps the words the instance doesn't hold, and no others, since a later session would add the others to a text that holds them. */
	#take(read: TDraftRead): TReached<void> {
		for (const written of read.updates) this.#updates.set(written.id, written);
		const unsent = !this.#unsent.none;
		this.#unsent.drop(read.ids);
		const taken = this.#follow(read);
		if (unsent) void this.#keep();
		return taken;
	}

	/** Adds what a read found to the document. Where the draft no longer holds what the page typed on, as where its text was saved, the document starts
	 *  again from it with the words the instance doesn't hold. */
	#follow(read: TDraftRead): TReached<void> {
		const added = this.#added(read);
		const state = added === undefined ? sharedState(read.texts, [...this.#updates.values()]) : added;
		if ("refused" in state) return refusedHere({ error: state.refused, remedy: PAGE_AGAIN });
		const [octets, before] = [Y.encodeStateAsUpdate(state.shown), this.#shared];
		this.#followed = { read, state, octets };
		if (before === undefined || holdsChangesOf(octets, before)) this.#apply(octets);
		else this.#restart(octets, { base: before, state: Y.mergeUpdates([before, ...this.#unsent.changes]) });
		this.#shared = octets;
		// A refusal of the words the page holds stays shown until the instance takes them.
		this.#show(!this.#unsent.none && this.view.get().status === DRAFT_STATUS.refused ? {} : { status: DRAFT_STATUS.following, refusal: undefined });
		return { ok: true, value: undefined };
	}

	/** Returns the state the page follows with the updates of `read` added, or undefined where they change more than what was typed on the last text, so the state is
	 *  computed again. A page that hears of many updates computes each once. */
	#added({ texts, ids, updates }: TDraftRead): TSharedState | { readonly refused: string } | undefined {
		if (this.#followed === undefined) return undefined;
		const { read, state } = this.#followed;
		const [{ digest }, last] = [itemAt(texts, texts.length - 1), read.texts.at(-1)];
		if (digest !== last?.digest || texts.length !== read.texts.length || [...read.ids].some((id) => !ids.has(id))) return undefined;
		if (updates.some(({ sourceDigest }) => sourceDigest !== digest) || clashingIn(this.#updates.values()).size > 0) return undefined;
		const changes = updates.flatMap(({ id, change }) => (change === undefined ? [] : [{ id, change }]));
		const held = [...this.#updates.values()].reduce((octets, { change }) => octets + (change === undefined ? 0 : change.octets.length), 0);
		const counted = changes.reduce((sum, { change }) => sum + change.changes, state.changes);
		if (counted > DRAFT_CHANGES || held > DRAFT_OCTETS) return { refused: PAST_COMPUTED };
		for (const { change } of changes) Y.applyUpdate(state.shown, change.octets);
		return { ...state, changes: counted, open: [...state.open, ...changes] };
	}

	#apply(change: Uint8Array): void {
		Y.applyUpdate(this.document.get(), change, READ);
	}

	/** Starts the document again from the draft's state `next`, with the words that `typed` adds to its base. */
	#restart(next: Uint8Array, typed: { readonly base: Uint8Array; readonly state: Uint8Array }): void {
		const doc = draftDocument([next]);
		if (!this.#unsent.none) this.#unsent.replace((client) => carryInto(doc, typed, client, CARRIED_PARTS).change);
		this.document.set(this.#held(doc));
	}

	/** Adds the words an ended session left: as it wrote them, where the draft still holds the state they were typed on, and otherwise the same words changed
	 *  in the state the draft holds now. A page that has read no text edits them on the state the session left. */
	#carry({ base, sent, typed }: TKeptWords): void {
		const shared = this.#shared;
		const [arrived, left] = [sent.filter(({ id }) => this.#updates.has(id)), sent.filter(({ id }) => !this.#updates.has(id))];
		const words = { sent: left, ...(typed === undefined ? {} : { typed }) };
		if (shared === undefined || holdsChangesOf(shared, base)) {
			this.#shared = shared ?? base;
			this.#unsent.add(words, [this.#shared]);
			for (const change of [this.#shared, ...this.#unsent.changes]) this.#apply(change);
			return;
		}
		const from = Y.mergeUpdates([base, ...arrived.map(({ change }) => change)]);
		const [doc, name] = [draftDocument([shared, ...this.#unsent.changes]), new UnsentWords(this.ports.newName)];
		name.type(
			carryInto(doc, { base: from, state: Y.mergeUpdates([from, ...left.map(({ change }) => change), ...(typed === undefined ? [] : [typed.change])]) }, name.client, CARRIED_PARTS)
				.change,
		);
		this.#unsent.add({ sent: name.toSend([shared, ...this.#unsent.changes]) }, []);
		this.#apply(Y.encodeStateAsUpdate(doc));
	}

	/** Calls `call` with what the page follows, and reads again and repeats it where it is refused and the text or its draft has changed since.
	 *  Returns whether the instance took it. */
	async #whileCurrent(call: (followed: TFollowed) => Promise<TReached<void>>): Promise<boolean> {
		if (this.#followed === undefined && !(await this.#readAgain())) return false;
		for (let made = 0; made < MOST_CALLS; made++) {
			const followed = this.#followed;
			if (followed === undefined) return false;
			const outcome = await call(followed);
			if (outcome.ok) return true;
			if (!outcome.reached) return this.#refuse(outcome);
			if (!(await this.#readAgain())) return false;
			if (sameText(followed.read, this.#followed?.read)) return this.#refuse(outcome);
		}
		return this.#refuse(refusedHere(CHANGED_EACH_TIME));
	}

	/** Returns the id of the draft that takes the page's updates: the first whose words the text lacks or that was started on it, or one the page starts. */
	async #started(): Promise<TReached<string>> {
		const open = this.#drafts().open[0];
		if (open !== undefined) return { ok: true, value: open };
		const followed = this.#followed;
		if (followed === undefined) throw new Error("the page starts a draft of a text before it has read it");
		const { read } = followed;
		const [id, { digest: sourceDigest }] = [this.ports.newName(), itemAt(read.texts, read.texts.length - 1)];
		const started = await this.#write((records) => records.start(id, sourceDigest));
		if (!started.ok) return started;
		this.#followed = { ...followed, read: { ...read, drafts: [...read.drafts, { id, sourceDigest }] } };
		return { ok: true, value: id };
	}

	/** Returns the ids of the drafts the page reads: those that take updates, and those whose every word the record's text holds. */
	#drafts(): { readonly open: readonly string[]; readonly ended: readonly string[] } {
		if (this.#followed === undefined) return { open: [], ended: [] };
		const { read, state } = this.#followed;
		const texts = new Set(read.texts.slice(state.from).map(({ digest }) => digest));
		const unsaved = new Set(state.open.map(({ id }) => this.#updates.get(id)?.draft));
		const takes = ({ id, sourceDigest }: TDraftRead["drafts"][number]) => texts.has(sourceDigest) || unsaved.has(id);
		const [open, ended] = [read.drafts.filter(takes), read.drafts.filter((draft) => !takes(draft))];
		return { open: open.map(({ id }) => id), ended: ended.map(({ id }) => id) };
	}

	/** Sends the words the instance doesn't hold, to a draft that then holds at most `most` changes. Returns whether the instance holds them. */
	async #send(most: number): Promise<boolean> {
		if (this.#unsent.none) return true;
		return await this.#whileCurrent(async ({ octets }) => {
			this.#joinTyped(octets);
			for (const words of [...this.#unsent.toSend([octets])]) {
				const written = await this.#sendWords(words, most);
				if (!written.ok) return written;
			}
			return { ok: true, value: undefined };
		});
	}

	/** Takes what the person typed as one change, and types what comes next as another client. Where it replaces more parts of the text than an update may, the document
	 *  starts again with the text from the first to the last as one part. */
	#joinTyped(octets: Uint8Array): void {
		const words = this.#unsent.toSend([octets]);
		this.document.get().clientID = this.#unsent.client;
		if (words.every((typed) => changesIn(typed) <= TEXT_DRAFT_UPDATE_CHANGES)) return;
		this.#restart(octets, { base: octets, state: Y.mergeUpdates([octets, ...this.#unsent.changes]) });
		this.#unsent.toSend([octets]);
		this.document.get().clientID = this.#unsent.client;
		// The device keeps the words under the id they are sent by, so a page that closes before the instance responds leaves none under another.
		void this.#keep();
	}

	async #sendWords(words: TTypedWords, most: number): Promise<TReached<void>> {
		const { id, change } = words;
		if (change.length > TEXT_DRAFT_UPDATE_OCTETS) return refusedHere(MOST_OCTETS);
		const followed = this.#followed;
		if (followed === undefined || followed.state.changes + changesIn(words) > most) return refusedHere(MOST_CHANGES);
		const draft = await this.#started();
		if (!draft.ok) return draft;
		const { texts } = followed.read;
		const sourceDigest = itemAt(texts, texts.length - 1).digest;
		const written = await this.#write((records) => records.send(draft.value, { nonce: id, sourceDigest, update: base64url(change) }));
		if (!written.ok) return written;
		// The page reads the update as every page does, with its time and its writer, which the instance states.
		return await this.#readNamed(this.#followed ?? followed, [id]);
	}

	#keep(): Promise<void> {
		return this.ports.kept.keep(this.#shared === undefined ? undefined : this.#unsent.keptOn(this.#shared));
	}

	/** Reads the text again, and removes the drafts `which` names, each with its updates: those whose words the saved text holds, or those that take updates, whose words a
	 *  fork holds. Where the instance refuses a removal, the text stays saved and the refusal is shown. */
	async #removeDrafts(which: "ended" | "open"): Promise<boolean> {
		if (!(await this.#readAgain())) return true;
		for (const id of this.#drafts()[which]) {
			const removed = await this.#write((records) => records.remove(id));
			if (!removed.ok) {
				this.#show({ refusal: removed.refusal });
				return true;
			}
		}
		await this.#readAgain();
		return true;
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
		const updates = [...this.#updates.values()].sort((a, b) => a.generatedAtTime.localeCompare(b.generatedAtTime));
		const doc = this.document.get();
		const [texts, clashing] = [this.#followed?.read.texts, this.#followed?.state.clashing];
		this.view.set({
			...this.view.get(),
			held: this.#opened && this.#shared !== undefined && this.#stopped === undefined,
			writers: [...new Set(updates.flatMap(({ change, writer }) => (change === undefined ? [] : (writer ?? []))))],
			unsent: !this.#unsent.none,
			unsaved: texts !== undefined && wordsOf(doc) !== lineFeeds(itemAt(texts, texts.length - 1).content),
			unreadable: updates.filter(({ id, change, save }) => (change === undefined && save === undefined) || clashing?.has(id) === true).map(({ id }) => id),
			incomplete: lacksChange(doc),
			...changed,
			...(this.#stopped === undefined ? {} : { status: DRAFT_STATUS.stopped, refusal: this.#stopped }),
		});
	}
}

/** Returns how many changes the words of an update hold. Throws where the page typed something that isn't a change of the text. */
function changesIn({ id, change }: TTypedWords): number {
	const stated = draftChangeIn(change, draftClientOf(id), Number.MAX_SAFE_INTEGER);
	if ("refused" in stated) throw new Error(`the page typed what isn't a change of the draft's text: ${stated.refused}`);
	return stated.changes;
}

/** The refusal of a call the page doesn't make, for the reason `refusal` states. */
const refusedHere = (refusal: TPageRefusal): TNotTaken => ({ ok: false, reached: true, refusal });

/** Whether two reads found the same texts and the same drafts of them, so a call that the first read made wasn't refused for a change between them. */
const sameText = (one: TDraftRead, other: TDraftRead | undefined): boolean =>
	other !== undefined &&
	one.texts.length === other.texts.length &&
	one.texts.at(-1)?.digest === other.texts.at(-1)?.digest &&
	one.drafts.map(({ id }) => id).join() === other.drafts.map(({ id }) => id).join();
