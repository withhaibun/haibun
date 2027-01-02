/**
 * A conversation as the page holds it: the open session and the turn this page sends.
 *
 * A conversation is a session. A session groups turns under a first turn, and each turn's question record names the
 * turn. A conversation's status is closed, opening or open. It is opening while the store reads a session back. A first
 * question opens a conversation without a session. Actuality's record of that question then names the session.
 *
 * The page's turn has the status `asking` until actuality starts its step. Its status is then `running`. The request
 * stream carries the running turn's text, its status lines and the notes it records. The turn ends as completed,
 * failed or stopped. One turn of this page is in flight at a time, whatever conversation is open.
 */
import type { TStepAllowed, TStepRequest, TRefusedCall } from "@haibun/core/lib/step-stream-context.js";
import type { TCalled } from "@haibun/core/lib/domains/called.js";
import { type TSessionTurn } from "@haibun/core/lib/conversation/domains/conversation.js";
import { TURN_STATUS, type TChatStatus } from "@haibun/core/lib/conversation/domains/turn-status.js";
import { type TContextPattern } from "@haibun/core/lib/conversation/domains/context-patterns.js";
import { EARL_LABEL } from "@haibun/core/lib/domains/earl.js";
import { STATUS } from "@haibun/core/lib/domains/protocol.js";
import { DENOTES, type TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import type { TStatedGrant } from "@haibun/core/lib/domains/stated-grant.js";
import type { TRecord } from "../../domains/current-subject.js";
import type { TPageRefusal } from "../../domains/refusal.js";

/** What a reader decided of a step a turn needed: the permission they signed for it, or none where they declined it. */
export type TStepDecision = { allowed: TStepAllowed; grant?: TStatedGrant };

/** What the page holds of a turn that its records don't. `progress` holds its latest status line, which its response shows while it runs. `context` holds the
 *  lines it sent, and `refused` each call it was refused, once by its step and its arguments, and `decided` what its reader decided of each step it needed. `refusal` holds
 *  the refusal that ended it, with its cause and its remedy, where its request was refused. */
type TTurnStated = { progress: string; context: string[]; refused: TRefusedCall[]; requested: TStepRequest[]; decided: TStepDecision[]; refusal?: TPageRefusal };
export const NOTHING_STATED: TTurnStated = { progress: "", context: [], refused: [], requested: [], decided: [] };

/** What tells the steps a turn needs apart: the agent, where it isn't the turn's own, and the step. */
export const stepKey = ({ agent, step }: TStepAllowed): string => `${agent?.id ?? ""} ${step}`;

/** A turn as the store reads it back or as this page sends it, with what it emitted while it ran, and the assertion set it reads
 *  under, which is null where it reads none. Its question's record names it. A turn this page sends has a null `askId` until actuality records its question. The store's read states the
 *  calls of every turn. The page's own turn adds each call its stream reports while it runs, until a read of the ended
 *  turn replaces them. */
export type TTurn = Omit<TSessionTurn, "askId"> & { askId: string | null; assuming: TIndividualAddress | null } & TTurnStated;

/** The turn this page sends. It adds the turn's session, the id the page made for the session it starts, the target it asks, which names its agent, and the reason a reader gave to stop it. The session is
 *  null for a first turn until actuality records its question. */
export type TAskedTurn = TTurn & { session: string | null; started?: string; target: string; stoppedBy: string };

export type TConversationState = {
	status: "closed" | "opening" | "open";
	session: string | null;
	turns: TTurn[];
	/** The turn this page sent last, in flight or ended. It is null before the page sends a turn. */
	asked: TAskedTurn | null;
};

export type TConversationEvent =
	| { type: "open"; session: string }
	| { type: "read"; session: string; turns: TSessionTurn[] }
	| { type: "failed"; session: string }
	| { type: "close" }
	| { type: "ask"; prompt: string; patterns: TContextPattern[]; session?: string; started?: string | undefined; inReplyTo?: string; target: string }
	| { type: "started" }
	| { type: "text"; piece: string }
	| { type: "status"; line: string }
	| { type: "context"; lines: string[] }
	| { type: "called"; calls: TCalled[] }
	| { type: "recorded"; record: TRecord }
	| { type: "refused"; call: TRefusedCall }
	| { type: "requested"; request: TStepRequest }
	| { type: "decide"; decided: TStepDecision[] }
	| { type: "stop"; reason: string }
	| { type: "ended" }
	| { type: "erred"; refusal: TPageRefusal };
export type TConversationEventType = TConversationEvent["type"];
/** The events a turn's request raises. They move the page's turn whatever conversation is open. */
export const REQUEST_EVENTS = [
	"started",
	"text",
	"status",
	"context",
	"called",
	"recorded",
	"refused",
	"requested",
	"stop",
	"ended",
	"erred",
] as const satisfies readonly TConversationEventType[];
export type TRequestEvent = Extract<TConversationEvent, { type: (typeof REQUEST_EVENTS)[number] }>;
/** Every event: the conversation's own events and its turn's request events. */
export const CONVERSATION_EVENTS = ["open", "read", "failed", "close", "ask", "decide", ...REQUEST_EVENTS] as const satisfies readonly TConversationEventType[];

/** The refusal of a question sent while a turn is in flight. */
export const TURN_IN_FLIGHT = "a turn is running; wait for its response or stop it";
/** The refusal of a question sent while the store reads the conversation back. */
export const CONVERSATION_OPENING = "the conversation is still opening; ask once its turns are shown";
/** The error of a turn whose stream ended before actuality started its step. */
export const NOT_STARTED = "the stream ended before actuality started the turn's step";
/** What a response states that its turn does before the turn emits a status line. */
export const SENDING = "Sending the question…";
/** The key of a turn whose question actuality hasn't recorded. A new question replaces such a turn, so one key is enough. */
export const PENDING_TURN = "pending";

/** Whether a turn with the status was sent and hasn't ended. A turn without a status isn't in flight. */
export function inFlight(status: TChatStatus | undefined): boolean {
	return status === TURN_STATUS.asking || status === STATUS.running;
}

/** Whether a turn ended between two of its statuses. */
export function turnEnded(before: TChatStatus | undefined, after: TChatStatus | undefined): boolean {
	return inFlight(before) && !inFlight(after);
}

/** The stop reason of a turn the reader stopped. */
export const STOPPED_BY_THE_READER = "stopped by the person who asked";

// X-DECISION: a turn's envelope doesn't state a hypothesis, so a branch's set is the assertion set its question names among its records,
// or else the set the turn it replies to runs under.
/** Returns the assertion set a turn with the records `patterns`, replying to a turn that runs under `parent`, runs under: the first set the
 *  patterns name as an individual, or else `parent`. Null where neither names one. */
export function assumingOf(patterns: readonly TContextPattern[], parent: TIndividualAddress | null): TIndividualAddress | null {
	const set = patterns.find((pattern) => pattern.kind === DENOTES.individual && pattern.persistedAs === EARL_LABEL.assertionSet);
	return set !== undefined && set.kind === DENOTES.individual ? { persistedAs: set.persistedAs, id: set.id } : parent;
}
