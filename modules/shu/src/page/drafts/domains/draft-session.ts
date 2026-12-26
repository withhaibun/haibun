/** What a page states of a text that it edits with others (collab-crdt.md): the text, the words it holds, and how they stand with the instance. */
import type { AccessLevel } from "@haibun/core/lib/domains/access-levels.js";
import { REVISION_LABEL } from "@haibun/core/lib/domains/record-labels.js";
import { recordKey, type TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import type { TPageRefusal } from "../../domains/refusal.js";

/** The text a draft changes, and who reads the draft: the record that holds the text, the content field that holds it, the Body that
 *  holds it for the record, and the level the draft's records are written at. */
export type TDraftedText = { readonly record: TRecordName; readonly field: string; readonly body: string; readonly accessLevel: AccessLevel };

/** The type of the record that keeps a text which a save replaces. */
export const REPLACED_TEXT_LABEL = REVISION_LABEL;

/** Whether a draft of `one` is a draft of `other`. */
export const isSameText = (one: TDraftedText, other: TDraftedText): boolean =>
	one.body === other.body && one.accessLevel === other.accessLevel && one.field === other.field && recordKey(one.record) === recordKey(other.record);

/** How a page's words stand with the instance: not read yet; followed, each update sent and heard; kept on the device while the instance
 *  doesn't respond; kept there since the instance refused them; or kept there for the person that typed them, since another writes at the page now. */
export const DRAFT_STATUS = { opening: "opening", following: "following", unreachable: "unreachable", refused: "refused", stopped: "stopped" } as const;
export type TDraftStatus = (typeof DRAFT_STATUS)[keyof typeof DRAFT_STATUS];

/** What the editor states of the page's words, by how they stand with the instance. */
export const DRAFT_SAID: Readonly<Record<TDraftStatus, string>> = {
	[DRAFT_STATUS.opening]: "Reading the draft…",
	[DRAFT_STATUS.following]: "Everyone who edits this text sees each change.",
	[DRAFT_STATUS.unreachable]: "The site doesn't respond. This device keeps what you type, and sends it once the site responds.",
	[DRAFT_STATUS.refused]: "The site refused your last change. This device keeps what you typed, and you can copy it from the editor.",
	[DRAFT_STATUS.stopped]: "Another person writes at this page now, so the words typed here are neither shown nor sent.",
};
/** What the editor states where the record holds the draft's text. */
export const NOTHING_UNSAVED = "The record holds this text.";

/** What an editor states beside the text. */
export type TDraftView = {
	readonly status: TDraftStatus;
	/** Whether the page holds the text for the person that writes at it, so they can edit it. */
	readonly held: boolean;
	/** Why the instance didn't take the page's last call, with its remedy. */
	readonly refusal?: TPageRefusal;
	/** The principals whose updates the draft holds, in the order of their first. */
	readonly writers: readonly string[];
	/** Whether the page holds words that the instance doesn't. */
	readonly unsent: boolean;
	/** Whether the text of the draft differs from the text the record holds. */
	readonly unsaved: boolean;
	/** The ids of the updates that the page left out: those that aren't a change of the text by the client their id names, and those whose ids name one client. */
	readonly unreadable: readonly string[];
	/** Whether the device keeps words of this text that another person typed at this browser, which this page neither shows nor sends. */
	readonly othersWait: boolean;
	/** Whether the draft lacks a change that another was made on, so some of its words aren't shown. */
	readonly incomplete: boolean;
};
