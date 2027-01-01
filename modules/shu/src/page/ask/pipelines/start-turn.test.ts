/** What the page signs for the agent a question asks, and when: what the line beside Send states, for the question's conversation, where no grant in force allows it. And what a reader allows it beyond that. */
import { beforeEach, describe, expect, it } from "vitest";
import { Machine } from "@haibun/core/lib/machines/machine.js";
import { Cell } from "@haibun/core/lib/machines/cell.js";
import { Access, type Visibility } from "@haibun/core/lib/domains/access-levels.js";
import { ActionSchema, readAction, type TAction, ZCAP_CAVEAT, ZCAP_ROOT_PREFIX } from "@haibun/core/lib/domains/actions.js";
import { CAVEAT_TYPE } from "@haibun/core/lib/domains/caveats.js";
import { ASK_PARAM, GRANTS_PARAM } from "@haibun/core/lib/conversation/domains/conversation-names.js";
import { TurnEnvelopeSchema, type TTurnEnvelope } from "@haibun/core/lib/conversation/domains/conversation.js";
import { CONVERSATION_LABEL, NOTE_LABEL } from "@haibun/core/lib/domains/record-labels.js";
import { recordsAt } from "@haibun/core/lib/domains/resource-identity.js";
import { recordAddress } from "@haibun/core/lib/records/derivations/record-iri.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import type { TStreamChunk } from "@haibun/core/lib/step-stream-context.js";
import type { TDelegationTo } from "../../authority/delegation/pipelines/delegate.js";
import type { TLink } from "../../domains/links.js";
import { CLOSED_CONVERSATION, transition } from "../machines/conversation.js";
import type { TConversationEvent, TConversationState } from "../domains/conversation.js";
import type { TTurnScope } from "../ports.js";
import { AgentGrants, READS_NOTHING_REFUSAL, turnEndedRefusal } from "./agent-grants.js";
import { startTurn } from "./start-turn.js";

const ORIGIN = "https://bakery.test";
const NOW = Date.parse("2026-01-01T00:00:00.000Z");
/** When what the page was given ends, and so a grant that states no period. */
const PAGE_ENDS = "2026-01-02T00:00:00.000Z";
const ASKS = ActionSchema.parse("AskingStepper:ask");
const WRITES = ActionSchema.parse("Graph:write");
const TARGET = "openai:a-model";
const AGENT_TYPE = "AskingModel";
const AGENT = { agent: TARGET, controller: "did:key:zAgent", actions: [ASKS] };
const METHOD = { ask: "AskingStepper-ask", agent: "AskingStepper-readAgent", grant: "AskingStepper-allowAgent" };
const QUESTION_NOTE = "question-1";

let signed: TDelegationTo[];
let sent: TTurnEnvelope[];
/** The grants the instance holds to the agent. */
let inForce: Record<string, unknown>[];

/** A page that holds `holds`, over an instance whose conversation declares the steps of an agent where `hasAgent` states so. */
function aPage(holds: readonly TAction[], hasAgent = true): TTurnScope {
	const step = (method: string) => ({ method });
	const paramsOf = (link: TLink) => (link as unknown as { params: Record<string, string> }).params;
	const conduit = {
		follow: (link: TLink) => {
			const grants = paramsOf(link)[GRANTS_PARAM];
			if (grants !== undefined) inForce = [...inForce, ...JSON.parse(grants)];
			return Promise.resolve({ ...AGENT, grants: inForce });
		},
		followStream: (link: TLink, onChunk: (chunk: TStreamChunk) => void, { onStart }: { onStart?: () => void }) => {
			sent.push(TurnEnvelopeSchema.parse(JSON.parse(paramsOf(link)[ASK_PARAM.question] ?? "")));
			onStart?.();
			onChunk({ recorded: { persistedAs: NOTE_LABEL, id: QUESTION_NOTE } } as TStreamChunk);
			return Promise.resolve();
		},
	};
	const scope: Partial<Record<keyof TTurnScope, unknown>> = {
		conversation: new Machine<TConversationState, TConversationEvent>(new Cell(CLOSED_CONVERSATION), new Cell(null), transition),
		chosen: () => ({ targetType: AGENT_TYPE, changedBy: [], steps: { ask: step(METHOD.ask), ...(hasAgent ? { agent: step(METHOD.agent), grant: step(METHOD.grant) } : {}) } }),
		conduit: () => conduit,
		verifiesDelegations: () => true,
		delegate: (to: TDelegationTo) => {
			signed.push(to);
			return Promise.resolve({
				id: `urn:delegation:${signed.length}`,
				controller: to.controller,
				parentCapability: `${ZCAP_ROOT_PREFIX}page`,
				invocationTarget: to.target,
				allowedAction: to.wanted,
				expires: to.expires ?? PAGE_ENDS,
				[ZCAP_CAVEAT]: to.limits,
			});
		},
		holds: () => holds,
		may: (action: string) => (holds as readonly string[]).includes(action),
		origin: () => ORIGIN,
		clock: { now: () => NOW, frame: () => () => undefined },
		agents: new Cell({}),
		called: () => undefined,
		report: () => undefined,
	};
	return scope as unknown as TTurnScope;
}

const asking = (scope: TTurnScope, session?: string, receives: Visibility = Access.unrestricted) =>
	startTurn(scope, {
		prompt: "what is left",
		envelope: { patterns: [], viewLd: [], ...(session === undefined ? {} : { session }) },
		target: TARGET,
		receives,
		readLevel: Access.confidential,
	});
