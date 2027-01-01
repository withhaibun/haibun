/**
 * Sends a turn's streaming request from this page and raises the conversation's events from the streamed chunks.
 *
 * Actuality records the question first, and that record names the turn. A stop is a conversation event, and the rejection
 * of its request ends the turn as stopped. A turn stopped before its request is sent is aborted at once. A turn stopped
 * after that is aborted once actuality has recorded its question. An abort between the two can leave a recorded question
 * that the page doesn't receive; where the reader sends the question again, actuality records it a second time.
 */
import type { AccessQueryLevel } from "@haibun/core/lib/domains/access-levels.js";
import type { TStreamChunk } from "@haibun/core/lib/step-stream-context.js";
import type { TCalled } from "@haibun/core/lib/domains/called.js";
import { delegatedActions, readAction, readCeilingOf } from "@haibun/core/lib/domains/actions.js";
import { Access, type Visibility } from "@haibun/core/lib/domains/access-levels.js";
import { CONVERSATION_LABEL } from "@haibun/core/lib/domains/record-labels.js";
import { recordsAt } from "@haibun/core/lib/domains/resource-identity.js";
import { recordAddress } from "@haibun/core/lib/records/derivations/record-iri.js";
import { ASK_PARAM, CONVERSATION_DOMAIN } from "@haibun/core/lib/conversation/domains/conversation-names.js";
import { questionReadingAt, TurnEnvelopeSchema, TurnKeySchema, type TTurnEnvelope } from "@haibun/core/lib/conversation/domains/conversation.js";
import { TURN_STATUS } from "@haibun/core/lib/conversation/domains/turn-status.js";
import { STATUS } from "@haibun/core/lib/domains/protocol.js";
import { acts } from "../../domains/links.js";
import { recordOf } from "../../domains/current-subject.js";
import { refusalOf } from "../../derivations/refusal.js";
import type { TAskedTurn } from "../domains/conversation.js";
import { namesItsConversations } from "../derivations/ask-steps.js";
import { askRefusal } from "../machines/conversation.js";
import { givenToTurn, type TGivenToTurn } from "../derivations/given-to-turn.js";
import { heldTurnDelegations } from "./held-turn.js";
import type { TTurnScope } from "../ports.js";

/** What a turn sends: its words, the envelope that states its subject and the turn it replies to, the target model, what the target's host is sent, and the level it reads at. */
export type TTurnRequest = { prompt: string; envelope: TTurnEnvelope; target: string; receives: Visibility; readLevel: AccessQueryLevel };

/** Whether a turn of the conversation the reader chose acts under a key the page delegates to. A conversation whose stepper declares no step that returns
 *  `CONVERSATION_DOMAIN.TURN_KEY`, such as a post in a group, acts as the page itself, which the page's own delegation bounds. */
const actsUnderKey = (scope: TTurnScope): boolean => scope.verifiesDelegations() && scope.chosen()?.steps.turnKey !== undefined;

/** Returns what a question sent now gives its turn of `actions`, or undefined where the page reads nothing or the turn acts under no key. */
export function givenBy(scope: TTurnScope, { readLevel, receives }: Pick<TTurnRequest, "readLevel" | "receives">, actions: readonly string[]): TGivenToTurn | undefined {
	const ceiling = readCeilingOf([...scope.holds()]);
	return ceiling === undefined || !actsUnderKey(scope) ? undefined : givenToTurn({ ceiling, readLevel, receives, may: scope.may }, actions);
}

/**
 * Returns the delegations the page signs to the key of the turns of the conversation `session`, which state what a turn from this page may do
 * (`givenToTurn`): one over the instance, and one over the conversation's address where the page reads confidential records. The page holds them for the
 * conversation and sends them with each later question of it while they serve (`heldTurnDelegations`), and opens another key once they don't. Returns
 * undefined where the deployment doesn't verify a delegation, where a turn holds what the deployment allows without one, and where the turn acts under no key.
 */
async function turnDelegations(scope: TTurnScope, request: TTurnRequest, session: string | undefined): Promise<readonly Record<string, unknown>[] | undefined> {
	const open = scope.chosen()?.steps.turnKey;
	if (session === undefined || open === undefined || !actsUnderKey(scope)) return undefined;
	const allowed = await scope.allowance();
	const givenFor = (turnActions: readonly string[]): TGivenToTurn => {
		const given = givenBy(scope, request, [...turnActions, ...allowed]);
		if (given !== undefined) return given;
		throw new Error(
			`a turn can't start because this page's key has no read action delegated to it. A turn needs at least ${readAction(Access.unrestricted)}. Request it from the key that delegates the page's actions.`,
		);
	};
	return await heldTurnDelegations(scope.held, session, {
		method: open.method,
		now: () => scope.clock.now(),
		givenFor,
		open: () => scope.conduit().follow(acts(open.method), "start-turn: open the turn's key", TurnKeySchema),
		// A turn's key is software's, so each delegation states a software agent as its holder, and the turn's calls aren't the reader's own.
		// The actions of one don't count at the target of the other.
		delegate: ({ controller, expires }, { reads, uses, conversation }) => {
			const signed = (target: string, wanted: string[]) => scope.delegate({ controller, wanted, expires, target });
			const conversationAddress = recordAddress(recordsAt(scope.origin()), CONVERSATION_LABEL, session);
			return Promise.all([signed(scope.origin(), [readAction(reads), ...uses]), ...(conversation ? [signed(conversationAddress, [readAction(Access.confidential)])] : [])]);
		},
	});
}

/** Raises the conversation events a turn's streamed chunks carry. Text, context lines and calls are raised at most once a
 *  frame, so a stream faster than the page draws updates the turn once per drawn frame. Any other chunk first raises the
 *  held context lines and calls, so the records the turn reached are activated in stream order. `flush` raises what is
 *  held before the turn ends. */
