// @vitest-environment jsdom
/**
 * The actions bar reads the page's state wherever it is placed: the context a view states and a step a view chooses. It
 * doesn't receive them from the app through its place in the page. It is a pane's view, so it opens its pane for a chosen
 * step, and its scope of the active record follows its pane. The page strip shows what its search describes.
 */
import { ServerUnreachable } from "@haibun/core/lib/rpc-wire.js";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { buildConcernCatalog } from "@haibun/core/lib/domains/hypermedia.js";
import { mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import { ShuActionsBar } from "./shu-actions-bar.js";
import { SHU_ATTR, SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { fieldLabel } from "../../domains/aria.js";
import { ActionsBarSchema } from "../../domains/schemas.js";
import { ViewQuerySchema } from "../domains/view-query.js";
import { ShuColumnPane } from "./shu-column-pane.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
// The app registers the ask pane, which the bar renders in Ask mode.
import "../ask/components/shu-ask.js";
import { INITIAL_SUBJECT } from "../machines/current-subject.js";
import { currentSubjectState } from "../controllers/subject-controller.js";
import { SCOPE } from "../domains/current-subject.js";
import { pageContext, pageStatus, pageTrail } from "../controllers/page-cell-controller.js";
import { STOPPED_BY_THE_READER, conversationState, dispatchConversationEvent } from "../ask/controllers/conversation-controller.js";
import { commandList } from "../derivations/step-input.js";
import { aType } from "@haibun/core/lib/conversation/domains/context-patterns.js";
import { carryAnActuality, persistedTypeDefinition, serveThePage, setupShuTest, mounted, nextTask } from "../../test/setup.js";
import { CHAT_STEP, MODEL_TYPE_DEFINITION, chatDispatch } from "../ask/components/chat-pane.test-fake.js";
import { SHOW_STEP_DEFINITIONS_METHOD } from "@haibun/core/lib/step-discovery.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";

/** The page's site declares the values its records hold for a context field, and doesn't respond, as a report's doesn't. */
const SELECT_VALUES = "getSelectValues";
/** The actuality the bar reads: it offers the step an ask runs, so a chosen ask mode renders, declares one type to search, and
 *  doesn't declare an extension for the bar. */
const AN_ASK_AND_A_TYPE = chatDispatch(
	(step) => {
		if (step === SELECT_VALUES) throw new ServerUnreachable(step, new TypeError("a record of actuality doesn't have a server"));
		throw new Error(`unexpected ${step}`);
	},
	{
		steps: [CHAT_STEP.ask, SELECT_VALUES],
		concerns: buildConcernCatalog(mapDefinitionsToDomains([persistedTypeDefinition("Email", { declared: true }), MODEL_TYPE_DEFINITION], resolveOrigin), []),
	},
);

type TBar = HTMLElement & { updateComplete: Promise<unknown>; state: { mode: string }; setState: (partial: { mode: string }) => void };
type TPane = InstanceType<typeof ShuColumnPane>;

/** A column's collapse reaches its view through an observer of the pane, which reports after the change. */

async function mountBar(): Promise<TBar> {
	const bar = new ShuActionsBar() as unknown as TBar;
	await mounted(bar);
	return bar;
}

/** The bar as the view of a docked pane, closed to its strip, as the page holds it. */
async function mountDockedBar(): Promise<{ pane: TPane; bar: TBar }> {
	const pane = new ShuColumnPane();
	pane.setAttribute("label", "Actions");
	pane.dataset.columnKey = SHU_TAG.ACTIONS_BAR;
	pane.setDocked(true);
	document.body.appendChild(pane);
	const bar = new ShuActionsBar() as unknown as TBar;
	pane.appendChild(bar);
	await pane.updateComplete;
	await bar.updateComplete;
	return { pane, bar };
}

describe("the actions bar reads the page's state", () => {
	let teardown: () => void;
	beforeEach(() => {
		teardown = setupShuTest({ dispatch: AN_ASK_AND_A_TYPE }).teardown;
		// A deployment served the page, so the bar offers the ask its steps declare.
		serveThePage();
		pageContext.set(null);
		pageTrail.set("All");
		currentSubjectState.set(INITIAL_SUBJECT);
	});
	// A pane updates while it is in the page, and a pane doesn't update after it leaves the page: every case ends with the panes it
	// mounted removed, so they don't render while the test environment closes.
	afterEach(() => {
		teardown();
	});

	/** Types `text` in an input line and presses Enter in it, as the reader does. */
	const pressEnterWith = (line: HTMLInputElement | HTMLTextAreaElement, text: string): void => {
		line.value = text;
		line.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true, cancelable: true }));
	};
	const openBar = async (): Promise<TBar> => {
		const { pane, bar } = await mountDockedBar();
		pane.open();
		await nextTask();
		await bar.updateComplete;
		return bar;
	};
	const searchLine = (bar: TBar) => bar.shadowRoot?.querySelector<HTMLInputElement>(targetSelector(SHU_TARGETS["text-search"])) as HTMLInputElement;

	it("selects the mode a slash command names, and the mode control follows", async () => {
		const bar = await openBar();
		pressEnterWith(searchLine(bar), "/ask");
		await nextTask();
		await bar.updateComplete;
		expect(bar.state.mode).toBe("ask");
		expect(bar.shadowRoot?.querySelector<HTMLSelectElement>(targetSelector(SHU_TARGETS["mode-select"]))?.value, "the mode control shows the mode").toBe("ask");
	});

	it("states that it waits for the steps while a chosen ask mode can't show, and shows the mode once they are read", async () => {
		teardown();
		let release = (): void => undefined;
		const released = new Promise<void>((resolve) => (release = resolve));
		teardown = setupShuTest({
			dispatch: (method, params, link) => (method === SHOW_STEP_DEFINITIONS_METHOD ? released : Promise.resolve()).then(() => AN_ASK_AND_A_TYPE(method, params, link)),
		}).teardown;
		serveThePage();
		const bar = await openBar();
		bar.setState({ mode: "ask" });
		await bar.updateComplete;
		expect(bar.shadowRoot?.querySelector(SHU_TAG.WAITING)?.textContent).toBe("Reading the steps this site offers…");
		expect(bar.shadowRoot?.querySelector(SHU_TAG.ASK)).toBeNull();
		release();
		await vi.waitFor(() => expect(bar.shadowRoot?.querySelector(SHU_TAG.ASK)).not.toBeNull());
		expect(bar.shadowRoot?.querySelector(SHU_TAG.WAITING)).toBeNull();
	});

	it("doesn't offer the ask on a page that carries a record of actuality, which has no deployment to send a turn to", async () => {
		carryAnActuality();
		const bar = await openBar();
		await nextTask();
		await bar.updateComplete;
		const modes = [...(bar.shadowRoot?.querySelector<HTMLSelectElement>(targetSelector(SHU_TARGETS["mode-select"]))?.options ?? [])].map((option) => option.value);
		expect(modes).toEqual(["search", "step"]);
	});

	it("focuses the input line of the mode a reader chooses: the question draft, the step selector, then the search text", async () => {
		const bar = await openBar();
		const choose = async (mode: string): Promise<void> => {
			const select = bar.shadowRoot?.querySelector<HTMLSelectElement>(targetSelector(SHU_TARGETS["mode-select"])) as HTMLSelectElement;
			select.value = mode;
			select.dispatchEvent(new Event("change"));
			await nextTask();
			await bar.updateComplete;
			await nextTask();
		};
		await choose("ask");
		const ask = bar.shadowRoot?.querySelector(SHU_TAG.ASK) as HTMLElement;
		expect(ask.shadowRoot?.activeElement?.classList.contains("chat-input"), "the question draft").toBe(true);
		await choose("step");
		const steps = bar.shadowRoot?.querySelector(".step-combo") as HTMLElement;
		expect(steps.shadowRoot?.activeElement?.classList.contains("combo-input"), "the step selector").toBe(true);
		await choose("search");
		expect(bar.shadowRoot?.activeElement, "the search text").toBe(searchLine(bar));
	});

	it("names its mode control and its search line by the fields their schemas describe", async () => {
		const bar = await openBar();
		expect(bar.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["mode-select"]))?.getAttribute("aria-label"), "the mode control").toBe(fieldLabel(ActionsBarSchema.shape.mode));
		expect(searchLine(bar).getAttribute("aria-label"), "the search line").toBe(fieldLabel(ViewQuerySchema.shape.q));
	});

	it("enters the rest of a command's line in the input line of the mode it names", async () => {
		const bar = await openBar();
		bar.setState({ mode: "ask" });
		await nextTask();
		await bar.updateComplete;
		const ask = bar.shadowRoot?.querySelector(SHU_TAG.ASK) as HTMLElement & { updateComplete: Promise<unknown> };
		await ask.updateComplete;
		pressEnterWith(ask.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["chat-input"])) as HTMLTextAreaElement, "/search the dough");
		await nextTask();
		await bar.updateComplete;
		expect(bar.state.mode).toBe("search");
		expect(searchLine(bar).value, "the search line holds the rest of the line").toBe("the dough");
	});

	it("stops the running turn with /stop, as the ask pane's Stop control does", async () => {
		const bar = await openBar();
		dispatchConversationEvent({ type: "ask", prompt: "what is this?", patterns: [], target: "openai:a-model" });
		pressEnterWith(searchLine(bar), "/stop");
		expect(conversationState.get().asked?.stoppedBy).toBe(STOPPED_BY_THE_READER);
	});

	it("refuses an unknown command on the page strip, listing the commands, and leaves a double slash's line with one slash", async () => {
		const bar = await openBar();
		pressEnterWith(searchLine(bar), "/nope");
		expect(pageStatus.get()).toBe(`/nope isn't a command. The commands are ${commandList()}.`);
		pressEnterWith(searchLine(bar), "//etc");
		expect(searchLine(bar).value).toBe("/etc");
		expect(bar.state.mode, "the mode stays").toBe("search");
	});

	it("leaves a value that starts with a slash to the field of a step's form in the history", async () => {
		const bar = await openBar();
		const history = bar.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["chat-output"]));
		const field = document.createElement("input");
		history?.append(field);
		pageStatus.set("");
		pressEnterWith(field, "/mnt/graph.ttl");
		expect(field.value).toBe("/mnt/graph.ttl");
		pressEnterWith(field, "//host/graph.ttl");
		expect(field.value).toBe("//host/graph.ttl");
		expect(pageStatus.get()).toBe("");
	});

	it("describes to the page strip the context a view stated before the bar connected", async () => {
		pageContext.set({ patterns: [aType("Email")], readLevel: Access.confidential, label: "Email" });
		await mountBar();
		expect(pageTrail.get(), "the search names the stated type").toContain("Email");
	});

	it("opens its pane for a step a view chooses, from wherever the view is in the page", async () => {
		const { pane, bar } = await mountDockedBar();
		expect(pane.isCollapsed, "the docked pane stands at its strip").toBe(true);
		const elsewhere = document.createElement("div");
		document.body.appendChild(elsewhere);
		elsewhere.dispatchEvent(new CustomEvent(SHU_EVENT.STEP_CHOOSE, { detail: { method: stepMethodName("GraphStepper", "graphQuery") }, bubbles: true, composed: true }));
		await bar.updateComplete;
		expect(bar.state.mode, "the bar is in step mode").toBe("step");
		expect(pane.isCollapsed, "and its pane is open").toBe(false);
	});

	it("opens its pane in the ask for a badge's Discuss control, which names the badge's record beside the draft", async () => {
		const { pane, bar } = await mountDockedBar();
		// The bar offers the ask once it read actuality's steps.
		await nextTask();
		document.dispatchEvent(new CustomEvent(SHU_EVENT.DISCUSS, { detail: { patterns: [{ kind: "individual", persistedAs: "Email", id: "a@test.com" }] } }));
		const discussing = await vi.waitFor(() => {
			const line = bar.shadowRoot?.querySelector(SHU_TAG.ASK)?.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["chat-discussing"]));
			if (!line) throw new Error("the ask doesn't name the discussed record yet");
			return line;
		});
		expect(discussing.textContent).toContain("a@test.com");
		expect(pane.isCollapsed, "its pane is open").toBe(false);
		expect(bar.state.mode, "the bar is in the ask").toBe("ask");
	});

	it("shows the search line below the transcript, and leaves the search's filters to the Index settings", async () => {
		const { pane, bar } = await mountDockedBar();
		pane.open();
		await nextTask();
		bar.setAttribute(SHU_ATTR.SHOW_CONTROLS, "");
		await bar.updateComplete;
		const regions = Array.from(bar.shadowRoot?.querySelector(".actions-bar")?.children ?? []).map((c) => c.className.split(" ")[0] || c.tagName.toLowerCase());
		expect(regions, "the transcript, then the search line").toEqual([SHU_TAG.ACTIVITY_HISTORY, "filter-bar"]);
		expect(bar.shadowRoot?.querySelector(".expression"), "the Index settings hold the class expression").toBeNull();
	});

	it("holds the transcript inside the ask and synchronizes direct question settings with the pane's settings state", async () => {
		const { pane, bar } = await mountDockedBar();
		pane.open();
		bar.setState({ mode: "ask" });
		await nextTask();
		await bar.updateComplete;
		const ask = bar.shadowRoot?.querySelector(SHU_TAG.ASK) as HTMLElement | null;
		expect(ask, "the ask is the body of the bar").not.toBeNull();
		expect(ask?.querySelector(SHU_TAG.ACTIVITY_HISTORY), "and holds the transcript").not.toBeNull();
		expect(ask?.hasAttribute(SHU_ATTR.SHOW_CONTROLS), "whose settings are hidden until the pane's control shows them").toBe(false);
		bar.setAttribute(SHU_ATTR.SHOW_CONTROLS, "");
		await bar.updateComplete;
		expect(ask?.hasAttribute(SHU_ATTR.SHOW_CONTROLS)).toBe(true);
		await nextTask();
		ask?.shadowRoot
			?.querySelector(targetSelector(SHU_TARGETS["chat-input"]))
			?.dispatchEvent(new CustomEvent(SHU_EVENT.STATE_CHANGE, { detail: { showControls: false }, bubbles: true, composed: true }));
		expect(bar.hasAttribute(SHU_ATTR.SHOW_CONTROLS)).toBe(true);
		ask?.shadowRoot?.querySelector<HTMLButtonElement>('[aria-label="Question settings"]')?.click();
		expect(bar.hasAttribute(SHU_ATTR.SHOW_CONTROLS)).toBe(false);
		await bar.updateComplete;
		ask?.shadowRoot?.querySelector<HTMLButtonElement>('[aria-label="Question settings"]')?.click();
		expect(bar.hasAttribute(SHU_ATTR.SHOW_CONTROLS)).toBe(true);
	});

	it("opens its scope of the active record with its pane, closes it with its pane, and closes it when the bar goes", async () => {
		const { pane, bar } = await mountDockedBar();
		await nextTask();
		expect(currentSubjectState.get().open).not.toContain(SCOPE.actionsBar);
		pane.open();
		await nextTask();
		await bar.updateComplete;
		expect(currentSubjectState.get().open).toContain(SCOPE.actionsBar);
		pane.close();
		await nextTask();
		await bar.updateComplete;
		expect(currentSubjectState.get().open, "a pane closed to its strip closes the scope").not.toContain(SCOPE.actionsBar);
		pane.open();
		await nextTask();
		await bar.updateComplete;
		bar.remove();
		expect(currentSubjectState.get().open, "a bar removed from the page leaves its scope closed").not.toContain(SCOPE.actionsBar);
	});
});
