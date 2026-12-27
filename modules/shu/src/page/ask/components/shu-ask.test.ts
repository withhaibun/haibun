// @vitest-environment jsdom
/**
 * Reported: the Ask pane sometimes doesn't show a session selector.
 *
 * The selector used to render only when the pane held sessions, and the list was refreshed only when a turn's stream
 * announced its seqPath, so a turn that didn't announce one left it missing. A control that appears and disappears is the
 * fault: the selector is always rendered, and its options fill in as sessions arrive.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { A_CATALOG, CHAT_STEP, CHAT_STEPPER, captureViewDrawer, chatDispatch, openAgent, question, readBack } from "./chat-pane.test-fake.js";
import { DrivenStream, setupShuTest, type TShuTestHandle, nextTask } from "../../../test/setup.js";
// The selector must be a real combobox, so define that one element rather than the whole registry.
import "../../components/shu-combobox.js";
import { NO_QUESTION_YET, NO_REQUEST_YET, QUESTIONS_GO_TO, ShuAsk } from "./shu-ask.js";
import { SHU_ATTR, SHU_EVENT, SHU_TAG } from "../../../domains/elements.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { askDraft, CLOSED_CONVERSATION, contextLimit, conversationState, dispatchConversationEvent } from "../controllers/conversation-controller.js";
import { ASK_PARAM } from "@haibun/core/lib/conversation/domains/conversation-names.js";
import { counted } from "@haibun/core/lib/domains/hypermedia.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { SHU_TARGETS } from "../../../domains/concern-targets.js";

const listed: Array<{ session: string; label: string; generatedAtTime: string; turns: number }> = [];
/** What the server returns for the session read. A deployment that responds without the list is the failed-read case. */
let sessionsAnswer: () => Record<string, unknown> = () => ({ sessions: [...listed], ...counted(listed.length) });

/** A turn that streams text and completes. */
const aTurn = () =>
	new DrivenStream((send) => {
		send({ text: "an answer" });
		// The turn is written server-side either way, so the session now exists.
		listed.push({ session: "question-0.1.2", label: "a session", generatedAtTime: new Date().toISOString(), turns: 1 });
		return Promise.resolve();
	});

/** What each question sent, by its parameters. */
const asked: Record<string, unknown>[] = [];
let t: TShuTestHandle;
let drawer: ReturnType<typeof captureViewDrawer>;
beforeEach(() => {
	drawer = captureViewDrawer();
	t = setupShuTest({
		dispatch: chatDispatch((step, params) => {
			if (step === CHAT_STEP.ask) asked.push(params);
			return step === CHAT_STEP.sessions ? sessionsAnswer() : step === CHAT_STEP.catalog ? A_CATALOG : step === CHAT_STEP.ask ? aTurn() : {};
		}),
	});
});
afterEach(() => {
	drawer.dispose();
	t.teardown();
});

async function chat(): Promise<HTMLElement> {
	const el = new ShuAsk();
	// The selector is one of the chat's settings, which the pane's settings control shows.
	el.setAttribute(SHU_ATTR.SHOW_CONTROLS, "");
	document.body.appendChild(el);
	await (el as unknown as { updateComplete: Promise<unknown> }).updateComplete;
	return el as unknown as HTMLElement;
}

const hasSelector = () => !!drawer.root.querySelector(".session-select");

/** Type the question and submit it, as a reader does, and let the turn end. */
async function turn(el: HTMLElement, prompt = "ask something"): Promise<void> {
	(el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["chat-input"])) as HTMLTextAreaElement).value = prompt;
	await (el as unknown as { submitChat: () => Promise<void> }).submitChat();
	// The session refresh is fire-and-forget, so let its promise and the render that follows settle.
	await nextTask();
	await (el as unknown as { updateComplete: Promise<unknown> }).updateComplete;
}

const optionCount = () => (drawer.root.querySelector(".session-select") as unknown as { options?: unknown[] }).options?.length ?? 0;

describe("the session selector", () => {
	beforeEach(() => {
		conversationState.set(CLOSED_CONVERSATION);
		listed.length = 0;
		sessionsAnswer = () => ({ sessions: [...listed], ...counted(listed.length) });
	});

	it("is there before any turn, offering a new conversation without sessions", async () => {
		await chat();
		expect(hasSelector()).toBe(true);
		expect(optionCount()).toBe(1);
	});

	it("is still there after a turn, now offering the session that turn created after a new conversation", async () => {
		const el = await chat();
		await turn(el);
		expect(hasSelector()).toBe(true);
		expect(optionCount()).toBe(2);
	});

	it("keeps the pane rendering when the read returns without a list, so the conversation continues past that turn", async () => {
		sessionsAnswer = () => ({});
		const el = await chat();
		await turn(el, "the first");
		expect(hasSelector()).toBe(true);
		await turn(el, "the second");
		expect(conversationState.get().asked).toMatchObject({ prompt: "the second", status: "completed" });
	});
});

