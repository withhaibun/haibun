// @vitest-environment jsdom
/**
 * The ask's compact surface: what a turn needs permission for is one card, with Run and the key that signs behind its disclosure, what the agent is allowed is
 * in its settings, a question's files are one line behind an attach icon, and choosing the ask mode focuses the draft.
 */
import "fake-indexeddb/auto";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { A_CATALOG, CHAT_DECLARED, CHAT_STEP, CHAT_STEPPER, captureViewDrawer, chatDispatch, AGENT_STEP } from "./chat-pane.test-fake.js";
import { CAPABILITY_LABEL, readAction, requiredAction, ZCAP_CAVEAT, ZCAP_ROOT_PREFIX } from "@haibun/core/lib/domains/actions.js";
import {
	hydrate,
	openReportingPage,
	PAGE_ACTUALITY,
	pageHoldsWhere,
	servedWith,
	setupShuTest,
	type TDispatch,
	type TShuTestHandle,
	mounted,
	nextTask,
} from "../../../test/setup.js";
import "../../components/shu-combobox.js";
import { NOTHING_ALLOWED_YET, READING_ALLOWED, ShuAsk } from "./shu-ask.js";
import { forgetPageAuthority } from "../../authority/controllers/page-authority-controller.js";
import type { ShuPermissionRequest } from "./shu-permission-request.js";
import {
	allowLabel,
	ASK_AGAIN_LABEL,
	ASSUMING_PARAM,
	RPC_METHOD,
	runRefusedLabel,
	undelegableSaid,
	SHU_ATTR,
	SHU_TAG,
	DENY_LABEL,
	includeStepLabel,
	SIGNING_SAID,
} from "../../../domains/elements.js";
import { EARL_LABEL } from "@haibun/core/lib/domains/earl.js";
import { anIndividual } from "@haibun/core/lib/conversation/domains/context-patterns.js";
import type { TPageRefusal } from "../../domains/refusal.js";
import { agentsRead, CLOSED_CONVERSATION, conversationState } from "../controllers/conversation-controller.js";
import { CAVEAT_TYPE } from "@haibun/core/lib/domains/caveats.js";
import { CONVERSATION_LABEL, NOTE_LABEL } from "@haibun/core/lib/domains/record-labels.js";
import { recordsAt } from "@haibun/core/lib/domains/resource-identity.js";
import { recordAddress } from "@haibun/core/lib/records/derivations/record-iri.js";
import { GRANTS_PARAM } from "@haibun/core/lib/conversation/domains/conversation-names.js";
import { pageOrigin } from "../../controllers/route-controller.js";
import { GRANT_SCOPES } from "../../../domains/grant-scope.js";
import { counted } from "@haibun/core/lib/domains/hypermedia.js";
import { STATUS } from "@haibun/core/lib/domains/protocol.js";
import type { TAskedTurn } from "../domains/conversation.js";
import { ActionSchema, EVERY_ACTION, type TAction } from "@haibun/core/lib/domains/actions.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { REF_DENOTES } from "@haibun/core/lib/domains/references.js";
import { pagePinned } from "../../adapters/page-held.js";
import "../../authority/delegation/root.js";
import { pageDrawer } from "../../controllers/page-cell-controller.js";
import { PAGE_DRAWER } from "../../domains/settings.js";
import { AUTHORITY_LABEL } from "./shu-chat-message.js";
import { SHU_TARGETS } from "../../../domains/concern-targets.js";
import { HOLDER_SAID, HOST_IS_SENT, PHRASE, TURN_READS, WHILE_IT_RESPONDS_HERE } from "../../../domains/guide.js";
import { hydrateFromDom } from "../../controllers/hydration-controller.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";

/** The action the turn lacked, which the page holds, and the step that required it. */
const LACKED = ActionSchema.parse("Graph:write");
const STEP = stepMethodName("GraphStepper", "createTyped");
/** The model the turn asked, as the catalog names it, and its agent. */
const MODEL = "openai:a-model";
const AGENT = { agent: MODEL, controller: "did:key:zAgent" };

