/**
 * The conversation as a machine: `transition` defines each move, and an event outside those moves leaves the state
 * unchanged. A turn's request raises the request events, and a reader's actions raise the others.
 */
import {
	NOTHING_STATED,
	assumingOf,
	NOT_STARTED,
	CONVERSATION_OPENING,
	TURN_IN_FLIGHT,
	inFlight,
	stepKey,
	type TAskedTurn,
	type TConversationEvent,
	type TConversationState,
	type TRequestEvent,
	type TTurn,
} from "../domains/conversation.js";
import type { TRefusedCall, TStepRequest } from "@haibun/core/lib/step-stream-context.js";
import type { TCalled } from "@haibun/core/lib/domains/called.js";
import { STATUS } from "@haibun/core/lib/domains/protocol.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { TURN_STATUS } from "@haibun/core/lib/conversation/domains/turn-status.js";
import { NOTE_LABEL } from "@haibun/core/lib/domains/resources.js";
import { unheldRecordOf } from "../../domains/refusal.js";

/** The conversation before a reader opens one, and after the reader closes it: the machine's initial state. */
export const CLOSED_CONVERSATION: TConversationState = { status: "closed", session: null, turns: [], asked: null };

/** The refusal of a question sent now, or null. A question is refused while a turn is in flight or the conversation is opening. */
export function askRefusal(conversation: TConversationState): string | null {
	if (inFlight(conversation.asked?.status)) return TURN_IN_FLIGHT;
	return conversation.status === "opening" ? CONVERSATION_OPENING : null;
}

/** Whether the open conversation contains the page's turn. It contains a turn sent in its session, and the first turn
 *  whose question opened it. */
export function asksIn(conversation: TConversationState): boolean {
	return conversation.status === "open" && conversation.asked !== null && conversation.asked.session === conversation.session;
}

/** Whether two refused calls are one call that lacks one step: the same step with the same arguments. A call of a waypoint can lack several of the steps it runs, one after the other. */
const sameCall = (a: TRefusedCall, b: TRefusedCall): boolean =>
	stepKey(a.requires) === stepKey(b.requires) && a.step === b.step && JSON.stringify(a.args) === JSON.stringify(b.args);
const sameRequest = (a: TStepRequest, b: TStepRequest): boolean => stepKey(a) === stepKey(b) && a.reason === b.reason;

/** `calls` with each of `reported`: a call reported again, as when it ends, takes the place of its earlier report, by its record. */
function withCalls(calls: readonly TCalled[], reported: readonly TCalled[]): TCalled[] {
	const byRecord = new Map([...calls, ...reported].map((call) => [`${call.record.persistedAs} ${call.record.id}`, call]));
	return [...byRecord.values()];
}

/** The turn as the conversation holds it, without what only the page's request holds. */
export function turnOf({ session: _session, started: _started, target: _target, stoppedBy: _stoppedBy, ...turn }: TAskedTurn): TTurn {
	return turn;
}

/** Returns the conversation with the page's turn at its place in the turns, where the conversation contains the page's
 *  turn. Its place is the first turn with its question's id or with a null `askId`. Only the page's turn has a null
 *  `askId`, since a new question replaces such a turn. The page's turn is appended where the turns don't contain
 *  either. */
function withAsked(conversation: TConversationState): TConversationState {
	const { asked } = conversation;
	if (!asked || !asksIn(conversation)) return conversation;
	const at = conversation.turns.findIndex((turn) => turn.askId === asked.askId || turn.askId === null);
	const turns = at === -1 ? [...conversation.turns, turnOf(asked)] : conversation.turns.map((turn, index) => (index === at ? turnOf(asked) : turn));
	return { ...conversation, turns };
}

/** Returns the conversation and the page's turn `asked` without the Note `id`, which the instance doesn't hold. A conversation whose session the Note names has
 *  no session and no turn but the page's, so the next question starts a session. Any other conversation leaves out the turn the Note names. */
function withoutNote(conversation: TConversationState, asked: TAskedTurn, id: string): TConversationState {
	if (conversation.session !== id) return { ...conversation, turns: conversation.turns.filter((turn) => turn.askId !== id), asked };
	return { ...conversation, session: null, turns: [], asked: asked.session === id ? { ...asked, session: null } : asked };
}

