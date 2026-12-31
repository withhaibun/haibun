/**
 * The conversation as the views and a deployment's views read it: the conversation's state and its events, the sessions,
 * a turn, the transcript, and what the page allows its turns. Each call reads the page through the scopes this controller
 * builds, and the page follows its conversation from the moment a bundle loads this module.
 */
import { CONVERSATION_PARAM } from "../../../domains/elements.js";
import { appAccessLevel } from "../../controllers/view-query-controller.js";
import { reportToRun } from "../../controllers/client-log-controller.js";
import { dispatchSubjectEvent, dropFromSubject } from "../../controllers/subject-controller.js";
import { pageClock, pageLiveReads } from "../../root.js";
import { conduit } from "../../controllers/conduit-controller.js";
import { chosenConversation, getAvailableSteps } from "../../controllers/registry-controller.js";
import { hasEventStream, subscribeBatchedEvents } from "../../controllers/event-stream-controller.js";
import { HISTORY, navigate, pageOrigin } from "../../controllers/route-controller.js";
import { deploymentVerifiesDelegations } from "../../controllers/hydration-controller.js";
import { pageHolds, pageMay } from "../../authority/controllers/page-authority-controller.js";
import { delegateFromPage } from "../../authority/delegation/controllers/delegation-controller.js";
import { allowanceScope, conversationMachine, heldTurns, sessionsRead, turnAllowance } from "../root.js";
import type { TConversationScope, TTurnScope } from "../ports.js";
import type { TAskedTurn, TConversationEvent, TConversationState } from "../domains/conversation.js";
import { ConversationSessions, type TListedSessions } from "../pipelines/sessions.js";
import * as Turn from "../pipelines/start-turn.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { catalog } from "../../controllers/catalog-controller.js";
import { rowsOnSite } from "../../controllers/read-controller.js";
import { targetHost as readTargetHost } from "../pipelines/target-host.js";
import type { TTargetHost } from "../derivations/target-provider.js";
import type { TGivenToTurn } from "../derivations/given-to-turn.js";
import { noteLiveCall } from "../../controllers/shown-link-controller.js";
import * as Allowance from "../pipelines/turn-allowance.js";

export { contextLimit, conversationTarget } from "../../root.js";
export { askCarries, askDraft, sessionsRead, turnAllowance, turnDecisions, turnDelegations } from "../root.js";
import type { TPermissionDecision, TTurnDelegation } from "../../../domains/schemas.js";
export { STOPPED_BY_THE_READER, inFlight, turnEnded, type TAskedTurn, type TConversationState } from "../domains/conversation.js";
export { CLOSED_CONVERSATION, askRefusal } from "../machines/conversation.js";
export { transcript } from "../derivations/transcript.js";
export { nextQuestion } from "../derivations/next-question.js";
export { putBack, questionStates, takenFrom, withoutRecord } from "../derivations/question-draft.js";
export { TURN_ALLOWANCE_KEPT_AS } from "../pipelines/turn-allowance.js";
export type { TTurnRequest } from "../pipelines/start-turn.js";

/** The source the conversation reports under. */
const CONVERSATION_SOURCE = "conversation";

/** What reading and following the conversation reads and writes on this page. */
const conversationScope = (): TConversationScope => ({
	conversation: conversationMachine,
	sessionsRead,
	readSteps: getAvailableSteps,
	chosen: chosenConversation,
	conduit,
	streams: hasEventStream,
	batched: subscribeBatchedEvents,
	live: pageLiveReads,
	subject: dispatchSubjectEvent,
	forget: dropFromSubject,
	readLevel: appAccessLevel,
	address: (session) => navigate({ [CONVERSATION_PARAM]: session }, { history: HISTORY.push }),
	report: (message) => reportToRun("error", CONVERSATION_SOURCE, message),
});

/** The sessions of this page's conversation. */
const sessions = new ConversationSessions(conversationScope());

