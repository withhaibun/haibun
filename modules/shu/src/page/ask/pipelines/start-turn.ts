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
import type { Visibility } from "@haibun/core/lib/domains/access-levels.js";
import { ASK_PARAM, CONVERSATION_DOMAIN } from "@haibun/core/lib/conversation/domains/conversation-names.js";
import { questionReadingAt, TurnEnvelopeSchema, type TTurnEnvelope } from "@haibun/core/lib/conversation/domains/conversation.js";
import { TURN_STATUS } from "@haibun/core/lib/conversation/domains/turn-status.js";
import { STATUS } from "@haibun/core/lib/domains/protocol.js";
import { acts } from "../../domains/links.js";
import { recordOf } from "../../domains/current-subject.js";
import { refusalOf } from "../../derivations/refusal.js";
import type { TAskedTurn } from "../domains/conversation.js";
import { namesItsConversations } from "../derivations/ask-steps.js";
import { askRefusal } from "../machines/conversation.js";
import { AgentGrants } from "./agent-grants.js";
import type { TTurnScope } from "../ports.js";

/** What a turn sends: its words, the envelope that states its subject and the turn it replies to, the target model, what the target's host is sent, and the level it reads at. */
export type TTurnRequest = { prompt: string; envelope: TTurnEnvelope; target: string; receives: Visibility; readLevel: AccessQueryLevel };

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
	// The page makes the id of a conversation it starts, so it signs the agent's grants for the conversation before the first question is sent.
	const started = envelope.session === undefined && namesItsConversations(scope.chosen()) ? crypto.randomUUID() : undefined;
	const session = envelope.session ?? started;
	const stated = TurnEnvelopeSchema.parse({ ...envelope, session, ...questionReadingAt(readLevel) });
	const question = JSON.stringify(stated);
	if (session !== undefined) await new AgentGrants(scope).forQuestion(request, session);
	scope.conversation.dispatch({ type: "ask", prompt, patterns: stated.patterns, session: envelope.session, started, inReplyTo: stated.inReplyTo, target });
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
	if (ended.status === STATUS.failed || ended.status === STATUS.stopped) scope.report(`chat turn ${ended.status}: ${ended.error}`);
	return ended;
}
