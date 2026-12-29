/**
 * The ask's composition root: the one conversation machine every bundle on the page shares, the question the reader is
 * writing, the turns the page read of each session, and what the page allows its turns and the store that keeps it.
 */
import type { TAction } from "@haibun/core/lib/domains/actions.js";
import { pagePinned } from "../adapters/page-held.js";
import { SharedCell } from "../adapters/shared-cell.js";
import { Machine, type TMove } from "@haibun/core/lib/machines/machine.js";
import { pageKeyStore } from "../authority/root.js";
import type { TConversationEvent, TConversationState } from "./domains/conversation.js";
import { CARRIES_NOTHING, type TQuestionCarries } from "./domains/question-draft.js";
import { CLOSED_CONVERSATION, transition } from "./machines/conversation.js";
import type { TAllowanceScope, THeldTurnHolder, TKept } from "./ports.js";
import type { TPermissionDecision, TTurnDelegation } from "../../domains/schemas.js";

const ALLOWANCE_KEY = "__SHU_TURN_ALLOWANCE__";
const HELD_TURN_KEY = "__SHU_HELD_TURN__";

declare global {
	interface TShuPageValues {
		[ALLOWANCE_KEY]: TAllowanceScope["reading"];
		[HELD_TURN_KEY]: THeldTurnHolder;
	}
	interface TShuPageCells {
		conversation: TConversationState;
		"conversation:moves": TMove<TConversationState, TConversationEvent> | null;
		askDraft: string;
		askCarries: TQuestionCarries;
		sessionsRead: Readonly<Record<string, number>>;
		turnAllowance: readonly TAction[];
		turnDecisions: readonly TPermissionDecision[];
		turnDelegations: readonly TTurnDelegation[];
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

/** The actions this page allows its turns, once read from its store. */
export const turnAllowance = new SharedCell("turnAllowance", []);
/** The reader's decisions on turns' authority, once read from the page's store. */
export const turnDecisions = new SharedCell("turnDecisions", []);
/** The delegations the page's turns carried, once read from the page's store. */
export const turnDelegations = new SharedCell("turnDelegations", []);

/** What the page keeps beside its key. */
const kept = (): TKept => {
	const store = pageKeyStore();
	return { read: (name) => store.read(name), keep: (name, value) => store.keep(name, value) };
};

/** The delegation the page holds for its turns, one per page. */
export const heldTurn = (): THeldTurnHolder => pagePinned(HELD_TURN_KEY, () => ({}));

/** What the page allows its turns, kept in its store and held in a cell, read once per page. */
export const allowanceScope = (): TAllowanceScope => ({
	kept: kept(),
	allowed: turnAllowance,
	decisions: turnDecisions,
	delegations: turnDelegations,
	reading: pagePinned(ALLOWANCE_KEY, () => ({ decisions: {}, delegations: {} })),
});