/** A turn that ended and was refused a call of `STEP` for lacking `LACKED`. */
const ENDED_TURN: TAskedTurn = {
	prompt: "write it",
	response: "refused",
	context: [],
	askId: "ask-1",
	bundle: [],
	assuming: null,
	generatedAtTime: "2026-12-01T00:00:00.000Z",
	status: STATUS.completed,
	calls: [],
	progress: "",
	session: "ask-1",
	stoppedBy: "",
	target: MODEL,
	refused: [{ step: STEP, action: LACKED, args: { label: "Note" }, requires: { step: STEP, actions: [LACKED] } }],
	requested: [],
	decided: [],
};

/** The assertion set the branch of a turn runs under, which the turn's question names among its records. */
const SET = { persistedAs: EARL_LABEL.assertionSet, id: "set-1" };
/** What a proof under the set returns or throws, and the parameters of each one the pane followed. */
let proved: () => unknown = () => ({});
const proofs: Array<Record<string, unknown>> = [];
const chat = chatDispatch((step) => (step === CHAT_STEP.sessions ? { sessions: [], ...counted(0) } : step === CHAT_STEP.catalog ? A_CATALOG : {}));
/** Actuality's response to the pane: a proof under an assertion set, and else what the chat's steps return. */
const dispatch: TDispatch = (method, params, link) => {
	if (method !== RPC_METHOD.ASSUMING) return chat(method, params, link);
	proofs.push(params);
	return proved();
};

let t: TShuTestHandle;
let drawer: ReturnType<typeof captureViewDrawer>;
beforeEach(async () => {
	drawer = captureViewDrawer();
	inForce = [];
	recording = () => undefined;
	reading = Promise.resolve();
	agentsRead.set({});
	proofs.length = 0;
	proved = () => ({});
	t = setupShuTest({ dispatch });
	await openReportingPage(undefined, [LACKED]);
	conversationState.set(CLOSED_CONVERSATION);
});
afterEach(() => {
	conversationState.set(CLOSED_CONVERSATION);
	drawer.dispose();
	t.teardown();
});

async function anAsk(settings: boolean): Promise<ShuAsk> {
	const el = new ShuAsk();
	if (settings) el.setAttribute(SHU_ATTR.SHOW_CONTROLS, "");
	await mounted(el);
	// The pane reads the steps, its catalog and its sessions as it opens, and draws as each read ends.
	await nextTask();
	await el.updateComplete;
	// The card is its own element, which draws after the pane does.
	await Promise.all([...(el.shadowRoot?.querySelectorAll<ShuPermissionRequest>(SHU_TAG.PERMISSION_REQUEST) ?? [])].map((card) => card.updateComplete));
	await nextTask();
	return el;
}

/** The grants the instance holds to the agent, which its steps return. */
let inForce: Record<string, unknown>[] = [];
/** What the instance does as it records a grant, which a test has refuse it. */
let recording: () => void = () => undefined;
/** What the instance waits for before it returns the agent. */
let reading: Promise<void> = Promise.resolve();
const requiredBy = (step: string) => requiredAction(CHAT_STEPPER, step, CHAT_DECLARED[step] ?? {});
const ASKS = requiredBy(CHAT_STEP.ask);
const TALK = "conversation-1";
const SESSIONS = { sessions: [{ session: TALK, label: "what is left", generatedAtTime: "2026-12-01T00:00:00.000Z", turns: 1 }], ...counted(1) };
/** When what the page was given ends. */
const PAGE_ENDS = "2099-01-01T00:00:00.000Z";

