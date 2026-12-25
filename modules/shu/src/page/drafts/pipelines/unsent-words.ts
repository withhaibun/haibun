/**
 * What a person typed that no update the instance holds states yet (collab-crdt.md): the words sent or about to be sent, each under the id of
 * its update, and those typed since. The id names the client that writes the words, so words that were once sent under an id keep both, and what
 * is typed after them is written by another client.
 */
import * as Y from "yjs";
import { draftClientOf } from "@haibun/core/lib/domains/draft-change.js";
import { joinedChange } from "../derivations/draft-state.js";
import type { TKeptWords, TTypedWords } from "../ports.js";

export class UnsentWords {
	/** The words that may have been sent, in the order they were typed. */
	#sent: TTypedWords[] = [];
	/** The changes typed since, one for each key. */
	#typed: Uint8Array[] = [];
	#id: string;

	constructor(private readonly newId: () => string) {
		this.#id = newId();
	}

	/** The client that writes what the person types next. */
	get client(): number {
		return draftClientOf(this.#id);
	}

	get none(): boolean {
		return this.#sent.length === 0 && this.#typed.length === 0;
	}

	/** The octets typed since the words were last sent. */
	get octets(): number {
		return this.#typed.reduce((octets, { length }) => octets + length, 0);
	}

	/** The changes in order. */
	get changes(): readonly Uint8Array[] {
		return [...this.#sent.map(({ change }) => change), ...this.#typed];
	}

	/** The words as the device keeps them on `base`, or undefined where the person typed none. */
	keptOn(base: Uint8Array): TKeptWords | undefined {
		return this.none ? undefined : { base, sent: [...this.#sent], ...(this.#typed.length === 0 ? {} : { typed: { id: this.#id, change: Y.mergeUpdates(this.#typed) } }) };
	}

	type(change: Uint8Array): void {
		this.#typed.push(change);
	}

	/** Adds words that an ended session kept, before those typed next. `states` are what the session's words are typed on. */
	add({ sent, typed }: Omit<TKeptWords, "base">, states: readonly Uint8Array[]): void {
		this.#sent.push(...sent);
		if (typed !== undefined) this.#join(typed.id, [typed.change], states);
	}

	/** Returns the words as the changes to send, in order, on `states`. What was typed since the last call is joined into one. */
	toSend(states: readonly Uint8Array[]): readonly TTypedWords[] {
		if (this.#typed.length > 0) {
			this.#join(this.#id, this.#typed, states);
			this.#typed = [];
			this.#id = this.newId();
		}
		return this.#sent;
	}

	/** Adds the changes `typed` as one, under `id`, which is sent as it is however often. */
	#join(id: string, typed: readonly Uint8Array[], states: readonly Uint8Array[]): void {
		const change = joinedChange([...states, ...this.#sent.map((words) => words.change)], typed);
		if (change !== undefined) this.#sent.push({ id, change });
	}

	/** Leaves out the words that the instance holds under one of `ids`. */
	drop(ids: ReadonlySet<string>): void {
		this.#sent = this.#sent.filter(({ id }) => !ids.has(id));
	}

	/** Takes `change` in place of every word, written by the client that types next. */
	replace(change: (client: number) => Uint8Array): void {
		this.#sent = [];
		this.#id = this.newId();
		this.#typed = [change(this.client)];
	}
}
