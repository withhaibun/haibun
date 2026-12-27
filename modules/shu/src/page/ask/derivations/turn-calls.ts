/**
 * What a turn's calls state in words, and what its requests state of the agent that sent them: the tokens each request took of the most
 * it may use of its model's window.
 */
import type { TCalled, TSentRequest } from "@haibun/core/lib/domains/called.js";
import { SYMBOLS, type TSymbol } from "@haibun/core/lib/domains/symbols.js";
import { formatCount } from "../../derivations/time-format.js";
import type { TConversationState } from "../domains/conversation.js";

/** A call of a turn that is a request to its model. */
export type TRequestCalled = TCalled & { request: TSentRequest };

const isRequest = (call: TCalled): call is TRequestCalled => call.request !== undefined;

/** The symbol of how a call stands: running, passed, or returned to its caller as a failure. */
export const callSymbol = ({ ok }: TCalled): TSymbol => (ok === undefined ? SYMBOLS.running : ok ? SYMBOLS.passed : SYMBOLS.returnedToCaller);

/** `tokens` of the most a request may use, such as `9,346 of 32,768 tokens`, or `tokens` alone where that isn't stated. */
export const tokensOf = (tokens: number, contextSize: number | undefined, locale: string): string =>
	contextSize === undefined ? `${formatCount(tokens, locale)} tokens` : `${formatCount(tokens, locale)} of ${formatCount(contextSize, locale)} tokens`;

/** The tokens a request's prompt took, or undefined where its endpoint didn't state them. */
export const promptSaid = ({ promptTokens, contextSize }: TSentRequest, locale: string): string | undefined =>
	promptTokens === undefined ? undefined : tokensOf(promptTokens, contextSize, locale);

/** A call as a line: how it stands, what it called, and the tokens a request's prompt took. */
export function callSaid(call: TCalled, locale: string): string {
	const prompt = call.request === undefined ? undefined : promptSaid(call.request, locale);
	return `${callSymbol(call).glyph} ${call.name}${prompt === undefined ? "" : ` · ${prompt}`}`;
}

/** The last request among `calls` that the agent `agent` sent, or any agent where none is named. */
export const lastRequest = (calls: readonly TCalled[], agent?: string): TRequestCalled | undefined =>
	calls
		.filter(isRequest)
		.filter((call) => agent === undefined || call.performer.id === agent)
		.at(-1);

/** The last request of the conversation that the agent `agent` sent and whose endpoint stated the tokens of its prompt. */
export const lastCounted = ({ turns }: TConversationState, agent: string): TRequestCalled | undefined =>
	lastRequest(
		turns.flatMap(({ calls }) => calls.filter(({ request }) => request?.promptTokens !== undefined)),
		agent,
	);
