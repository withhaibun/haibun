/**
 * The ask's ports: what reading and following a conversation reads and writes, and what sending a turn reads and writes.
 */
import type { TAction } from "@haibun/core/lib/domains/actions.js";
import type { ICell } from "@haibun/core/lib/machines/cell.js";
import type { Machine } from "@haibun/core/lib/machines/machine.js";
import type { AccessQueryLevel } from "@haibun/core/lib/domains/resources.js";
import type { TClock, TConduit, TLiveReads } from "../ports.js";
import type { TBatchedEvents } from "../pipelines/batched-events.js";
import type { TSubjectEvent } from "../machines/current-subject.js";
import type { TRecord } from "../domains/current-subject.js";
import type { TConversationEvent, TConversationState } from "./domains/conversation.js";
import type { TConversation } from "./derivations/ask-steps.js";
import type { TDelegationTo } from "../authority/delegation/pipelines/delegate.js";
import type { TTurnAgent } from "@haibun/core/lib/conversation/domains/conversation.js";

/** What reading and following a conversation reads and writes: the conversation, the turns the page read of each session,
 *  the read of actuality's steps, the conversation the reader chose of those the steps offer, the conduit, actuality's stream
 *  where the page has one, the page's live reads, the active record's scopes, the page's read level, the session the page's route names, and the report of a failure. */
export type TConversationScope = {
	conversation: Machine<TConversationState, TConversationEvent>;
	sessionsRead: ICell<Readonly<Record<string, number>>>;
	readSteps: () => Promise<unknown>;
	chosen: () => TConversation | undefined;
	conduit: () => TConduit;
	streams: () => boolean;
	batched: (events: TBatchedEvents) => () => void;
	live: () => TLiveReads;
	subject: (event: TSubjectEvent) => void;
	/** Drops a record the instance doesn't hold from every scope. */
	forget: (record: TRecord) => void;
	readLevel: () => AccessQueryLevel;
	address: (session: string | null) => void;
	report: (message: string) => void;
};

/** What reading and allowing an agent reads and writes: the conversation the reader chose, the conduit, whether the deployment verifies delegations, the delegation the page signs, the actions the page holds and may
 *  grant, the page's origin, the clock, and each agent the page read, by the target that names it, with the grants to it in force. */
export type TGrantScope = Pick<TConversationScope, "chosen" | "conduit"> & {
	verifiesDelegations: () => boolean;
	delegate: (to: TDelegationTo) => Promise<Record<string, unknown>>;
	holds: () => readonly TAction[];
	may: (action: string) => boolean;
	origin: () => string;
	clock: TClock;
	agents: ICell<Readonly<Record<string, TTurnAgent>>>;
};

/** What sending a turn reads and writes, beside a conversation's scope and what the page allows its agent. The clock paces a turn's text to the page's frames. */
export type TTurnScope = TConversationScope &
	TGrantScope & {
		/** Notes a call of a turn the page sent, by its record's id, as the turn's stream reports it. */
		called: (recordId: string) => void;
	};