/** Returns the page's turn after a request event. Returns the turn unchanged where the event doesn't move it. */
function movedAsked(asked: TAskedTurn, event: TRequestEvent): TAskedTurn {
	if (!inFlight(asked.status)) return asked;
	const running = asked.status === STATUS.running;
	switch (event.type) {
		case "started":
			return running ? asked : { ...asked, status: STATUS.running };
		case "text":
			return running ? { ...asked, response: asked.response + event.piece } : asked;
		case "status":
			return running ? { ...asked, progress: event.line } : asked;
		case "context":
			return running ? { ...asked, context: [...asked.context, ...event.lines] } : asked;
		case "called":
			return running ? { ...asked, calls: withCalls(asked.calls, event.calls) } : asked;
		case "recorded":
			// Actuality records the question first, then the response. The question's record names the turn.
			if (!running) return asked;
			return asked.askId === null ? { ...asked, askId: event.record.id, session: asked.session ?? asked.started ?? event.record.id } : { ...asked, sayId: event.record.id };
		case "refused":
			// A reader runs a refused call with its own arguments, so the turn lists each refused call once for each step it lacks, as it was last refused: a call that a permission covers can lack
			// another action as it runs, such as the write of a record that more readers hold.
			return running ? { ...asked, refused: [...asked.refused.filter((refused) => !sameCall(refused, event.call)), event.call] } : asked;
		case "requested":
			return running && !asked.requested.some((request) => sameRequest(request, event.request)) ? { ...asked, requested: [...asked.requested, event.request] } : asked;
		case "stop":
			return asked.stoppedBy ? asked : { ...asked, stoppedBy: event.reason };
		case "ended":
			return running ? { ...asked, status: STATUS.completed } : { ...asked, status: STATUS.failed, error: NOT_STARTED };
		case "erred":
			return asked.stoppedBy
				? { ...asked, status: STATUS.stopped, error: `${asked.stoppedBy}: ${event.refusal.error}` }
				: { ...asked, status: STATUS.failed, error: event.refusal.error, refusal: event.refusal };
	}
}

/**
 * Returns the next state for any state and any event.
 *
 * `read` applies only to the session that is opening or open. A read that returns after the reader closed the
 * conversation or opened another session doesn't change the conversation. A turn the read returns keeps what the page
 * held of it that the store doesn't hold. `failed` applies only to the session that is
 * opening. `ask` is refused while a turn is in flight or the conversation is opening. It replaces a turn whose question
 * actuality didn't record. In a closed conversation it opens a conversation without a session. The page's turn moves on
 * its request's events whatever conversation is open. The first record of a first turn gives the conversation that turn
 * opened the id the page made for it, or its own where the page made none. A turn refused for a Note the instance doesn't hold leaves the conversation without that Note (`withoutNote`).
 */
export function transition(conversation: TConversationState, event: TConversationEvent): TConversationState {
	const { asked } = conversation;
	switch (event.type) {
		case "open":
			return { ...conversation, status: "opening", session: event.session, turns: [] };
		case "read": {
			if (conversation.status === "closed" || conversation.session !== event.session) return conversation;
			const held = new Map(conversation.turns.map((turn) => [turn.askId, turn]));
			const assuming = new Map<string, TIndividualAddress | null>();
			const turns = event.turns.map((turn) => {
				// The response records the context lines its turn sent, so a turn whose response isn't written yet keeps the lines the page held.
				const { context: sent, refused, requested, decided } = held.get(turn.askId) ?? NOTHING_STATED;
				const context = turn.context.length === 0 ? sent : turn.context;
				const reads = assumingOf(turn.bundle, assuming.get(turn.inReplyTo ?? "") ?? null);
				assuming.set(turn.askId, reads);
				return { ...turn, progress: "", context, refused, requested, decided, assuming: reads };
			});
			const read = { ...conversation, status: "open" as const, turns };
			// The store's copy of the page's turn is newer once the turn has ended. Until then the page's copy is newer.
			return !inFlight(asked?.status) && event.turns.some((turn) => turn.askId === asked?.askId) ? read : withAsked(read);
		}
		case "failed":
			return conversation.status === "opening" && conversation.session === event.session ? { ...CLOSED_CONVERSATION, asked } : conversation;
		case "close":
			return conversation.status === "closed" ? conversation : { ...CLOSED_CONVERSATION, asked };
		case "decide":
			return asked === null ? conversation : withAsked({ ...conversation, asked: { ...asked, decided: [...asked.decided, ...event.decided] } });
		case "ask": {
			if (askRefusal(conversation)) return conversation;
			const { prompt, patterns, inReplyTo } = event;
			const parent = conversation.turns.find((turn) => turn.askId === inReplyTo)?.assuming ?? null;
			const next: TAskedTurn = {
				askId: null,
				prompt,
				response: "",
				bundle: patterns,
				assuming: assumingOf(patterns, parent),
				// Actuality's record of the turn supplies its time.
				generatedAtTime: "",
				...(inReplyTo ? { inReplyTo } : {}),
				status: TURN_STATUS.asking,
				...NOTHING_STATED,
				calls: [],
				session: event.session ?? null,
				...(event.started === undefined ? {} : { started: event.started }),
				target: event.target,
				stoppedBy: "",
			};
			const opened = conversation.status === "closed" ? { status: "open" as const, session: null } : {};
			return withAsked({ ...conversation, ...opened, turns: conversation.turns.filter((turn) => turn.askId !== null), asked: next });
		}
		default: {
			if (!asked) return conversation;
			const moved = movedAsked(asked, event);
			if (moved === asked) return conversation;
			const unheld = event.type === "erred" ? unheldRecordOf(event.refusal) : undefined;
			if (unheld?.label === NOTE_LABEL) return withAsked(withoutNote(conversation, moved, unheld.id));
			const named = asksIn(conversation) && conversation.session === null && moved.session !== null;
			return withAsked({ ...conversation, ...(named ? { session: moved.session } : {}), asked: moved });
		}
	}
}
