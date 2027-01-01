/** What the page signs for a question's turn, and what the envelope and the conversation state of it: one delegation over the instance and one over the conversation, whose id the page makes. */
import { beforeEach, describe, expect, it } from "vitest";
import { Machine } from "@haibun/core/lib/machines/machine.js";
import { Cell } from "@haibun/core/lib/machines/cell.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";
import { ActionSchema, readAction, type TAction, ZCAP_ROOT_PREFIX } from "@haibun/core/lib/domains/actions.js";
import { ASK_PARAM } from "@haibun/core/lib/conversation/domains/conversation-names.js";
import { TurnEnvelopeSchema, type TTurnEnvelope } from "@haibun/core/lib/conversation/domains/conversation.js";
import { CONVERSATION_LABEL, NOTE_LABEL } from "@haibun/core/lib/domains/record-labels.js";
import { recordsAt } from "@haibun/core/lib/domains/resource-identity.js";
import { recordAddress } from "@haibun/core/lib/records/derivations/record-iri.js";
import { STATUS } from "@haibun/core/lib/domains/protocol.js";
import type { TStreamChunk } from "@haibun/core/lib/step-stream-context.js";
import type { TTurnDelegation } from "../../../domains/schemas.js";
import type { TDelegationTo } from "../../authority/delegation/pipelines/delegate.js";
import type { TLink } from "../../domains/links.js";
import { CLOSED_CONVERSATION, transition } from "../machines/conversation.js";
import type { TConversationEvent, TConversationState } from "../domains/conversation.js";
import type { TTurnScope } from "../ports.js";
import { startTurn } from "./start-turn.js";

const ORIGIN = "https://bakery.test";
const ASKS = ActionSchema.parse("AskingStepper:ask");
const TURN_KEY = { controller: "did:key:zTurn", expires: "2026-01-01T00:30:00.000Z", actions: [ASKS] };
const QUESTION_NOTE = "question-1";

let signed: TDelegationTo[];
let kept: TTurnDelegation[];
let sent: TTurnEnvelope[];
/** What the stream does after actuality recorded the question. */
let ends: () => void;

/** A page that holds `holds`, over an instance whose conversation declares a step that opens a turn's key where `opensKeys` states so. */
function aPage(holds: readonly TAction[], opensKeys = true): TTurnScope {
	const step = (method: string) => ({ method });
	const conduit = {
		follow: () => Promise.resolve(TURN_KEY),
		followStream: (link: TLink, onChunk: (chunk: TStreamChunk) => void, { onStart }: { onStart?: () => void }) => {
			const { params } = link as unknown as { params: Record<string, string> };
			sent.push(TurnEnvelopeSchema.parse(JSON.parse(params[ASK_PARAM.question] ?? "")));
			onStart?.();
			onChunk({ recorded: { persistedAs: NOTE_LABEL, id: QUESTION_NOTE } } as TStreamChunk);
			ends();
			return Promise.resolve();
		},
	};
	const scope: Partial<Record<keyof TTurnScope, unknown>> = {
		conversation: new Machine<TConversationState, TConversationEvent>(new Cell(CLOSED_CONVERSATION), new Cell(null), transition),
		chosen: () => ({ targetType: "AskingModel", changedBy: [], steps: { ask: step("AskingStepper-ask"), ...(opensKeys ? { turnKey: step("AskingStepper-openTurn") } : {}) } }),
		conduit: () => conduit,
		verifiesDelegations: () => true,
		delegate: (to: TDelegationTo) => {
			signed.push(to);
			return Promise.resolve({
				id: `urn:delegation:${signed.length}`,
				controller: to.controller,
				parentCapability: `${ZCAP_ROOT_PREFIX}page`,
				allowedAction: to.wanted,
				expires: to.expires,
			});
		},
		holds: () => holds,
		may: (action: string) => (holds as readonly string[]).includes(action),
		allowance: () => Promise.resolve([]),
		origin: () => ORIGIN,
		clock: { now: () => Date.parse("2026-01-01T00:00:00.000Z"), frame: () => () => undefined },
		held: new Map(),
		called: () => undefined,
		keepDelegation: (delegation: TTurnDelegation) => Promise.resolve(void kept.push(delegation)),
		report: () => undefined,
	};
	return scope as unknown as TTurnScope;
}