describe("a conversation that holds no question", () => {
	beforeEach(() => {
		conversationState.set(CLOSED_CONVERSATION);
		listed.length = 0;
		sessionsAnswer = () => ({ sessions: [...listed], ...counted(listed.length) });
	});
	const stated = (el: HTMLElement) => el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["chat-empty"]));

	it("states so and links the step a question is sent through, until a question is sent", async () => {
		const el = await chat();
		await nextTask();
		await (el as ShuAsk).updateComplete;
		expect(stated(el)?.textContent).toContain(NO_QUESTION_YET);
		expect(JSON.parse(stated(el)?.querySelector(SHU_TAG.REF)?.getAttribute("linkTarget") ?? "{}")).toEqual({ method: stepMethodName(CHAT_STEPPER, CHAT_STEP.ask) });
		expect(stated(el)?.querySelector("button"), "the instance holds no earlier conversation to choose").toBeNull();
		await turn(el);
		expect(stated(el)).toBeNull();
	});

	it("offers the earlier conversations the instance holds through the settings that list them", async () => {
		listed.push({ session: "question-0.1.2", label: "a session", generatedAtTime: new Date().toISOString(), turns: 1 });
		const el = await chat();
		await nextTask();
		await (el as ShuAsk).updateComplete;
		el.removeAttribute(SHU_ATTR.SHOW_CONTROLS);
		await (el as ShuAsk).updateComplete;
		expect(hasSelector()).toBe(false);
		stated(el)?.querySelector("button")?.click();
		await (el as ShuAsk).updateComplete;
		expect(hasSelector()).toBe(true);
	});
});

/**
 * The chat's settings are the view's settings: the session, the model, the tool limit and what a turn sends. The pane's
 * settings control shows them in the shared page drawer.
 */
describe("the chat's settings", () => {
	beforeEach(() => {
		conversationState.set(CLOSED_CONVERSATION);
		listed.length = 0;
		sessionsAnswer = () => ({ sessions: [...listed], ...counted(listed.length) });
	});

	/** The chat as a pane holds it with its settings hidden, which is how a reader first sees it. */
	async function withoutSettings(): Promise<HTMLElement> {
		const el = await chat();
		el.removeAttribute("data-show-controls");
		await (el as unknown as { updateComplete: Promise<unknown> }).updateComplete;
		return el;
	}

	it("holds the question and its Send without them, so a reader asks without stating any of them", async () => {
		const el = await withoutSettings();
		expect(drawer.root.childElementCount, "the settings aren't shown").toBe(0);
		expect(el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["chat-input"])), "the question is").not.toBeNull();
		expect(el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["chat-submit"]))).not.toBeNull();
	});

	it("shows them when the pane's settings control does, and hides them when it does again", async () => {
		const el = await withoutSettings();
		el.setAttribute("data-show-controls", "");
		await (el as unknown as { updateComplete: Promise<unknown> }).updateComplete;
		expect(drawer.root.querySelector(".session-select"), "the session").not.toBeNull();
		el.removeAttribute("data-show-controls");
		await (el as unknown as { updateComplete: Promise<unknown> }).updateComplete;
		expect(drawer.root.childElementCount).toBe(0);
	});

	it("keeps the transcript and input line in the pane while settings use the drawer", async () => {
		const el = await chat();
		// jsdom holds the styles as elements in the root; the regions are what the chat renders.
		const parts = Array.from(el.shadowRoot?.children ?? [])
			.map((c) => c.className)
			.filter(Boolean);
		expect(parts).toEqual(["transcript", "input-line"]);
		expect(el.shadowRoot?.querySelector(".transcript slot"), "the transcript takes what the bar puts in it").not.toBeNull();
		const settings = el.shadowRoot?.querySelector<HTMLButtonElement>('[aria-label="Question settings"]');
		expect(settings?.getAttribute("aria-expanded")).toBe("true");
		settings?.click();
		await (el as ShuAsk).updateComplete;
		expect(settings?.getAttribute("aria-expanded")).toBe("false");
		expect(drawer.root.childElementCount).toBe(0);
	});
});