/** Opens a page that was given `holds`, whose deployment verifies delegations and holds the grants it signs to an agent. */
async function grantingPage(holds: readonly string[]): Promise<void> {
	// Signs for the page in place of the JSON-LD suite, whose signatures an instance's verifier checks: each delegation states the chain it descends through.
	pagePinned("__SHU_DELEGATION_SIGNER__", () => ({
		sign: (document, parent) => Promise.resolve({ ...document, proof: { proofPurpose: "capabilityDelegation", capabilityChain: [String(parent.parentCapability), parent] } }),
		signCredential: (credential) => Promise.resolve(credential),
	}));
	const agentOf = (params: Record<string, unknown>) => {
		const grants = params[GRANTS_PARAM];
		if (typeof grants === "string") {
			recording();
			inForce = [...inForce, ...JSON.parse(grants)];
		}
		return { ...AGENT, actions: [ASKS], grants: inForce };
	};
	t.answers(
		chatDispatch(
			(step, params) =>
				step === CHAT_STEP.sessions
					? SESSIONS
					: step === CHAT_STEP.catalog
						? A_CATALOG
						: step === AGENT_STEP.read
							? reading.then(() => agentOf(params))
							: step === AGENT_STEP.grant
								? agentOf(params)
								: {},
			{ steps: [...Object.values(CHAT_STEP), ...Object.values(AGENT_STEP)] },
		),
	);
	hydrate({ actualityId: PAGE_ACTUALITY, settings: servedWith({ verifiesDelegations: true }) });
	hydrateFromDom();
	const { controller } = await openReportingPage();
	forgetPageAuthority();
	const given = {
		id: "urn:uuid:given",
		parentCapability: `${ZCAP_ROOT_PREFIX}${encodeURIComponent(pageOrigin())}`,
		controller,
		invocationTarget: pageOrigin(),
		allowedAction: [...new Set([...holds, ...[CHAT_STEP.catalog, CHAT_STEP.sessions, AGENT_STEP.read, AGENT_STEP.grant].map(requiredBy)])],
		expires: PAGE_ENDS,
	};
	await openReportingPage(() => Promise.resolve({ delegations: [given] }));
}

/** A grant in force to the agent, as its signed document. */
const aGrant = (id: string, of: Record<string, unknown> = {}) => ({
	id,
	controller: AGENT.controller,
	parentCapability: `${ZCAP_ROOT_PREFIX}${encodeURIComponent(pageOrigin())}`,
	invocationTarget: pageOrigin(),
	allowedAction: [readAction(Access.confidential)],
	expires: PAGE_ENDS,
	...of,
});

const within = <E extends Element>(root: ParentNode | null | undefined, selector: string): E => {
	const found = root?.querySelector<E>(selector);
	if (!found) throw new Error(`${selector} isn't rendered`);
	return found;
};

/** The card that states what the last turn needs, and a control or a statement in it by its page target. */
const cardOf = (el: ShuAsk): HTMLElement => within<HTMLElement>(el.shadowRoot, SHU_TAG.PERMISSION_REQUEST);
const inCard = <E extends HTMLElement = HTMLElement>(el: ShuAsk, target: Exclude<keyof typeof SHU_TARGETS & `turn-${string}`, "turn-decision">): E[] => [
	...cardOf(el).querySelectorAll<E>(targetSelector(SHU_TARGETS[target])),
];
const OTHER_STEP = stepMethodName("GraphStepper", "updateVertex");

