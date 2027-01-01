/**
 * The ask's composition root: the one conversation machine every bundle on the page shares, the question the reader is
 * writing, the turns the page read of each session, and the agents it read.
 */
import type { TTurnAgent } from "@haibun/core/lib/conversation/domains/conversation.js";
import { SharedCell } from "../adapters/shared-cell.js";
import { Machine, type TMove } from "@haibun/core/lib/machines/machine.js";
import type { TConversationEvent, TConversationState } from "./domains/conversation.js";
import { CARRIES_NOTHING, type TQuestionCarries } from "./domains/question-draft.js";
import { CLOSED_CONVERSATION, transition } from "./machines/conversation.js";

declare global {
	interface TShuPageCells {
		conversation: TConversationState;
		"conversation:moves": TMove<TConversationState, TConversationEvent> | null;
		askDraft: string;
		askCarries: TQuestionCarries;
		sessionsRead: Readonly<Record<string, number>>;
		agentsRead: Readonly<Record<string, TTurnAgent>>;
	}
}

/** The conversation machine's one instance, whose state and moves are cells every view in every bundle reads and follows. */
export const conversationMachine = new Machine(new SharedCell("conversation", CLOSED_CONVERSATION), new SharedCell("conversation:moves", null), transition);

/** The question the reader is writing. The page holds it while the ask pane closes and opens again, and while the actions
 *  bar changes mode. */
export const askDraft = new SharedCell("askDraft", "");
/** What that question carries besides its text. */
export const askCarries = new SharedCell("askCarries", CARRIES_NOTHING);

/**
 * The number of turns this page last read of each session, while the page is open. A session the reader opened counts as
 * read. The list shows the turns each session gained since this page last read it, and a session this page hasn't read
 * counts every turn as gained. A view reads the map as a signal, so opening a session updates the list.
 */
export const sessionsRead = new SharedCell("sessionsRead", {});

/** Each agent this page read, by the target that names it, with the grants to it in force that the page's key signed. */
export const agentsRead = new SharedCell("agentsRead", {});
