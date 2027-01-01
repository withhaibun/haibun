/**
 * The conversation as the views and a deployment's views read it: the conversation's state and its events, the sessions,
 * a turn, the transcript, and what the page allows its agents. Each call reads the page through the scopes this controller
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
import { agentsRead, conversationMachine, sessionsRead } from "../root.js";
import type { TConversationScope, TGrantScope, TTurnScope } from "../ports.js";
import { inFlight, type TAskedTurn, type TConversationEvent, type TConversationState } from "../domains/conversation.js";
import { ConversationSessions, type TListedSessions } from "../pipelines/sessions.js";
import * as Turn from "../pipelines/start-turn.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { catalog } from "../../controllers/catalog-controller.js";
import { rowsOnSite } from "../../controllers/read-controller.js";
import { targetHost as readTargetHost } from "../pipelines/target-host.js";
import type { TTargetHost } from "../derivations/target-provider.js";
import type { TGivenToTurn } from "../derivations/given-to-turn.js";
import { noteLiveCall } from "../../controllers/shown-link-controller.js";
import { AgentGrants, type TGrantUse } from "../pipelines/agent-grants.js";
import { delegationEndsFromPage } from "../../authority/delegation/controllers/delegation-controller.js";
import { scopesOffered, type TGrantScopeName } from "../../../domains/grant-scope.js";
import type { TStatedGrant } from "@haibun/core/lib/domains/stated-grant.js";
import type { TStepAllowed } from "@haibun/core/lib/step-stream-context.js";

export { contextLimit, conversationTarget } from "../../root.js";
export { agentsRead, askCarries, askDraft, sessionsRead } from "../root.js";
export { STOPPED_BY_THE_READER, inFlight, turnEnded, type TAskedTurn, type TConversationState } from "../domains/conversation.js";
export { CLOSED_CONVERSATION, askRefusal } from "../machines/conversation.js";
export { transcript } from "../derivations/transcript.js";
export { nextQuestion } from "../derivations/next-question.js";
export { putBack, questionStates, takenFrom, withoutRecord } from "../derivations/question-draft.js";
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

/** What reading and allowing an agent reads and writes on this page. */
const grantScope = (): TGrantScope => ({
	chosen: chosenConversation,
	conduit,
	verifiesDelegations: deploymentVerifiesDelegations,
	delegate: delegateFromPage,
	holds: pageHolds,
	may: pageMay,
	origin: pageOrigin,
	clock: pageClock(),
	agents: agentsRead,
});

/** What sending a turn reads and writes on this page. */
const turnScope = (): TTurnScope => ({ ...conversationScope(), ...grantScope(), called: noteLiveCall });

/** What this page allows its agents. */
const agentGrants = (): AgentGrants => new AgentGrants(grantScope());

/** The conversation's state, which a view reads as a signal. */
export const conversationState = conversationMachine.state;

/** Moves the conversation, and returns its state after the move. */
export const dispatchConversationEvent = (event: TConversationEvent): TConversationState => conversationMachine.dispatch(event);

/** Reads the sessions the page's conversation lists, the newest first. */
export const listSessions = (signal: AbortSignal): Promise<TListedSessions> => sessions.list(signal);

/** Opens the conversation on a session and reads its turns back. */
export const openConversation = (session: string, answer: "activate" | "update"): Promise<void> => sessions.open(session, answer);

/** What stops the read that opens the conversation, by which a view states the loads of it. */
export const conversationOpening = (): AbortSignal | undefined => sessions.opening;

/** Closes the conversation, so the next question starts a session. */
export const closeConversation = (): void => sessions.close();

/** Calls `onReport` when actuality reports a turn's step starting or ending. Returns the call that stops following. */
export const followReportedTurns = (onReport: () => void): (() => void) => sessions.followReportedTurns(onReport);

/** Reads the open conversation's session again on each report of a turn. Returns the call that stops following. */
export const followRunningTurns = (): (() => void) => sessions.followRunningTurns();

/** How many turns a session gained since this page last read it. */
export const gainedSince = (session: string, turns: number): number => sessions.gainedSince(session, turns);

/** The host a question to `target` is sent to, and the records that host is sent. */
export const targetHost = (target: TIndividualAddress, signal?: AbortSignal): Promise<TTargetHost> =>
	readTargetHost(catalog(), (query, record) => rowsOnSite(query, record, signal), target);

/** What a question sent to `target` now, in the conversation `session`, has the page sign. Undefined where it signs nothing: until the page read the target's agent, where the page reads nothing, where its turns act under no grant, and
 *  where the agent is allowed it all there already. */