describe("what a turn was refused", () => {
	it("is one card that names each step once, with one choice, one press that allows it and one that doesn't, and the calls and the key that signs behind its disclosure", async () => {
		await grantingPage([LACKED, ASKS]);
		const [call] = ENDED_TURN.refused;
		if (call === undefined) throw new Error("the turn was refused no call");
		conversationState.set({ ...CLOSED_CONVERSATION, asked: { ...ENDED_TURN, refused: [call, { ...call, args: { label: "Another" } }] } });
		const el = await anAsk(false);
		const [line, ...more] = inCard(el, "turn-request");
		expect(more, "two calls of one step are one line").toEqual([]);
		expect(line?.querySelector(`${SHU_TAG.REF}[kind="step"]`)?.textContent).toBe(STEP);
		expect(line?.querySelector(`${SHU_TAG.REF}[kind="action"]`)?.textContent).toBe(LACKED);
		const behind = within<HTMLDetailsElement>(cardOf(el), "details");
		const upFront = [...cardOf(el).querySelectorAll("button")].filter((button) => !behind.contains(button));
		expect(upFront.map((button) => button.textContent)).toEqual([allowLabel(true), DENY_LABEL]);
		expect(cardOf(el).querySelector('input[type="checkbox"]'), "one step needs no choice among steps").toBeNull();
		expect(behind.open).toBe(false);
		expect(behind.matches(targetSelector(SHU_TARGETS["turn-review"])), "a feature opens the disclosure by its target").toBe(true);
		expect([...behind.querySelectorAll(targetSelector(SHU_TARGETS["turn-run"]))].map((run) => run.getAttribute("aria-label"))).toEqual([
			runRefusedLabel(STEP),
			runRefusedLabel(STEP),
		]);
		expect(
			[...(inCard(el, "turn-allow-scope")[0]?.children ?? [])].map((option) => option.textContent),
			"the turn ended, so it isn't offered",
		).toEqual(["conversation", "quarterHour", "hour", "day", "standing"].map((name) => GRANT_SCOPES[name as keyof typeof GRANT_SCOPES].said));
		expect(behind.textContent).toContain("Signed by");
		expect(namesOf(behind), "the key that signs is named as every view names it").toContain(HOLDER_SAID.browser);
		pageDrawer.set(null);
		[...behind.querySelectorAll("button")].find((button) => button.textContent === "what it holds")?.click();
		expect(pageDrawer.get(), "what it holds opens the page's authority").toBe(PAGE_DRAWER.ACCESS);
	});

	it("is allowed for the conversation by one grant of its step, and the same press sends the question again to the agent it was allowed", async () => {
		await grantingPage([LACKED, ASKS]);
		conversationState.set({ ...CLOSED_CONVERSATION, asked: ENDED_TURN });
		const el = await anAsk(false);
		const again = vi.spyOn(el, "askAgain").mockResolvedValue();
		inCard(el, "turn-allow")[0]?.click();
		await el.updateComplete;
		expect(cardOf(el).textContent, "the press states at once what the page does").toContain(SIGNING_SAID);
		expect(el.getAttribute(SHU_ATTR.ARIA_BUSY)).toBe("true");
		await vi.waitFor(() => expect(inForce).toHaveLength(1));
		expect(inForce).toMatchObject([{ controller: AGENT.controller, allowedAction: [LACKED], invocationTarget: pageOrigin(), expires: PAGE_ENDS }]);
		expect(inForce[0]?.[ZCAP_CAVEAT]).toEqual(
			expect.arrayContaining([
				{ type: CAVEAT_TYPE.step, step: [STEP] },
				{ type: CAVEAT_TYPE.partOf, partOf: recordAddress(recordsAt(pageOrigin()), CONVERSATION_LABEL, String(ENDED_TURN.session)) },
			]),
		);
		await vi.waitFor(() =>
			expect(conversationState.get().asked?.decided, "the turn states the permission").toMatchObject([{ allowed: { step: STEP }, grant: { id: inForce[0]?.id } }]),
		);
		await vi.waitFor(() => expect(again).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ session: ENDED_TURN.session, question: ENDED_TURN.askId, target: MODEL })));
		await vi.waitFor(() => expect(inCard(el, "turn-ask-again")[0]?.textContent, "a question that wasn't sent can be sent from the card").toBe(ASK_AGAIN_LABEL));
		expect([...inCard(el, "turn-allow"), ...inCard(el, "turn-request")], "nothing is left to decide").toEqual([]);
	});

	it("signs a grant of each step the reader includes, and none of a step they leave out", async () => {
		await grantingPage([LACKED, ASKS]);
		const third = stepMethodName("GraphStepper", "referenceEdge");
		const refused = [STEP, OTHER_STEP, third].map((step) => ({ step, action: LACKED, args: {}, requires: { step, actions: [LACKED] } }));
		conversationState.set({ ...CLOSED_CONVERSATION, asked: { ...ENDED_TURN, refused } });
		const el = await anAsk(false);
		vi.spyOn(el, "askAgain").mockResolvedValue();
		within<HTMLInputElement>(cardOf(el), `[aria-label="${includeStepLabel(OTHER_STEP)}"]`).click();
		inCard(el, "turn-allow")[0]?.click();
		await vi.waitFor(() => expect(inCard(el, "turn-request"), "the step they left out is still to decide").toHaveLength(1));
		const steps = inForce.flatMap((grant) => (grant[ZCAP_CAVEAT] as { step?: string[] }[]).flatMap(({ step }) => (step === undefined ? [] : [step])));
		expect(steps, "each step has a grant of its own").toEqual([[STEP], [third]]);
	});

	it("shows in the card why the step couldn't be allowed, with the press that allows it still there", async () => {
		await grantingPage([LACKED, ASKS]);
		conversationState.set({ ...CLOSED_CONVERSATION, asked: ENDED_TURN });
		const el = await anAsk(false);
		const again = vi.spyOn(el, "askAgain").mockResolvedValue();
		recording = () => {
			throw new Error("the instance records no permission");
		};
		inCard(el, "turn-allow")[0]?.click();
		const refusal = await vi.waitFor(() => within<HTMLElement & { refusal: TPageRefusal }>(cardOf(el), SHU_TAG.REFUSAL));
		expect(refusal.refusal.error).toContain("the instance records no permission");
		expect(inCard(el, "turn-allow")).toHaveLength(1);
		expect(again).not.toHaveBeenCalled();
	});

	it("names the step beneath the called one that lacked the action, which is the step allowed", async () => {
		await grantingPage([LACKED, ASKS]);
		const beneath = stepMethodName("GraphStepper", "writeFact");
		const refused = ENDED_TURN.refused.map((call) => ({ ...call, requires: { step: beneath, actions: [LACKED] } }));
		conversationState.set({ ...CLOSED_CONVERSATION, asked: { ...ENDED_TURN, refused } });
		const el = await anAsk(false);
		expect([...(inCard(el, "turn-request")[0]?.querySelectorAll(`${SHU_TAG.REF}[kind="step"]`) ?? [])].map((ref) => ref.textContent)).toEqual([beneath, STEP]);
	});
});

