// @vitest-environment jsdom
/**
 * The ask's compact surface: a refused call is one line up front with Run and Allow behind its disclosure, the turns' authority is
 * in the question settings, a question's files are one line behind an attach icon, and choosing the ask mode focuses the draft.
 */
import "fake-indexeddb/auto";
import { describe, it, expect, beforeEach, afterEach, onTestFinished, vi } from "vitest";
import { A_CATALOG, CHAT_DECLARED, CHAT_STEP, CHAT_STEPPER, captureViewDrawer, chatDispatch, OPEN_TURN_STEP } from "./chat-pane.test-fake.js";
import { CAPABILITY_LABEL, readAction, requiredAction } from "@haibun/core/lib/domains/actions.js";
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
import { ShuAsk } from "./shu-ask.js";
import type { ShuPermissionChange } from "../../components/shu-permission-change.js";
import {
	ALLOWED_SINCE_REFUSAL,
	ASK_AGAIN_LABEL,
	ASSUMING_PARAM,
	RPC_METHOD,
	runOrAllowLabel,
	runRefusedLabel,
	undelegableSaid,
	SHU_ATTR,
	SHU_TAG,
} from "../../../domains/elements.js";
import { EARL_LABEL } from "@haibun/core/lib/domains/earl.js";
import { anIndividual } from "@haibun/core/lib/conversation/domains/context-patterns.js";
import type { TPageRefusal } from "../../domains/refusal.js";
import {
	CLOSED_CONVERSATION,
	conversationState,
	readTurnDelegations,
	turnAllowance,
	turnDecisions,
	turnDelegations,
	withdrawFromTurns,
} from "../controllers/conversation-controller.js";
import { counted } from "@haibun/core/lib/domains/hypermedia.js";
import { STATUS } from "@haibun/core/lib/domains/protocol.js";
import type { TAskedTurn } from "../domains/conversation.js";
import { ActionSchema, EVERY_ACTION, type TAction } from "@haibun/core/lib/domains/actions.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { REF_DENOTES } from "@haibun/core/lib/domains/references.js";
import { pageDrawer } from "../../controllers/page-cell-controller.js";
import { PAGE_DRAWER } from "../../domains/settings.js";
import { AUTHORITY_LABEL } from "./shu-chat-message.js";
import { SHU_TARGETS } from "../../../domains/concern-targets.js";
import { HOLDER_SAID, HOST_IS_SENT, PHRASE, TURN_READS } from "../../../domains/guide.js";
import { hydrateFromDom } from "../../controllers/hydration-controller.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";

/** The action the turn lacked, which the page holds, and the step that required it. */
const LACKED = ActionSchema.parse("Graph:write");
const STEP = stepMethodName("GraphStepper", "createTyped");
/** The action the turn was delegated. */
const HELD = ActionSchema.parse(`Read:${Access.confidential}`);

/** A turn that ended, was delegated `HELD`, and was refused a call of `STEP` for lacking `LACKED`. */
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
	delegated: [HELD],
	refused: [{ step: STEP, action: LACKED, args: { label: "Note" } }],
	requested: [],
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
	// Each permission change is its own element, which draws after the pane does.
	await Promise.all([...(el.shadowRoot?.querySelectorAll<ShuPermissionChange>(SHU_TAG.PERMISSION_CHANGE) ?? [])].map((change) => change.updateComplete));
	await nextTask();
	return el;
}

const within = <E extends Element>(root: ParentNode | null | undefined, selector: string): E => {
	const found = root?.querySelector<E>(selector);
	if (!found) throw new Error(`${selector} isn't rendered`);
	return found;
};