const addressOf = (label: string, id: string | undefined): string => recordAddress(recordsAt(ORIGIN), label, String(id));
const within = (label: string, id: string | undefined) => ({ type: CAVEAT_TYPE.partOf, partOf: addressOf(label, id) });
const PRIVATE_PAGE = [readAction(Access.confidential), ASKS, WRITES];

beforeEach(() => {
	[signed, sent, inForce] = [[], [], []];
});

describe("what a page signs for the agent a question asks", () => {
	it("is one grant over the instance, which reads unrestricted records alone for a host that is sent no confidential one, one over the conversation, and one over the agent's own record, each for the conversation alone", async () => {
		await asking(aPage(PRIVATE_PAGE));
		const session = sent[0]?.session;
		const limits = [within(CONVERSATION_LABEL, session)];
		expect(signed).toEqual([
			{ controller: AGENT.controller, target: ORIGIN, wanted: [readAction(Access.unrestricted), ASKS], limits },
			{ controller: AGENT.controller, target: addressOf(CONVERSATION_LABEL, session), wanted: [readAction(Access.confidential)], limits },
			{ controller: AGENT.controller, target: addressOf(AGENT_TYPE, TARGET), wanted: [readAction(Access.confidential)], limits },
		]);
		expect(
			inForce.map(({ id }) => id),
			"each is recorded before the question is sent",
		).toEqual(["urn:delegation:1", "urn:delegation:2", "urn:delegation:3"]);
	});

	it("doesn't name the agent's own record for a host that is sent confidential records, since the read of the instance holds it", async () => {
		await asking(aPage(PRIVATE_PAGE), undefined, Access.confidential);
		expect(signed.map(({ target }) => target)).toEqual([ORIGIN, addressOf(CONVERSATION_LABEL, sent[0]?.session)]);
	});

	it("names a conversation whose id the page made before its first question, which the conversation takes once actuality records the question", async () => {
		const scope = aPage(PRIVATE_PAGE);
		await asking(scope);
		const session = sent[0]?.session;
		expect(session).toBeDefined();
		expect(session).not.toBe(QUESTION_NOTE);
		expect(scope.conversation.state.get().session).toBe(session);
	});

	it("is signed once for a conversation, and again for another conversation and where a grant was withdrawn", async () => {
		const scope = aPage(PRIVATE_PAGE);
		await asking(scope);
		const session = sent[0]?.session;
		await asking(scope, session);
		expect(signed, "the conversation's next question").toHaveLength(3);
		await asking(scope, "another-conversation");
		expect(signed.slice(3).map(({ target }) => target)).toContain(addressOf(CONVERSATION_LABEL, "another-conversation"));
		inForce = inForce.filter(({ id }) => id !== "urn:delegation:1");
		await asking(scope, session);
		expect(
			signed.slice(6).map(({ target }) => target),
			"the withdrawn grant alone",
		).toEqual([ORIGIN]);
	});

	it("doesn't include a grant over the conversation where the page reads no confidential record, and is refused where it reads nothing", async () => {
		await asking(aPage([readAction(Access.unrestricted), ASKS]));
		expect(signed.map(({ target }) => target)).toEqual([ORIGIN]);
		await expect(asking(aPage([ASKS]))).rejects.toThrow(READS_NOTHING_REFUSAL);
	});

	it("is nothing for a conversation without an agent, whose first record names its session", async () => {
		const scope = aPage(PRIVATE_PAGE, false);
		await asking(scope);
		expect(signed).toEqual([]);
		expect(sent[0]?.session).toBeUndefined();
		expect(scope.conversation.state.get().session).toBe(QUESTION_NOTE);
	});
});

describe("a step a reader allows the agent", () => {
	const SAVE = { step: stepMethodName("GraphStepper", "save"), actions: [WRITES, ASKS] };
	const forSave = { type: CAVEAT_TYPE.step, step: [SAVE.step] };
	const use = { session: "talk", runs: "q-1" };

	it("is one grant of each action the step requires, limited to that step and to what the reader chose", async () => {
		const grants = new AgentGrants(aPage(PRIVATE_PAGE));
		for (const scope of ["conversation", "turn", "hour", "standing"] as const) await grants.allow(TARGET, [SAVE], scope, use);
		const common = { controller: AGENT.controller, target: ORIGIN, wanted: SAVE.actions };
		expect(signed).toEqual([
			{ ...common, limits: [forSave, within(CONVERSATION_LABEL, "talk")] },
			{ ...common, limits: [forSave, within(NOTE_LABEL, "q-1")] },
			{ ...common, limits: [forSave], expires: "2026-01-01T01:00:00.000Z" },
			{ ...common, limits: [forSave] },
		]);
	});

	it("is allowed for this turn only while the turn runs", async () => {
		await expect(new AgentGrants(aPage(PRIVATE_PAGE)).allow(TARGET, [SAVE], "turn", { session: "talk" })).rejects.toThrow(turnEndedRefusal(SAVE.step));
		expect(signed).toEqual([]);
	});

	it("is stated by the grant that allows it where it is used, and by none elsewhere or for another step", async () => {
		const grants = new AgentGrants(aPage(PRIVATE_PAGE));
		await grants.allow(TARGET, [SAVE], "turn", use);
		expect(grants.allowedBy(TARGET, SAVE, use)?.id).toBe("urn:delegation:1");
		expect(grants.allowedBy(TARGET, SAVE, { session: "talk" }), "once the turn ended").toBeUndefined();
		expect(grants.allowedBy(TARGET, { ...SAVE, step: stepMethodName("GraphStepper", "remove") }, use)).toBeUndefined();
		expect(grants.allowedBy("openai:another", SAVE, use), "another agent").toBeUndefined();
	});
});