const asking = (scope: TTurnScope, session?: string, receives: typeof Access.confidential | typeof Access.unrestricted = Access.unrestricted) =>
	startTurn(scope, {
		prompt: "what is left",
		envelope: { patterns: [], viewLd: [], ...(session === undefined ? {} : { session }) },
		target: "openai:a-model",
		receives,
		readLevel: Access.confidential,
	});
const addressOf = (session: string | undefined): string => recordAddress(recordsAt(ORIGIN), CONVERSATION_LABEL, String(session));

beforeEach(() => {
	[signed, kept, sent] = [[], [], []];
	ends = () => undefined;
});

describe("the delegations a page signs for a question's turn", () => {
	const PRIVATE_PAGE = [readAction(Access.confidential), ASKS];

	it("are one over the instance, which reads unrestricted records alone for a host that is sent no confidential one, and one over the conversation, which reads its confidential records", async () => {
		await asking(aPage(PRIVATE_PAGE));
		const [envelope] = sent;
		expect(signed.map(({ target, wanted }) => ({ target, wanted }))).toEqual([
			{ target: ORIGIN, wanted: [readAction(Access.unrestricted), ASKS] },
			{ target: addressOf(envelope?.session), wanted: [readAction(Access.confidential)] },
		]);
		expect(new Set(signed.map(({ controller, expires }) => `${controller} ${expires}`)).size, "both are to the one key, and end when it ends").toBe(1);
		expect(envelope?.delegations?.map(({ id }) => id)).toEqual(["urn:delegation:1", "urn:delegation:2"]);
	});

	it("name a conversation whose id the page made before its first question, which the conversation takes once actuality records the question", async () => {
		const scope = aPage(PRIVATE_PAGE);
		await asking(scope);
		const session = sent[0]?.session;
		expect(session).toBeDefined();
		expect(session).not.toBe(QUESTION_NOTE);
		expect(scope.conversation.state.get().session).toBe(session);
	});

	it("are sent again with the next question of the conversation, and signed anew for another conversation", async () => {
		const scope = aPage(PRIVATE_PAGE);
		await asking(scope);
		await asking(scope, sent[0]?.session);
		expect(signed, "the conversation's next question").toHaveLength(2);
		await asking(scope, "another-conversation");
		expect(signed.at(-1)?.target).toBe(addressOf("another-conversation"));
	});

	it("don't include one over the conversation where the page reads no confidential record", async () => {
		await asking(aPage([readAction(Access.unrestricted), ASKS]));
		expect(signed.map(({ target }) => target)).toEqual([ORIGIN]);
	});

	it("aren't stated as one list: the turn states what it was given over the instance, and each is kept with the conversation it is over", async () => {
		const ended = await asking(aPage(PRIVATE_PAGE));
		expect(ended.delegated, "a confidential read of the conversation alone isn't a confidential read of the instance").toEqual([readAction(Access.unrestricted), ASKS]);
		expect(kept.map(({ capability, actions, conversation }) => ({ capability, actions, conversation }))).toEqual([
			{ capability: "urn:delegation:1", actions: [readAction(Access.unrestricted), ASKS], conversation: undefined },
			{ capability: "urn:delegation:2", actions: [readAction(Access.confidential)], conversation: sent[0]?.session },
		]);
	});

	it("are let go once a turn fails, as one that rests on a revoked delegation does, so the conversation's next question signs others", async () => {
		const scope = aPage(PRIVATE_PAGE);
		await asking(scope);
		const session = sent[0]?.session;
		ends = () => {
			throw new Error("the delegation was revoked");
		};
		expect((await asking(scope, session)).status).toBe(STATUS.failed);
		expect(signed).toHaveLength(2);
		ends = () => undefined;
		await asking(scope, session);
		expect(signed).toHaveLength(4);
	});

	it("aren't signed for a conversation without a step that opens a turn's key, whose first record names its session", async () => {
		const scope = aPage(PRIVATE_PAGE, false);
		await asking(scope);
		expect(signed).toEqual([]);
		expect(sent[0]?.session).toBeUndefined();
		expect(scope.conversation.state.get().session).toBe(QUESTION_NOTE);
	});
});