class ChunkEvents {
	#text = "";
	#context: string[] = [];
	#calls: TCalled[] = [];
	#frame: (() => void) | undefined;

	constructor(private readonly scope: TTurnScope) {}

	raise = (chunk: TStreamChunk): void => {
		const dispatch = this.scope.conversation.dispatch.bind(this.scope.conversation);
		if (chunk.recorded || chunk.status || chunk.refused || chunk.requested) this.raiseStated();
		if (chunk.recorded) dispatch({ type: "recorded", record: recordOf(chunk.recorded) });
		if (chunk.status) dispatch({ type: "status", line: chunk.status });
		if (chunk.refused) dispatch({ type: "refused", call: chunk.refused });
		if (chunk.requested) dispatch({ type: "requested", request: chunk.requested });
		if (chunk.text) this.#text += chunk.text;
		if (chunk.context) this.#context.push(chunk.context);
		if (chunk.called) this.#calls.push(chunk.called);
		if (chunk.called) this.scope.called(chunk.called.record.id);
		if ((chunk.text || chunk.context || chunk.called) && this.#frame === undefined) this.#frame = this.scope.clock.frame(this.flush);
	};

	/** Raises the held context lines and calls. */
	private raiseStated(): void {
		if (this.#context.length) this.scope.conversation.dispatch({ type: "context", lines: this.#context.splice(0) });
		if (this.#calls.length) this.scope.conversation.dispatch({ type: "called", calls: this.#calls.splice(0) });
	}

	flush = (): void => {
		this.#frame?.();
		this.#frame = undefined;
		this.raiseStated();
		if (this.#text) this.scope.conversation.dispatch({ type: "text", piece: this.#text });
		this.#text = "";
	};
}

/**
 * Sends a turn's question over the request stream. Throws the conversation's refusal where the conversation refuses a
 * new question. The promise resolves with the turn's final state. A turn that doesn't complete is reported to actuality,
 * so actuality's log holds the error the turn shows. A turn is sent at `readLevel`, the level its views were
 * read against, which the page's level can have left since.
 */
export async function startTurn(scope: TTurnScope, request: TTurnRequest): Promise<TAskedTurn> {
	const { prompt, envelope, target, readLevel } = request;
	const refusal = askRefusal(scope.conversation.state.get());
	if (refusal) throw new Error(refusal);
	const ask = scope.chosen()?.steps.ask;
	if (ask === undefined) throw new Error(`actuality doesn't declare a step that takes ${CONVERSATION_DOMAIN.QUESTION} and returns ${CONVERSATION_DOMAIN.RESPONSE}`);
	// Parses and states the envelope before the `ask` event, so an envelope that fails the schema or holds a value JSON
	// doesn't state throws and doesn't leave a turn in flight.
	// The page makes the id of a conversation it starts, so it signs the delegation over the conversation's address before the first question is sent.
	const started = envelope.session === undefined && namesItsConversations(scope.chosen()) ? crypto.randomUUID() : undefined;
	const session = envelope.session ?? started;
	const delegations = await turnDelegations(scope, request, session);
	const stated = TurnEnvelopeSchema.parse({ ...envelope, session, ...questionReadingAt(readLevel), ...(delegations ? { delegations } : {}) });
	const question = JSON.stringify(stated);
	// The turn states what it was given over the instance. An action over its conversation alone isn't one it holds elsewhere.
	const delegated = delegations?.[0] === undefined ? [] : delegatedActions(delegations[0]);
	const sentAtTime = new Date(scope.clock.now()).toISOString();
	scope.conversation.dispatch({ type: "ask", prompt, patterns: stated.patterns, session: envelope.session, started, inReplyTo: stated.inReplyTo, delegated });
	const abort = new AbortController();
	const unsubscribe = scope.conversation.state.subscribe(({ asked: turn }) => {
		if (turn?.stoppedBy && (turn.status === TURN_STATUS.asking || turn.askId !== null)) abort.abort();
	});
	const chunks = new ChunkEvents(scope);
	const params = { [ASK_PARAM.prompt]: prompt, [ASK_PARAM.question]: question, [ASK_PARAM.model]: target };
	try {
		await scope
			.conduit()
			.followStream(acts(ask.method, params), chunks.raise, {
				why: "start-turn: stream the turn's response",
				signal: abort.signal,
				onStart: () => scope.conversation.dispatch({ type: "started" }),
			});
		chunks.flush();
		scope.conversation.dispatch({ type: "ended" });
	} catch (err) {
		chunks.flush();
		scope.conversation.dispatch({ type: "erred", refusal: refusalOf(err) });
	} finally {
		unsubscribe();
	}
	const ended = scope.conversation.state.get().asked;
	if (!ended) throw new Error("the turn this page started was cleared while it ran, so its result is lost. Send the question again.");
	// A turn that didn't fail was verified, so the instance recorded its delegations.
	if (ended.askId !== null && ended.status !== STATUS.failed)
		for (const [at, delegation] of (delegations ?? []).entries())
			await scope.keepDelegation({
				turn: ended.askId,
				capability: String(delegation.id),
				controller: String(delegation.controller),
				actions: delegatedActions(delegation),
				expires: String(delegation.expires),
				sentAtTime,
				...(at === 0 ? {} : { conversation: session }),
			});
	// A failed turn can be one the instance refused for a delegation that was revoked, or for the key the page holds, which it no longer holds once it
	// restarts, so the conversation's next question opens another key.
	if (ended.status === STATUS.failed && session !== undefined) scope.held.delete(session);
	if (ended.status === STATUS.failed || ended.status === STATUS.stopped) scope.report(`chat turn ${ended.status}: ${ended.error}`);
	return ended;
}