/** What the links to records under `root` read as. */
const namesOf = (root: ParentNode): (string | undefined)[] =>
	[...root.querySelectorAll(`${SHU_TAG.REF}[kind="${REF_DENOTES.individual}"]`)].map((ref) => ref.shadowRoot?.querySelector("code")?.textContent);

/** A turn's request for the step `STEP`, which requires `action`. */
const requestFor = (action: TAction, reason = "to create the note") => ({ step: STEP, actions: [action], reason });

describe("a step request", () => {
	const UNGIVEN = ActionSchema.parse("GraphStepper:exportGraph");
	const requesting = (action: TAction, of: Partial<TAskedTurn> = {}) =>
		conversationState.set({ ...CLOSED_CONVERSATION, asked: { ...ENDED_TURN, refused: [], requested: [requestFor(action)], ...of } });

	it("shows the reason, and is allowed for the turn while the turn runs, and is then out of the card", async () => {
		await grantingPage([LACKED, ASKS]);
		requesting(LACKED, { status: STATUS.running });
		const el = await anAsk(false);
		const [line] = inCard(el, "turn-request");
		expect(inCard(el, "turn-reason").map(({ textContent }) => textContent)).toEqual([expect.stringContaining("to create the note")]);
		expect(line?.querySelector(`${SHU_TAG.REF}[kind="step"]`)?.textContent).toBe(STEP);
		expect(line?.querySelector(`${SHU_TAG.REF}[kind="action"]`)?.textContent).toBe(LACKED);
		expect(inCard(el, "turn-run")).toEqual([]);
		const [allow] = inCard<HTMLButtonElement>(el, "turn-allow");
		expect(allow?.textContent, "a turn that runs goes on, so its question isn't sent again").toBe(allowLabel(false));
		within<HTMLSelectElement>(cardOf(el), targetSelector(SHU_TARGETS["turn-allow-scope"])).value = "turn";
		allow?.click();
		await vi.waitFor(() => expect(cardOf(el).hidden).toBe(true));
		expect(inCard(el, "turn-ask-again"), "the turn goes on by itself").toEqual([]);
		conversationState.set({ ...conversationState.get(), asked: { ...ENDED_TURN, ...conversationState.get().asked, status: STATUS.completed } as TAskedTurn });
		await el.updateComplete;
		expect(cardOf(el).hidden, "a permission for the turn decided the step, though it ended with the turn").toBe(true);
		expect(inForce[0]?.[ZCAP_CAVEAT]).toEqual(
			expect.arrayContaining([{ type: CAVEAT_TYPE.partOf, partOf: recordAddress(recordsAt(pageOrigin()), NOTE_LABEL, String(ENDED_TURN.askId)) }]),
		);
	});

	it("states that it requests every action, and why the page can't allow it where it wasn't given that", async () => {
		await grantingPage([LACKED, ASKS]);
		requesting(ActionSchema.parse(EVERY_ACTION));
		const el = await anAsk(false);
		expect(el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["turn-allow"]))).toBeNull();
		expect(el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["turn-deny"]))).not.toBeNull();
		expect(el.shadowRoot?.textContent).toContain("This requests every action.");
		expect(el.shadowRoot?.textContent).toContain(undelegableSaid([EVERY_ACTION]));
	});

	it("names, of the actions it can't allow, those alone that the page wasn't given", async () => {
		await grantingPage([LACKED, ASKS]);
		conversationState.set({ ...CLOSED_CONVERSATION, asked: { ...ENDED_TURN, refused: [], requested: [{ ...requestFor(LACKED), actions: [LACKED, UNGIVEN] }] } });
		expect((await anAsk(false)).shadowRoot?.textContent).toContain(undelegableSaid([UNGIVEN]));
	});

	it("is declined without a grant, which the turn then states, and the card is gone", async () => {
		await grantingPage([LACKED, ASKS]);
		requesting(LACKED);
		const el = await anAsk(false);
		within<HTMLButtonElement>(el.shadowRoot, targetSelector(SHU_TARGETS["turn-deny"])).click();
		await vi.waitFor(() => expect(cardOf(el).hidden).toBe(true));
		expect(conversationState.get().asked?.decided).toEqual([{ allowed: { step: STEP, actions: [LACKED] } }]);
		expect(inForce).toEqual([]);
	});
});