describe("a refused call", () => {
	it("is one line naming its step and the action it lacked, with Run, Allow and the key that signs behind its disclosure", async () => {
		conversationState.set({ ...CLOSED_CONVERSATION, asked: ENDED_TURN });
		const el = await anAsk(false);
		const line = within<HTMLLIElement>(el.shadowRoot, ".turn-authority li");
		expect(line.querySelector(`${SHU_TAG.REF}[kind="step"]`)?.textContent).toBe(STEP);
		expect(line.querySelector(`${SHU_TAG.REF}[kind="action"]`)?.textContent).toBe(LACKED);
		const behind = within<HTMLDetailsElement>(line, "details");
		expect(behind.open, "Run and Allow are behind the disclosure").toBe(false);
		expect(within(behind, "summary").textContent.trim(), "the summary names the step it runs and the action it allows").toBe(runOrAllowLabel(STEP, LACKED));
		expect(behind.matches(targetSelector(SHU_TARGETS["turn-review"])), "a feature opens the disclosure by its target").toBe(true);
		expect(within(behind, targetSelector(SHU_TARGETS["turn-run"])).getAttribute("aria-label")).toBe(runRefusedLabel(STEP));
		expect(within(behind, targetSelector(SHU_TARGETS["turn-allow"])).textContent).toBe(`Allow ${LACKED} for later turns`);
		expect(behind.textContent).toContain("Signed by");
		expect(namesOf(behind), "the key that signs is named as every view names it").toContain(HOLDER_SAID.browser);
		pageDrawer.set(null);
		[...behind.querySelectorAll("button")].find((button) => button.textContent === "what it holds")?.click();
		expect(pageDrawer.get(), "what it holds opens the page's authority").toBe(PAGE_DRAWER.ACCESS);
	});

	it("states that its action is allowed for later turns once the reader allows it, and that the call wasn't run", async () => {
		conversationState.set({ ...CLOSED_CONVERSATION, asked: ENDED_TURN });
		const el = await anAsk(false);
		const line = within<HTMLLIElement>(el.shadowRoot, ".turn-authority li");
		expect(line.textContent).not.toContain(ALLOWED_SINCE_REFUSAL);
		within<HTMLButtonElement>(line, targetSelector(SHU_TARGETS["turn-allow"])).click();
		await vi.waitFor(() => expect(within<HTMLLIElement>(el.shadowRoot, ".turn-authority li").textContent).toContain(ALLOWED_SINCE_REFUSAL));
		expect(within(within<HTMLLIElement>(el.shadowRoot, ".turn-authority li"), "summary").textContent.trim()).toBe(runOrAllowLabel(STEP, LACKED, true));
		await withdrawFromTurns(LACKED);
	});

	it("links the control that sends the turn's question again once its action is allowed, where the page may ask, and not before", async () => {
		await openReportingPage(undefined, [LACKED, requiredAction(CHAT_STEPPER, CHAT_STEP.ask, CHAT_DECLARED[CHAT_STEP.ask] ?? {})]);
		conversationState.set({ ...CLOSED_CONVERSATION, asked: ENDED_TURN });
		const el = await anAsk(false);
		const again = () => el.shadowRoot?.querySelector<HTMLButtonElement>(`.turn-authority li ${targetSelector(SHU_TARGETS["turn-ask-again"])}`) ?? null;
		expect(again()).toBeNull();
		within<HTMLButtonElement>(el.shadowRoot, targetSelector(SHU_TARGETS["turn-allow"])).click();
		await vi.waitFor(() => expect(again()?.textContent).toBe(ASK_AGAIN_LABEL));
		await withdrawFromTurns(LACKED);
	});
});

/** What the links to records under `root` read as. */
const namesOf = (root: ParentNode): (string | undefined)[] =>
	[...root.querySelectorAll(`${SHU_TAG.REF}[kind="${REF_DENOTES.individual}"]`)].map((ref) => ref.shadowRoot?.querySelector("code")?.textContent);

/** A turn's request for the step `STEP`, which requires `action`. */
const requestFor = (action: TAction, reason = "to create the note") => ({ step: STEP, actions: [action], reason });

