/**
 * What a page's session of a draft calls: the records of the draft on the instance, and the words the device keeps until the instance holds
 * them.
 */
import type { TPageRefusal } from "../domains/refusal.js";
import type { TTextDraft, TTextDraftUpdate } from "@haibun/core/lib/domains/text-draft.js";
import type { THeldText } from "./derivations/draft-state.js";

/** What a call of the instance returned: its value, or the refusal, with whether the instance was reached. */
export type TReached<T> = { readonly ok: true; readonly value: T } | TNotTaken;

/** A call the instance didn't take: its refusal, or the failure to reach it. */
export type TNotTaken = { readonly ok: false; readonly reached: boolean; readonly refusal: TPageRefusal };

/** An update as the page reads it: its fields, and the principal that wrote it, which the store states where the writer proved a key. */
export type TWrittenUpdate = Pick<TTextDraftUpdate, "id" | "sourceDigest" | "digest" | "update" | "generatedAtTime"> & { readonly writer?: string };

/** The records of a text and of its draft, as one read found them. */
export type TDraftRead = {
	/** The texts the record held since the draft started, in order, and last the one it holds. */
	readonly texts: readonly THeldText[];
	/** The draft the page edits: the earliest whose first text the page reads. */
	readonly draft?: Pick<TTextDraft, "id" | "sourceDigest" | "generatedAtTime">;
	/** How many other drafts of the text the page reads at the same level. */
	readonly others: number;
	/** The updates of the draft that `held` doesn't hold. */
	readonly updates: readonly TWrittenUpdate[];
};

/** The records of one text's draft on the instance. Each call is one the page's key makes, which the instance refuses where the key doesn't hold it. */
export type TDraftRecordsPort = {
	/** Reads the text and its draft, with each update whose id `held` doesn't name. */
	read(held: ReadonlySet<string>): Promise<TReached<TDraftRead>>;
	/** Reads the updates of the draft `draft` that `ids` name. */
	updates(draft: string, ids: readonly string[]): Promise<TReached<readonly TWrittenUpdate[]>>;
	/** Creates the draft of the text whose digest is `sourceDigest`. A draft that another page created on the same text is that draft. */
	start(sourceDigest: string): Promise<TReached<void>>;
	/** Writes an update of the draft `draft`, and returns its id. */
	send(draft: string, update: Pick<TTextDraftUpdate, "sourceDigest" | "digest" | "update">): Promise<TReached<string>>;
	/** Writes `text` as the record's, where the record holds the text whose digest is `replacing`. */
	save(text: string, replacing: string): Promise<TReached<void>>;
	/** Removes the update `id` names. */
	remove(id: string): Promise<TReached<void>>;
	/** Returns the digest the record's text has once `text` is saved. */
	digestOf(text: string): string;
};

/** The words a page session holds of a draft that the instance doesn't: the shared state they were typed on, the state that holds them, and
 *  the change that holds them alone. */
export type TKeptWords = { readonly base: Uint8Array; readonly state: Uint8Array; readonly unsent: Uint8Array };

/** The device's store of the words of one text's draft at one level. The browser empties it where a person clears the site's data. */
export type TKeptWordsPort = {
	/** Keeps `words` as this session's, in place of what it kept before and of the words it took, in one transaction, or keeps none where they are undefined. */
	keep(words: TKeptWords | undefined): Promise<void>;
	/** Returns the words kept by sessions that have ended, as by a page that was closed before it reached the instance. The device keeps them until this
	 *  session next keeps its own. */
	takeLeft(): Promise<readonly TKeptWords[]>;
	/** Ends the session, whose kept words the next session of the text takes. */
	end(): void;
};