describe("the agent questions go to", () => {
	const MODEL = "openai:a-model";
	const shown = (target: string) => drawer.root.querySelector(targetSelector(target));
	/** The conversation with a response whose last request took `promptTokens` of the 32,768 it may use, written by `agent`. */
	const responded = (agent: string, promptTokens: number): void => {
		const request = { method: "POST", path: "/v1/chat/completions", shape: "{}", contextSize: 32_768, promptTokens, responseTokens: 120 };
		const calls = [{ name: "POST /v1/chat/completions", ok: true, record: { persistedAs: "SeqPath", id: "run.0.1" }, performer: { persistedAs: "Kihan", id: agent }, request }];
		dispatchConversationEvent({ type: "open", session: question("0.1.1") });
		dispatchConversationEvent({ type: "read", session: question("0.1.1"), turns: [{ ...readBack("0.1.1"), calls }] });
	};
	/** The pane once it read its models, with its question settings closed, so the drawer shows the agent alone. */
	async function alone(): Promise<ShuAsk> {
		const pane = (await chat()) as ShuAsk;
		pane.removeAttribute(SHU_ATTR.SHOW_CONTROLS);
		await nextTask();
		await pane.updateComplete;
		return pane;
	}
	beforeEach(() => conversationState.set(CLOSED_CONVERSATION));

	it("opens from its symbol with its model, its limits and the tokens its last request took of the most it may use", async () => {
		const pane = await alone();
		await openAgent(pane);
		expect(shown(SHU_TARGETS["agent-context"])?.textContent).toBe(NO_REQUEST_YET);
		for (const setting of ["tool-limit", "context-limit"] as const) expect(shown(SHU_TARGETS[setting]), setting).not.toBeNull();
		expect(drawer.root.querySelector(".model-select")).not.toBeNull();
		responded(MODEL, 9_346);
		await pane.updateComplete;
		expect(shown(SHU_TARGETS["agent-context"])?.textContent).toContain("Its last request took 9,346 of 32,768 tokens, and its response 120");
		const meter = drawer.root.querySelector("meter");
		expect([meter?.value, meter?.max]).toEqual([9_346, 32_768]);
	});

	it("shows the agent that wrote a response where the reader opens it there, and closes where they press it again", async () => {
		const pane = await alone();
		responded("openai:another", 700);
		const press = async () => {
			pane.dispatchEvent(new CustomEvent(SHU_EVENT.AGENT_SHOWN, { detail: { agent: "openai:another" } }));
			await pane.updateComplete;
		};
		await press();
		expect(shown(SHU_TARGETS["agent-shown"])?.textContent).toContain(`${QUESTIONS_GO_TO} ${MODEL}.`);
		expect(shown(SHU_TARGETS["agent-context"])?.textContent).toContain("700 of 32,768 tokens");
		await press();
		expect(drawer.root.childElementCount).toBe(0);
	});

	it("limits the tokens a question may use to the reader's entry, for the questions and their preview, and to the model's window where it is emptied", async () => {
		const pane = await alone();
		await openAgent(pane);
		const enter = (value: string) => {
			const field = shown(SHU_TARGETS["context-limit"]) as HTMLInputElement;
			field.value = value;
			field.dispatchEvent(new Event("change"));
		};
		enter("16000");
		expect([pane.state.contextLimit, contextLimit.get()]).toEqual([16_000, 16_000]);
		await turn(pane);
		expect(JSON.parse(String(asked.at(-1)?.[ASK_PARAM.question]))).toMatchObject({ contextLimit: 16_000 });
		enter("");
		expect([pane.state.contextLimit, contextLimit.get()]).toEqual([undefined, null]);
	});
});

describe("the question a reader writes", () => {
	it("is written to the page's draft as the reader types, without drawing the pane again, and a draft another view writes replaces it", async () => {
		const el = await chat();
		const input = el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["chat-input"])) as HTMLTextAreaElement;
		// The pane reads its catalog and sessions as it opens, and draws as each read lands.
		await nextTask();
		await (el as unknown as { updateComplete: Promise<unknown> }).updateComplete;
		const drawn = vi.spyOn(el as unknown as { render: () => unknown }, "render");
		for (const typed of ["W", "Wh", "Why"]) {
			input.value = typed;
			input.dispatchEvent(new Event("input"));
		}
		await (el as unknown as { updateComplete: Promise<unknown> }).updateComplete;
		expect(askDraft.get(), "the draft holds what the reader typed").toBe("Why");
		expect(drawn, "and typing doesn't draw the pane again").not.toHaveBeenCalled();
		askDraft.set("a question a fork puts in the input");
		expect(input.value).toBe("a question a fork puts in the input");
	});

	it("quotes a passage the reader selected at the start of a question already begun, keeping the question", async () => {
		const el = (await chat()) as ShuAsk;
		askDraft.set("why does this hold?");
		await el.quotePassage({ quote: "the passage a reader selects" });
		expect(askDraft.get(), "the quote leads the draft and the question the reader wrote stays after it").toBe("“the passage a reader selects” why does this hold?");
	});
});