describe("a step request", () => {
	it("shows the reason and lets the reader allow a held action without running a call", async () => {
		conversationState.set({ ...CLOSED_CONVERSATION, asked: { ...ENDED_TURN, refused: [], requested: [requestFor(LACKED)] } });
		const el = await anAsk(false);
		const line = within<HTMLLIElement>(el.shadowRoot, ".turn-authority li");
		expect(line.textContent).toContain("to create the note");
		expect(line.querySelector(`${SHU_TAG.REF}[kind="step"]`)?.textContent).toBe(STEP);
		expect(line.querySelector(`${SHU_TAG.REF}[kind="action"]`)?.textContent).toBe(LACKED);
		expect(line.querySelector(targetSelector(SHU_TARGETS["turn-run"]))).toBeNull();
		expect(line.querySelector(SHU_TAG.PERMISSION), "what an action allows is read once the reader looks").toBeNull();
		within<HTMLDetailsElement>(line, "details").open = true;
		await vi.waitFor(() => expect(line.querySelector("details details")).not.toBeNull());
		expect(line.querySelector(SHU_TAG.PERMISSION), "what an action allows stays closed until the reader opens that action").toBeNull();
		within<HTMLDetailsElement>(line, "details details").open = true;
		await vi.waitFor(() => expect(line.querySelector(SHU_TAG.PERMISSION)?.getAttribute("action")).toBe(LACKED));
		within<HTMLButtonElement>(line, targetSelector(SHU_TARGETS["turn-allow"])).click();
		await vi.waitFor(() => expect(turnAllowance.get()).toContain(LACKED));
		await el.updateComplete;
		await vi.waitFor(() => expect(el.shadowRoot?.querySelector(".turn-authority li"), "the response states the decision, so the request isn't listed again").toBeNull());
		expect(turnDecisions.get().at(-1)).toMatchObject({ change: "allow", actions: [LACKED], request: { step: STEP, reason: "to create the note" } });
		await withdrawFromTurns(LACKED);
	});

	it("explains why the page cannot allow a request for every action", async () => {
		pageHoldsWhere(() => false);
		conversationState.set({ ...CLOSED_CONVERSATION, asked: { ...ENDED_TURN, refused: [], requested: [requestFor(ActionSchema.parse(EVERY_ACTION))] } });
		const el = await anAsk(false);
		expect(el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["turn-allow"]))).toBeNull();
		expect(el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["turn-deny"]))).not.toBeNull();
		expect(el.shadowRoot?.textContent).toContain("This requests every action.");
		expect(el.shadowRoot?.textContent).toContain(undelegableSaid([EVERY_ACTION]));
	});

	it("shows the scope of every action even when the page can delegate it", async () => {
		pageHoldsWhere(() => true);
		conversationState.set({ ...CLOSED_CONVERSATION, asked: { ...ENDED_TURN, refused: [], requested: [requestFor(ActionSchema.parse(EVERY_ACTION), "to act")] } });
		const el = await anAsk(false);
		expect(el.shadowRoot?.textContent).toContain("This requests every action.");
		expect(el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["turn-allow"]))).not.toBeNull();
	});

	it("records a denial in the turn without allowing the action", async () => {
		conversationState.set({ ...CLOSED_CONVERSATION, asked: { ...ENDED_TURN, refused: [], requested: [requestFor(LACKED)] } });
		const el = await anAsk(false);
		const line = within<HTMLLIElement>(el.shadowRoot, ".turn-authority li");
		within<HTMLButtonElement>(line, targetSelector(SHU_TARGETS["turn-deny"])).click();
		await el.updateComplete;
		await vi.waitFor(() => expect(turnDecisions.get().at(-1)).toMatchObject({ change: "deny", actions: [LACKED] }));
		await vi.waitFor(() => expect(el.shadowRoot?.querySelector(".turn-authority li")).toBeNull());
		expect(turnAllowance.get()).not.toContain(LACKED);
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

describe("the turns' authority", () => {
	it("is in the question settings under Authority rather than up front, with the key that delegates to the next turns", async () => {
		conversationState.set({ ...CLOSED_CONVERSATION, asked: { ...ENDED_TURN, refused: [] } });
		const el = await anAsk(true);
		expect(el.shadowRoot?.querySelector(".turn-authority"), "the turn wasn't refused a call, so the authority isn't up front").toBeNull();
		const authority = within(drawer.root, `${SHU_TAG.FIELD}[label="${AUTHORITY_LABEL}"]`);
		expect(authority.textContent.replace(/\s+/g, " ")).toMatch(/\(what it holds\) delegates to them/);
		expect(namesOf(authority), "the key is named as every view names it").toContain(HOLDER_SAID.browser);
	});
});

describe("what a question gives its turn", () => {
	const requiredBy = (step: string) => requiredAction(CHAT_STEPPER, step, CHAT_DECLARED[step] ?? {});
	const ASKS = requiredBy(CHAT_STEP.ask);
	const SESSION = "conversation-1";
	/** A deployment that verifies delegations and names what a turn is given, on a page that holds `holds`. */
	const givingPage = async (holds: string[]): Promise<ShuAsk> => {
		const sessions = {
			sessions: [{ session: SESSION, label: "what is left", generatedAtTime: "2026-12-01T00:00:00.000Z", turns: 1 }],
			...counted(1),
			turn: { actions: [ASKS], lifetimeMs: 1_800_000 },
		};
		t.answers(
			chatDispatch((step) => (step === CHAT_STEP.sessions ? sessions : step === CHAT_STEP.catalog ? A_CATALOG : {}), { steps: [...Object.values(CHAT_STEP), OPEN_TURN_STEP] }),
		);
		hydrate({ actualityId: PAGE_ACTUALITY, settings: servedWith({ verifiesDelegations: true }) });
		hydrateFromDom();
		await openReportingPage(undefined, [...holds, ...[CHAT_STEP.catalog, CHAT_STEP.sessions, OPEN_TURN_STEP].map(requiredBy)]);
		return await anAsk(true);
	};
	const statedBy = async (el: ShuAsk): Promise<string> => {
		const line = await vi.waitFor(() => within(el.shadowRoot, targetSelector(SHU_TARGETS["turn-given"])));
		return line.textContent.replace(/\s+/g, " ").trim();
	};

	it("is stated beside Send before the question is sent: what the turn uses and reads, for how long, and who is sent what it reads", async () => {
		const el = await givingPage([readAction(Access.confidential), ASKS]);
		const said = await statedBy(el);
		expect(said).toContain(
			`${PHRASE.turnPermission.said} to use ${ASKS} and to read ${TURN_READS[Access.unrestricted]} and ${PHRASE.turnConversation.said}, for at most 30 minutes.`,
		);
		expect(said).toContain(`openai:a-model ${HOST_IS_SENT}`);
	});

	it("doesn't name the conversation where the page reads no confidential record, since the turn then reads none", async () => {
		const el = await givingPage([readAction(Access.unrestricted), ASKS]);
		expect(await statedBy(el)).not.toContain(PHRASE.turnConversation.said);
	});

	it("is listed in the question settings by the conversation's name, linked to the delegation's record, until it ends", async () => {
		await givingPage([readAction(Access.confidential), ASKS]);
		await readTurnDelegations();
		onTestFinished(() => turnDelegations.set([]));
		const kept = { turn: "ask-1", controller: "did:key:zTurn", actions: [HELD], sentAtTime: "2026-01-01T00:00:00.000Z", conversation: SESSION };
		turnDelegations.set([
			{ ...kept, capability: "urn:current", expires: "2999-01-01T00:00:00.000Z" },
			{ ...kept, capability: "urn:ended", expires: "2026-01-01T00:30:00.000Z" },
			{ ...kept, capability: "urn:instance", expires: "2999-01-01T00:00:00.000Z", conversation: undefined },
		]);
		const listed = await vi.waitFor(() => {
			const found = [...drawer.root.querySelectorAll(targetSelector(SHU_TARGETS["conversation-delegation"]))];
			expect(found[0]?.textContent).toContain("what is left");
			return found;
		});
		expect(listed).toHaveLength(1);
		expect(JSON.parse(listed[0]?.querySelector(SHU_TAG.REF)?.getAttribute("linkTarget") ?? "{}")).toEqual({ persistedAs: CAPABILITY_LABEL, id: "urn:current" });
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
