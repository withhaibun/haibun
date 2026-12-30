/**
 * What a page's session of a draft calls: the records of the draft on the instance, and the words the device keeps until the instance holds
 * them.
 */
import type { TPageRefusal } from "../domains/refusal.js";
import type { TTextDraft, TTextDraftUpdate } from "@haibun/core/lib/domains/text-draft.js";
import type { TDraftUpdate, THeldText } from "./derivations/draft-state.js";

/** What a call of the instance returned: its value, or the refusal, with whether the instance was reached. */
export type TReached<T> = { readonly ok: true; readonly value: T } | TNotTaken;

/** A call the instance didn't take: its refusal, or the failure to reach it. */
export type TNotTaken = { readonly ok: false; readonly reached: boolean; readonly refusal: TPageRefusal };

/** An update as the page reads it: its draft, what it states, and the principal that wrote it, which the store states where the writer proved a key. */
export type TWrittenUpdate = TDraftUpdate & { readonly draft: string; readonly writer?: string };

/** What a page writes of an update, under the id the page gives it: a change, or the save of a text with the updates it holds. */
export type TSentUpdate = Pick<TTextDraftUpdate, "nonce" | "sourceDigest" | "update" | "digest" | "saved">;

/** The records of a text and of its drafts, as one read found them. */
export type TDraftRead = {
	/** The texts the record held since the first that an update was written on, in order, and last the one it holds. */
	readonly texts: readonly THeldText[];
	/** The drafts of the text at the page's level, in the order of their ids. */
	readonly drafts: readonly Pick<TTextDraft, "id" | "sourceDigest">[];
	/** The ids of the updates of the text at that level. */
	readonly ids: ReadonlySet<string>;
	/** The updates of `ids` that the page didn't hold. */
	readonly updates: readonly TWrittenUpdate[];
};

/** The records of one text's drafts on the instance. Each call is one the page's key makes, which the instance refuses where the key doesn't hold it. */
export type TDraftRecordsPort = {
	/** Reads the text and its drafts, with each update whose id `held` doesn't name. */
	read(held: ReadonlySet<string>): Promise<TReached<TDraftRead>>;
	/** Reads the updates that `ids` name, apart from those of another text or level. */
	updates(ids: readonly string[]): Promise<TReached<readonly TWrittenUpdate[]>>;
	/** Creates a draft of the text whose digest is `sourceDigest`, under the id `id`. */
	start(id: string, sourceDigest: string): Promise<TReached<void>>;
	/** Writes an update of the draft `draft`. An update that the instance holds under its id is that update. */
	send(draft: string, update: TSentUpdate): Promise<TReached<void>>;
	/** Writes `text` as the record's, where the record holds the text whose digest is `replacing`. */
	save(text: string, replacing: string): Promise<TReached<void>>;
	/** Makes a new record of `text` that replies where the text's record did, where saving an edit of the record forks it. */
	fork(text: string): Promise<TReached<void>>;
	/** Removes the draft `id` names, with its updates. */
	remove(id: string): Promise<TReached<void>>;
	/** Returns the digest the record's text has once `text` is saved. */
	digestOf(text: string): string;
};

/** Words that a person typed between two pauses, with the id of the update that states them, which names their client. */
export type TTypedWords = { readonly id: string; readonly change: Uint8Array };

/** The words a page session holds of a draft that the instance may not: the state of the draft they were typed on, those that may have been sent, in order,
 *  and those typed since. */
export type TKeptWords = { readonly base: Uint8Array; readonly sent: readonly TTypedWords[]; readonly typed?: TTypedWords };

/** What ended sessions left of a draft: the words of this session's writer, and whether words that another typed at this browser wait there for them. */
export type TLeftWords = { readonly words: readonly TKeptWords[]; readonly othersWait: boolean };

/** The device's store of the words that one writer typed in one text's draft at one level. The browser empties it where a person clears the site's data. */
export type TKeptWordsPort = {
	/** Who types in this session: the principal that wrote at the page as the session opened. */
	readonly writer: Promise<string>;
	/** Keeps `words` as this session's, in place of what it kept before and of the words it took, in one transaction, or keeps none where they are undefined. */
	keep(words: TKeptWords | undefined): Promise<void>;
	/** Returns the words that ended sessions of the same writer kept at the draft's level or a wider one, as a page that was closed before it reached the instance. The device
	 *  keeps them until this session next keeps its own. */
	takeLeft(): Promise<TLeftWords>;
	/** Ends the session, whose kept words the next session of the text takes. */
	end(): void;
};