export const signedNow = (target: string, asking: Pick<Turn.TTurnRequest, "readLevel" | "receives">, session: string | null): TGivenToTurn | undefined =>
	agentGrants().signedNow(target, asking, session);

/** Sends a turn's question, and returns the turn's final state. */
export const startTurn = (request: Turn.TTurnRequest): Promise<TAskedTurn> => Turn.startTurn(turnScope(), request);

/** Reads the agent that `target` names, with the grants to it in force, into `agentsRead`. */
export async function readAgent(target: string): Promise<void> {
	await agentGrants().read(target);
}

/** The grants to the agent of `target` in force, as the page last read them. */
export const agentGrantsInForce = (target: string): TStatedGrant[] => agentGrants().inForce(target);

/** Where the grants of the page's turn `asked` are used: its conversation, and the turn itself while it runs. Undefined until the turn has a conversation. */
function useOf({ session, started, askId, status }: TAskedTurn): TGrantUse | undefined {
	const conversation = session ?? started;
	return conversation === undefined ? undefined : { session: conversation, runs: askId !== null && inFlight(status) ? askId : undefined };
}

/** The agent that `allowed` is for: the one a call of the turn `asked` asked, where that one lacks it, and otherwise the turn's own. */
const agentOf = (asked: TAskedTurn, { agent }: TStepAllowed): string => agent?.id ?? asked.target;

/** `steps` of the page's turn `asked`, by the agent that needs each. */
const byAgent = (asked: TAskedTurn, steps: readonly TStepAllowed[]): Map<string, TStepAllowed[]> => Map.groupBy(steps, (allowed) => agentOf(asked, allowed));

/** The grant that allows the agent the step `allowed` of the page's turn `asked` where its next call is made, or undefined where none does. */
export function grantAllowing(asked: TAskedTurn, allowed: TStepAllowed): TStatedGrant | undefined {
	const use = useOf(asked);
	return use === undefined ? undefined : agentGrants().allowedBy(agentOf(asked, allowed), allowed, use);
}

/** The scopes a reader may allow the step `allowed` for, in the page's turn `asked`: none where the page may not delegate each of its actions. */
export function scopesFor(asked: TAskedTurn, { actions }: TStepAllowed): TGrantScopeName[] {
	const use = useOf(asked);
	const endsAt = use === undefined ? undefined : delegationEndsFromPage({ wanted: [...actions], target: pageOrigin() });
	return use === undefined || endsAt === undefined ? [] : scopesOffered({ running: use.runs !== undefined, endsAt: Date.parse(endsAt), now: pageClock().now() });
}

/** The refusal of a permission the page signed that doesn't allow the step where the turn uses it. */
export const unheldPermissionRefusal = (step: string): string =>
	`the permission for ${step} was signed and recorded, and it allows no call of this turn. Open the agent's Authority settings to see what it states, and allow the step again.`;

/** Allows each of `steps` of the page's turn `asked` to the agent that needs it, for the scope `scope`. */
export async function allowSteps(asked: TAskedTurn, steps: readonly TStepAllowed[], scope: TGrantScopeName): Promise<void> {
	const use = useOf(asked);
	if (use === undefined) throw new Error(`${steps.map(({ step }) => step).join(", ")} can't be allowed yet, since the turn's conversation isn't recorded`);
	for (const [agent, its] of byAgent(asked, steps)) await agentGrants().allow(agent, its, scope, use);
	// The turn holds the permissions, since one that lasts for the turn allows nothing once the turn has ended.
	dispatchConversationEvent({
		type: "decide",
		decided: steps.map((allowed) => {
			const grant = grantAllowing(asked, allowed);
			if (grant === undefined) throw new Error(unheldPermissionRefusal(allowed.step));
			return { allowed, grant };
		}),
	});
}

/** Declines each of `steps` of the page's turn `asked` to the agent that asked for it. */
export async function declineSteps(asked: TAskedTurn, steps: readonly TStepAllowed[]): Promise<void> {
	const use = useOf(asked);
	dispatchConversationEvent({ type: "decide", decided: steps.map((allowed) => ({ allowed })) });
	// A turn that ended waits for no decision, so the page alone holds what its reader declined.
	if (use?.runs === undefined) return;
	const declined = [...byAgent(asked, steps)].map(([agent, its]) =>
		agentGrants().decline(
			agent,
			its.map(({ step }) => step),
			use.session,
		),
	);
	await Promise.all(declined);
}

// The page follows its conversation as soon as a bundle loads the ask: the actions bar's scope holds the conversation's
// newest record, and the page's route names its session.
sessions.follow();