/** What sending a turn reads and writes on this page. */
const turnScope = (): TTurnScope => ({
	...conversationScope(),
	verifiesDelegations: deploymentVerifiesDelegations,
	delegate: delegateFromPage,
	holds: pageHolds,
	may: pageMay,
	allowance: () => Allowance.readTurnAllowance(allowanceScope()),
	origin: pageOrigin,
	clock: pageClock(),
	held: heldTurns(),
	called: noteLiveCall,
	keepDelegation: (delegation) => Allowance.keepDelegation(allowanceScope(), delegation),
});

/** The conversation's state, which a view reads as a signal. */
export const conversationState = conversationMachine.state;

/** Moves the conversation, and returns its state after the move. */
export const dispatchConversationEvent = (event: TConversationEvent): TConversationState => conversationMachine.dispatch(event);

/** Reads the sessions the page's conversation lists, the newest first, with what its instance gives a turn. */
export const listSessions = (signal: AbortSignal): Promise<TListedSessions> => sessions.list(signal);

/** Opens the conversation on a session and reads its turns back. */
export const openConversation = (session: string, answer: "activate" | "update"): Promise<void> => sessions.open(session, answer);

/** Closes the conversation, so the next question starts a session. */
export const closeConversation = (): void => sessions.close();

/** Calls `onReport` when actuality reports a turn's step starting or ending. Returns the call that stops following. */
export const followReportedTurns = (onReport: () => void): (() => void) => sessions.followReportedTurns(onReport);

/** Reads the open conversation's session again on each report of a turn. Returns the call that stops following. */
export const followRunningTurns = (): (() => void) => sessions.followRunningTurns();

/** How many turns a session gained since this page last read it. */
export const gainedSince = (session: string, turns: number): number => sessions.gainedSince(session, turns);

/** The host a question to `target` is sent to, and the records that host is sent. */
export const targetHost = (target: TIndividualAddress): Promise<TTargetHost> => readTargetHost(catalog(), rowsOnSite, target);

/** What a question sent now gives its turn, of what the instance names for a turn. Undefined where the page reads nothing, or its turns act under no delegation of its own. */
export const givenNow = (asking: Pick<Turn.TTurnRequest, "readLevel" | "receives">, turnActions: readonly string[]): TGivenToTurn | undefined =>
	Turn.givenBy(turnScope(), asking, [...turnActions, ...turnAllowance.get()]);

/** Sends a turn's question, and returns the turn's final state. */
export const startTurn = (request: Turn.TTurnRequest): Promise<TAskedTurn> => Turn.startTurn(turnScope(), request);

/** What this page allows its turns, read from its store once per page. */
export const readTurnAllowance = (): Promise<readonly string[]> => Allowance.readTurnAllowance(allowanceScope());

/** The reader's decisions on turns' authority, read from the page's store once per page. */
export const readTurnDecisions = (): Promise<readonly TPermissionDecision[]> => Allowance.readTurnDecisions(allowanceScope());

/** Keeps a reader's decision on a turn's authority, which the turn's response states. */
export const keepDecision = (decision: TPermissionDecision): Promise<void> => Allowance.keepDecision(allowanceScope(), decision);

/** The delegations the page's turns carried, read from the page's store once per page. */
export const readTurnDelegations = (): Promise<readonly TTurnDelegation[]> => Allowance.readTurnDelegations(allowanceScope());

/** Allows `action` for the turns this page sends. */
export const allowForTurns = (action: string): Promise<void> => Allowance.allowForTurns(allowanceScope(), action);

/** Withdraws `action` from what the turns this page sends are given. */
export const withdrawFromTurns = (action: string): Promise<void> => Allowance.withdrawFromTurns(allowanceScope(), action);

// The page follows its conversation as soon as a bundle loads the ask: the actions bar's scope holds the conversation's
// newest record, and the page's route names its session.
sessions.follow();