describe("a refused call of a branch that runs under an assertion set", () => {
	const run = async (): Promise<ShuAsk> => {
		conversationState.set({ ...CLOSED_CONVERSATION, asked: { ...ENDED_TURN, bundle: [anIndividual("Email", "e-1"), anIndividual(SET.persistedAs, SET.id)], assuming: SET } });
		const el = await anAsk(false);
		within<HTMLButtonElement>(el.shadowRoot, targetSelector(SHU_TARGETS["turn-run"])).click();
		return el;
	};

	it("is proved under the set through the assuming combinator, with the arguments of the model's call, and states that it records no step", async () => {
		const el = await run();
		const shown = await vi.waitFor(() => within<HTMLElement>(el.shadowRoot, targetSelector(SHU_TARGETS["turn-proved-assuming"])));
		expect(proofs).toEqual([{ [ASSUMING_PARAM.set]: SET, [ASSUMING_PARAM.statements]: { method: STEP, params: { label: "Note" } } }]);
		expect(shown.querySelector(SHU_TAG.REF)?.textContent).toContain(SET.id);
		expect(el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["turn-ran"])), "a proof under a set isn't a step's record the next question carries").toBeNull();
	});

	it("shows the refusal of a proof refused, beside the call, and offers the call again, since the remedy may have settled it", async () => {
		proved = () => {
			throw new Error("the set isn't held at this level");
		};
		const el = await run();
		const refusal = await vi.waitFor(() => within<HTMLElement & { refusal: TPageRefusal }>(el.shadowRoot, targetSelector(SHU_TARGETS["turn-run-refusal"])));
		expect(refusal.localName).toBe(SHU_TAG.REFUSAL);
		expect(refusal.refusal.error).toContain("the set isn't held at this level");
		proved = () => ({});
		within<HTMLButtonElement>(el.shadowRoot, targetSelector(SHU_TARGETS["turn-run"])).click();
		await vi.waitFor(() => within<HTMLElement>(el.shadowRoot, targetSelector(SHU_TARGETS["turn-proved-assuming"])));
		expect(el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["turn-run-refusal"])), "the refusal ends with the call that was proved").toBeNull();
		expect(el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["turn-run"])), "a proved call isn't run again").toBeNull();
	});
});

