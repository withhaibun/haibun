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
import type { THeldTurn } from "./derivations/held-turn.js";
import type { TPermissionDecision, TTurnDelegation } from "../../domains/schemas.js";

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

/** What a page keeps beside its key, which outlives a reload. */
export type TKept = { read(name: string): Promise<unknown>; keep(name: string, value: unknown): Promise<void> };

/** The delegations a page holds for its turns, by the conversation each is for. */
export type THeldTurns = Map<string, THeldTurn>;

/** What the page allows its turns: the store it is kept in, and the actions as the page holds them. */
export type TAllowanceScope = {
	kept: TKept;
	allowed: ICell<readonly string[]>;
	decisions: ICell<readonly TPermissionDecision[]>;
	delegations: ICell<readonly TTurnDelegation[]>;
	reading: { read?: Promise<void>; decisions: { read?: Promise<void> }; delegations: { read?: Promise<void> } };
};

/** What sending a turn reads and writes, beside a conversation's scope: whether the deployment verifies delegations, the
 *  delegation the page signs, the actions the page holds and may grant, what the reader allowed its turns, the page's
 *  origin, the clock that paces a turn's text to the page's frames, and the delegations the page holds for its turns. */
export type TTurnScope = TConversationScope & {
	verifiesDelegations: () => boolean;
	delegate: (to: TDelegationTo) => Promise<Record<string, unknown>>;
	holds: () => readonly TAction[];
	may: (action: string) => boolean;
	allowance: () => Promise<readonly string[]>;
	origin: () => string;
	clock: TClock;
	held: THeldTurns;
	/** Notes a call of a turn the page sent, by its record's id, as the turn's stream reports it. */
	called: (recordId: string) => void;
	/** Keeps a delegation a turn carried, as evidence of what it was permitted. */
	keepDelegation: (delegation: TTurnDelegation) => Promise<void>;
};
