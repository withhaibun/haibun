/** What a page states of a text that it edits with others (collab-crdt.md): the text, the words it holds, and how they stand with the instance. */
import type { AccessLevel } from "@haibun/core/lib/domains/access-levels.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import type { TPageRefusal } from "../../domains/refusal.js";

/** The text a draft changes, and who reads the draft: the record that holds the text, the content field that holds it, the Body that
 *  holds it for the record, and the level the draft's records are written at. */
export type TDraftedText = { readonly record: TRecordName; readonly field: string; readonly body: string; readonly accessLevel: AccessLevel };

/** How a page's words stand with the instance: not read yet; followed, each update sent and heard; kept on the device while the instance
 *  doesn't respond; or kept there since the instance refused them. */
export const DRAFT_STATUS = { opening: "opening", following: "following", unreachable: "unreachable", refused: "refused" } as const;
export type TDraftStatus = (typeof DRAFT_STATUS)[keyof typeof DRAFT_STATUS];

/** What an editor states beside the text. */
export type TDraftView = {
	readonly status: TDraftStatus;
	/** Whether the page holds the text, so a person can edit it. */
	readonly held: boolean;
	/** Why the instance didn't take the page's last call, with its remedy. */
	readonly refusal?: TPageRefusal;
	/** The principals whose updates the draft holds, in the order of their first. */
	readonly writers: readonly string[];
	/** Whether the page holds words that the instance doesn't. */
	readonly unsent: boolean;
	/** Whether the text of the draft differs from the text the record holds. */
	readonly unsaved: boolean;
	/** The ids of the updates whose octets aren't a change of the text, which the page left out. */
	readonly unreadable: readonly string[];
	/** Whether the draft lacks a change that another was made on, so some of its words aren't shown. */
	readonly incomplete: boolean;
	/** How many other drafts of the text the page reads at the draft's level, each started from another text. */
	readonly others: number;
};