/** The ask with the settings of the agent its questions go to open. */
async function anAskShowingItsAgent(): Promise<ShuAsk> {
	const el = await anAsk(false);
	within<HTMLButtonElement>(el.shadowRoot, targetSelector(SHU_TARGETS["agent-settings"])).click();
	await el.updateComplete;
	return el;
}

describe("what the agent is allowed", () => {
	it("is in the agent's settings under Authority rather than up front, with the key that signs it", async () => {
		await grantingPage([LACKED, ASKS]);
		conversationState.set({ ...CLOSED_CONVERSATION, asked: { ...ENDED_TURN, refused: [] } });
		const el = await anAskShowingItsAgent();
		expect(el.shadowRoot?.querySelector(".turn-authority"), "the turn wasn't refused a call, so the authority isn't up front").toBeNull();
		const authority = within(drawer.root, `${SHU_TAG.FIELD}[label="${AUTHORITY_LABEL}"]`);
		expect(authority.textContent).toContain(NOTHING_ALLOWED_YET);
		expect(namesOf(authority), "the key is named as every view names it").toContain(HOLDER_SAID.browser);
	});

	it("lists each grant in force with its step, its conversation by name and its end, linked to the record that withdraws it", async () => {
		await grantingPage([readAction(Access.confidential), ASKS]);
		const ofTalk = { type: CAVEAT_TYPE.partOf, partOf: recordAddress(recordsAt(pageOrigin()), CONVERSATION_LABEL, TALK) };
		inForce = [
			aGrant("urn:talk", { [ZCAP_CAVEAT]: [{ type: CAVEAT_TYPE.step, step: [STEP] }, ofTalk] }),
			aGrant("urn:anywhere"),
			aGrant("urn:ended", { expires: "2026-01-01T00:30:00.000Z" }),
		];
		await anAskShowingItsAgent();
		const listed = await vi.waitFor(() => {
			const found = [...drawer.root.querySelectorAll(targetSelector(SHU_TARGETS["agent-grant"]))];
			expect(found).toHaveLength(2);
			return found;
		});
		const targets = listed.map((line) => [...line.querySelectorAll(SHU_TAG.REF)].map((ref) => JSON.parse(ref.getAttribute("linkTarget") ?? "{}")));
		const action = { action: readAction(Access.confidential) };
		expect(targets[1]).toEqual([action, { persistedAs: CAPABILITY_LABEL, id: "urn:anywhere" }]);
		expect(listed[1]?.textContent).toContain("in any conversation");
		expect(targets[0]?.slice(0, 2)).toEqual([{ method: STEP }, action]);
		expect(targets[0]?.at(-1)).toEqual({ persistedAs: CAPABILITY_LABEL, id: "urn:talk" });
	});
});

describe("what a question permits its agent", () => {
	const statedBy = async (holds: string[]): Promise<string> => {
		await grantingPage(holds);
		const el = await anAsk(true);
		return await vi.waitFor(() => {
			const said = within(el.shadowRoot, targetSelector(SHU_TARGETS["turn-given"])).textContent.replace(/\s+/g, " ").trim();
			expect(said).toContain(PHRASE.agentPermission.said);
			return said;
		});
	};

	it("is stated beside Send before the question is sent: what the agent uses and reads, where, and who is sent what it reads", async () => {
		const said = await statedBy([readAction(Access.confidential), ASKS]);
		expect(said).toContain(
			`${PHRASE.agentPermission.said} to use ${ASKS} and to read ${TURN_READS[Access.unrestricted]} and ${PHRASE.turnConversation.said} and ${PHRASE.agentInstructions.said}, ${WHILE_IT_RESPONDS_HERE}.`,
		);
		expect(said).toContain(`${MODEL} ${HOST_IS_SENT}`);
	});

	it("is stated once: where the agent is allowed it in the open conversation already, the line names the host alone", async () => {
		await grantingPage([readAction(Access.unrestricted), ASKS]);
		const inTalk = { [ZCAP_CAVEAT]: [{ type: CAVEAT_TYPE.partOf, partOf: recordAddress(recordsAt(pageOrigin()), CONVERSATION_LABEL, TALK) }] };
		inForce = [aGrant("urn:talk", { allowedAction: [readAction(Access.unrestricted), ASKS], ...inTalk })];
		conversationState.set({ ...CLOSED_CONVERSATION, status: "open", session: TALK });
		const el = await anAsk(true);
		await vi.waitFor(() => expect(within(el.shadowRoot, targetSelector(SHU_TARGETS["turn-given"])).textContent).toContain(HOST_IS_SENT));
		await vi.waitFor(() => expect(within(el.shadowRoot, targetSelector(SHU_TARGETS["turn-given"])).textContent).not.toContain(PHRASE.agentPermission.said));
	});

	it("waits for the read of the agent in words, since the line would otherwise leave out what sending permits", async () => {
		await grantingPage([readAction(Access.unrestricted), ASKS]);
		let read: () => void = () => undefined;
		reading = new Promise((resolve) => (read = resolve));
		const el = await anAsk(true);
		const said = () => within(el.shadowRoot, targetSelector(SHU_TARGETS["turn-given"])).textContent;
		await vi.waitFor(() => expect(said()).toContain(READING_ALLOWED));
		expect(said()).not.toContain(HOST_IS_SENT);
		read();
		await vi.waitFor(() => expect(said()).toContain(PHRASE.agentPermission.said));
	});

	it("doesn't name the conversation where the page reads no confidential record, since the agent then reads none", async () => {
		expect(await statedBy([readAction(Access.unrestricted), ASKS])).not.toContain(PHRASE.turnConversation.said);
	});
});

describe("a question's files", () => {
	it("are added through an attach icon after the draft, which opens the hidden file input", async () => {
		pageHoldsWhere(() => true);
		const el = await anAsk(false);
		const icon = within<HTMLButtonElement>(el.shadowRoot, targetSelector(SHU_TARGETS["ask-attach"]));
		expect(icon.title).toBe("Add files to the question");
		expect(icon.previousElementSibling?.classList.contains("chat-input"), "the icon follows the draft").toBe(true);
		const input = within<HTMLInputElement>(el.shadowRoot, 'input[type="file"]');
		expect(input.hidden).toBe(true);
		let opened = false;
		input.addEventListener("click", () => (opened = true));
		icon.click();
		expect(opened).toBe(true);
	});
});

describe("the draft", () => {
	it("takes the focus as the ask's input line does", async () => {
		const el = await anAsk(false);
		el.focus();
		await el.updateComplete;
		expect(el.shadowRoot?.activeElement?.classList.contains("chat-input")).toBe(true);
	});
});
