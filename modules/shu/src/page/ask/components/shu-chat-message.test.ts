// @vitest-environment jsdom
/**
 * A chat message reads in the order its turn was made: what the response was made of comes before the response. A question
 * links to the records it carries, so a reader opens what was asked about from the message itself.
 */
import { mounted, refusalsIn } from "../../../test/setup.js";
import { declareSpec } from "../../../test/catalog-fixture.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { anIndividual, aType } from "@haibun/core/lib/conversation/domains/context-patterns.js";
import { INITIAL_SUBJECT } from "../../machines/current-subject.js";
import { currentSubjectState } from "../../controllers/subject-controller.js";
import { scopeEntry } from "../../derivations/current-subject.js";
import { SCOPE } from "../../domains/current-subject.js";
import { paneHref } from "../../derivations/pane-kinds.js";
import { stubViews } from "../../../test/pane-strip.js";
import { followPaneLink } from "../../components/ref-navigation.js";
import { AUTHORITY_LABEL, ChatMessageSchema, ShuChatMessage } from "./shu-chat-message.js";
import { rendererLoaded } from "../../controllers/markdown-renderer-controller.js";
import { SHU_EVENT, SHU_TAG, SHU_VIEW_TITLE } from "../../../domains/elements.js";
import "../../components/shu-ref-element.js";
import { LinkRelations, NOTE_LABEL, PRINCIPAL_LABEL } from "@haibun/core/lib/domains/resources.js";
import { ActionSchema } from "@haibun/core/lib/domains/actions.js";
import { expandedIri } from "@haibun/core/lib/domains/vocabularies.js";
import { REF_DENOTES } from "@haibun/core/lib/domains/references.js";
import { markdownRef } from "@haibun/core/lib/mdld/domains/typed-links.js";
import { followPaneRequests } from "../../../test/pane-requests.js";
import { liveCallsIn, pagePreferences, shownLinks } from "../../root.js";
import { SHU_TARGETS } from "../../../domains/concern-targets.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";
import { SHU_SYMBOLS } from "../../../domains/symbols.js";

const GET_INDIVIDUAL = stepMethodName("GraphStepper", "getIndividual");

/** The agents that perform a turn's calls: its model, and the reader's key that ran a call the turn was refused. */
const MODEL = { persistedAs: "Kihan", id: "openai:a-model" };
const READER_KEY = { persistedAs: PRINCIPAL_LABEL, id: "did:key:z6MkReader" };
const BUNDLE = { patterns: [anIndividual("Email", "a@test.com"), aType("Email")], accessLevel: "private" };

/** A message's fields that a case doesn't vary: a settled message without text, context or calls, that carries an empty bundle. */
const SETTLED = {
	text: "",
	context: [],
	calls: [],
	delegated: [],
	refused: [],
	decisions: [],
	spinnerStatus: "",
	spinnerVisible: false,
	spinnerSpinning: false,
	bundle: { patterns: [], accessLevel: "private" },
	recordType: NOTE_LABEL,
};

async function rendered(message: Record<string, unknown>): Promise<ShuChatMessage> {
	const el = await mounted(new ShuChatMessage(), { message: ChatMessageSchema.parse({ ...SETTLED, ...message }) });
	// The markdown renderer loads after the first render, and the message renders again once it has; await the load and
	// that render, so a test asserts what a reader ends up seeing rather than what arrived first.
	await rendererLoaded();
	await el.updateComplete;
	return el;
}

const carried = (el: HTMLElement) =>
	[...el.querySelectorAll(`${targetSelector(SHU_TARGETS["chat-carries"])} ${SHU_TAG.REF}`)].map((ref) => ({
		kind: ref.getAttribute("kind"),
		target: JSON.parse(ref.getAttribute("linkTarget") ?? "{}"),
	}));

beforeEach(() => {
	currentSubjectState.set(INITIAL_SUBJECT);
	declareSpec({ types: [NOTE_LABEL] });
	document.addEventListener("click", followPaneLink, { capture: true });
});
afterEach(() => document.removeEventListener("click", followPaneLink, { capture: true }));

/** A request a turn sent its model, running where `ok` is unset. */
const aRequest = (ok?: boolean) => ({
	name: "POST /v1/chat/completions",
	...(ok === undefined ? {} : { ok }),
	record: { persistedAs: "SeqPath", id: "run.0.1.2" },
	performer: MODEL,
	request: {
		method: "POST",
		path: "/v1/chat/completions",
		shape: JSON.stringify({ model: "a-model", messages: [{ role: "user", content: "42 characters" }] }),
		contextSize: 32_768,
		...(ok === undefined ? {} : { promptTokens: 9_346 }),
	},
});

describe("a request a turn sent its model", () => {
	it("is listed among its calls by its method and path, linked to its record, with the shape it posted and the tokens it took", async () => {
		const el = await rendered({ id: "m1", role: "llm", status: "completed", calls: [aRequest(true)] });
		const entry = el.querySelector(targetSelector(SHU_TARGETS["chat-call-request"]));
		expect(entry?.textContent).toContain(`${SYMBOLS.passed.glyph} POST /v1/chat/completions`);
		expect(entry?.textContent).toContain("9,346 of 32,768 tokens");
		expect(entry?.textContent, "the length of a posted text stands for it").toContain("42 characters");
		const [record] = entry?.querySelectorAll(SHU_TAG.REF) ?? [];
		expect([record?.textContent, JSON.parse(record?.getAttribute("linkTarget") ?? "{}")]).toEqual(["run.0.1.2", { persistedAs: "SeqPath", id: "run.0.1.2" }]);
	});

	it("is the latest the Calls line states while it runs, and with its tokens once it ends", async () => {
		const el = await rendered({ id: "m1", role: "llm", status: "running", calls: [aRequest()] });
		const latest = () => el.querySelector(`${targetSelector(SHU_TARGETS["chat-calls"])} .shu-disclosure-latest`)?.textContent;
		expect(latest()).toBe(`${SYMBOLS.running.glyph} POST /v1/chat/completions`);
		el.message = ChatMessageSchema.parse({ ...SETTLED, id: "m1", role: "llm", status: "running", calls: [aRequest(true)] });
		await el.updateComplete;
		expect(latest()).toBe(`${SYMBOLS.passed.glyph} POST /v1/chat/completions · 9,346 of 32,768 tokens`);
	});
});

describe("how a turn that didn't complete reads", () => {
	it("draws why a failed turn failed as every refusal is drawn, and states a turn its reader stopped in words alone", async () => {
		expect(refusalsIn(await rendered({ id: "m1", role: "llm", status: "failed", error: "connection reset" }))).toMatchObject([{ error: "connection reset" }]);
		const stopped = await rendered({ id: "m2", role: "llm", status: "stopped", error: "you stopped it: aborted" });
		expect([refusalsIn(stopped), stopped.querySelector(".chat-stopped")?.textContent]).toEqual([[], "you stopped it: aborted"]);
	});
});

describe("the order a chat message reads in", () => {
	it("puts the context sent and the calls made above the response, each closed until a reader opens it", async () => {
		const calls = [{ name: GET_INDIVIDUAL, ok: true, record: { persistedAs: "ToolCall", id: "tcall-1" }, performer: MODEL }];
		const el = await rendered({ id: "m1", role: "llm", text: "an answer", status: "completed", context: ["Email -> total -> 1"], calls });
		const [context, called] = [SHU_TARGETS["chat-context"], SHU_TARGETS["chat-calls"]].map((id) => el.querySelector<HTMLDetailsElement>(targetSelector(id)));
		const answer = el.querySelector(targetSelector(SHU_TARGETS["chat-text"]));
		expect(context?.querySelector("summary")?.textContent, "the context counts its lines").toBe("Context (1) Email -> total -> 1");
		expect(called?.querySelector("summary")?.textContent, "and the calls count apart from it").toBe(`Calls (1) ${SYMBOLS.passed.glyph} ${GET_INDIVIDUAL}`);
		expect([context?.open, called?.open], "each closed").toEqual([false, false]);
		expect(called?.compareDocumentPosition(answer as Node) ?? 0, "they precede the response").toBe(Node.DOCUMENT_POSITION_FOLLOWING);
	});

	it("states what the turn was delegated and refused, each action and step a link, and nothing where it was neither", async () => {
		const [held, lacked] = [ActionSchema.parse("Read:private"), ActionSchema.parse("Example:act")];
		const el = await rendered({ id: "m1", role: "llm", text: "an answer", delegated: [held], refused: [{ step: GET_INDIVIDUAL, action: lacked }] });
		const authority = el.querySelector(targetSelector(SHU_TARGETS["turn-held"]));
		expect(authority?.querySelector("summary")?.textContent).toBe(`${AUTHORITY_LABEL} (2) refused ${GET_INDIVIDUAL}`);
		expect([...(authority?.querySelectorAll(SHU_TAG.REF) ?? [])].map((ref) => JSON.parse(ref.getAttribute("linkTarget") ?? "{}"))).toEqual([
			{ action: held },
			{ method: GET_INDIVIDUAL },
			{ action: lacked },
		]);
		expect((await rendered({ id: "m2", role: "llm", text: "an answer" })).querySelector(targetSelector(SHU_TARGETS["turn-held"]))).toBeNull();
	});

	it.each(["chat-context", "chat-calls", "turn-held"] as const)(
		"keeps a message's %s disclosure open after an update and remount without opening another message's",
		async (disclosure) => {
			const calls = [{ name: GET_INDIVIDUAL, ok: true, record: { persistedAs: "ToolCall", id: "tcall-1" }, performer: MODEL }];
			const message = { id: "disclosure-turn:say", turn: "disclosure-turn", role: "llm", text: "First response", context: ["A source"], calls, delegated: ["Read:private"] };
			const target = targetSelector(SHU_TARGETS[disclosure]);
			const el = await rendered(message);
			const shown = el.querySelector<HTMLDetailsElement>(target);
			if (shown === null) throw new Error(`the response doesn't have its ${disclosure} disclosure`);
			shown.open = true;
			shown.dispatchEvent(new Event("toggle"));
			el.message = ChatMessageSchema.parse({ ...SETTLED, ...message, text: "Updated response" });
			await el.updateComplete;
			expect(el.querySelector<HTMLDetailsElement>(target)?.open).toBe(true);
			pagePreferences().flush();
			el.remove();
			const reopened = await rendered(message);
			expect(reopened.querySelector<HTMLDetailsElement>(target)?.open).toBe(true);
			const other = await rendered({ ...message, id: "another-disclosure-turn:say", turn: "another-disclosure-turn" });
			expect(other.querySelector<HTMLDetailsElement>(target)?.open).toBe(false);
		},
	);
});

describe("what a question carries", () => {
	it("links each record and type its bundle names", async () => {
		const el = await rendered({ id: "q1", role: "user", text: "what is this", bundle: BUNDLE });
		expect(carried(el)).toEqual([
			{ kind: "entity", target: { persistedAs: "Email", id: "a@test.com" } },
			{ kind: "domain", target: { domain: "Email" } },
		]);
	});

	it("links the turn it replies to under the relation's own IRI, apart from the records it carries", async () => {
		const el = await rendered({ id: "q3", role: "user", text: "and then", inReplyTo: "question-0.1.1" });
		const line = el.querySelector(targetSelector(SHU_TARGETS["chat-replies-to"]));
		expect(line?.querySelector("a")?.href).toBe(expandedIri(LinkRelations.IN_REPLY_TO.uri));
		expect(JSON.parse(line?.querySelector(SHU_TAG.REF)?.getAttribute("linkTarget") ?? "{}")).toEqual({ persistedAs: NOTE_LABEL, id: "question-0.1.1" });
		expect(carried(el)).toEqual([]);
		const response = await rendered({ id: "a3", role: "llm", text: "an answer", inReplyTo: "question-0.1.1" });
		expect(response.querySelector(targetSelector(SHU_TARGETS["chat-replies-to"])), "the response replies to its own question").toBeNull();
	});

	it("doesn't link a record for a response, or for a question that doesn't carry one", async () => {
		expect(carried(await rendered({ id: "a1", role: "llm", text: "an answer", bundle: BUNDLE })), "the response's question carries the bundle").toEqual([]);
		expect(carried(await rendered({ id: "q2", role: "user", text: "anything", bundle: { patterns: [], accessLevel: "opened" } }))).toEqual([]);
		expect(document.querySelectorAll(targetSelector(SHU_TARGETS["chat-carries"])), "and doesn't render an empty line").toHaveLength(0);
	});

	it("opens the linked record without selecting the question", async () => {
		const el = await rendered({ id: "q1", role: "user", text: "what is this", turn: "question-0.1.2", recordId: "question-0.1.2", bundle: BUNDLE });
		const opened = followPaneRequests();
		el.querySelector(`${targetSelector(SHU_TARGETS["chat-carries"])} ${SHU_TAG.REF}`)
			?.shadowRoot?.querySelector("a")
			?.click();
		expect(opened.requested).toEqual([{ paneType: "entity", persistedAs: "Email", id: "a@test.com" }]);
		opened.stop();
		expect(scopeEntry(currentSubjectState.get(), SCOPE.actionsBar), "the question is not selected").toBeNull();
		(el.querySelector(".chat-prompt") as HTMLElement).click();
		expect(scopeEntry(currentSubjectState.get(), SCOPE.actionsBar)?.record, "a click on the question itself selects it").toEqual({ id: "question-0.1.2", label: "Note" });
	});

	it("is selected from the keyboard, and a key on a control inside it acts for that control alone", async () => {
		const el = await rendered({ id: "q1", role: "user", text: "what is this", turn: "question-0.1.2", recordId: "question-0.1.2", bundle: BUNDLE });
		const message = el.querySelector<HTMLElement>(".msg");
		expect(message?.tabIndex, "the message takes the focus").toBe(0);
		const press = (target: Element) => target.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }));
		press(el.querySelector(`${targetSelector(SHU_TARGETS["chat-carries"])} ${SHU_TAG.REF}`) as Element);
		expect(scopeEntry(currentSubjectState.get(), SCOPE.actionsBar), "Enter on a nested reference doesn't select the question").toBeNull();
		press(message as Element);
		expect(scopeEntry(currentSubjectState.get(), SCOPE.actionsBar)?.record, "Enter on the message selects it").toEqual({ id: "question-0.1.2", label: "Note" });
	});
});

describe("a question's controls", () => {
	it("sends it again, or puts it in the input, replying where it replied, without selecting it", async () => {
		const el = await rendered({ id: "q2", role: "user", text: "what is this", turn: "question-0.1.2", recordId: "question-0.1.2", inReplyTo: "question-0.1.1", bundle: BUNDLE });
		const raised: unknown[] = [];
		const hear = (e: Event) => raised.push((e as CustomEvent).detail);
		document.addEventListener(SHU_EVENT.QUESTION_FORK, hear);
		for (const control of [SHU_TARGETS["chat-fork"], SHU_TARGETS["chat-edit"]]) (el.querySelector(targetSelector(control)) as HTMLButtonElement).click();
		document.removeEventListener(SHU_EVENT.QUESTION_FORK, hear);
		const asked = { prompt: "what is this", patterns: BUNDLE.patterns, inReplyTo: "question-0.1.1" };
		expect(raised).toEqual([
			{ ...asked, send: true },
			{ ...asked, send: false },
		]);
		expect(scopeEntry(currentSubjectState.get(), SCOPE.actionsBar), "the question is not selected").toBeNull();
	});

	it("are icons under the asker's icon, each named for the fork it makes", async () => {
		const el = await rendered({ id: "q4", role: "user", text: "what is this", turn: "question-0.1.4", recordId: "question-0.1.4", bundle: BUNDLE });
		const named = [SHU_TARGETS["chat-fork"], SHU_TARGETS["chat-edit"]].map((control) => el.querySelector(`.msg-label ${targetSelector(control)}`)?.getAttribute("aria-label"));
		expect(named).toEqual([SHU_SYMBOLS.fork.label, SHU_SYMBOLS.editAndFork.label]);
	});

	it("each state what it is as a tooltip, beside the asker's icon, which states what the message is", async () => {
		const el = await rendered({ id: "q5", role: "user", text: "what is this", turn: "question-0.1.5", recordId: "question-0.1.5", bundle: BUNDLE });
		const titled = [SHU_TARGETS["chat-fork"], SHU_TARGETS["chat-edit"]].map((control) => el.querySelector(`.msg-label ${targetSelector(control)}`)?.getAttribute("title"));
		expect(titled).toEqual([SHU_SYMBOLS.fork.title, SHU_SYMBOLS.editAndFork.title]);
		expect(el.querySelector(".msg-label .role")?.getAttribute("title")).toBe(SHU_SYMBOLS.reader.title);
	});

	it("are on a recorded question only", async () => {
		const answer = await rendered({ id: "a3", role: "llm", text: "an answer", recordId: "response-0.1.2" });
		const unrecorded = await rendered({ id: "q3", role: "user", text: "not yet recorded" });
		for (const el of [answer, unrecorded]) expect(el.querySelector(targetSelector(SHU_TARGETS["chat-fork"]))).toBeNull();
	});
});

describe("the records a message names", () => {
	const TOOL_CALL = "ToolCall";
	const [CALL_ID, CALLED] = ["tcall-1", stepMethodName("GraphStepper", "getIndividualWithEdges")];
	const refs = (root: ParentNode) => [...root.querySelectorAll(SHU_TAG.REF)].map((ref) => [ref.getAttribute("kind"), JSON.parse(ref.getAttribute("linkTarget") ?? "{}")]);

	beforeEach(() => {
		declareSpec({
			types: [NOTE_LABEL, TOOL_CALL],
			idFields: { [NOTE_LABEL]: "id", [TOOL_CALL]: "id" },
			rels: { [NOTE_LABEL]: {}, [TOOL_CALL]: {} },
			edgeRanges: {},
			queryable: {},
			validTimeFields: {},
			ui: {},
		});
	});

	it("links the Note actuality recorded for it from its label", async () => {
		const el = await rendered({ id: "q1", role: "user", text: "what is this", recordId: "ask-1" });
		const label = el.querySelector(targetSelector(SHU_TARGETS["chat-record"]));
		expect([label?.getAttribute("href"), label?.getAttribute("aria-label")]).toEqual([paneHref({ paneType: "entity", persistedAs: NOTE_LABEL, id: "ask-1" }), "question: ask-1"]);
	});

	it("opens the response from its agent icon by the same pane link as a question", async () => {
		const el = await rendered({ id: "a1", role: "llm", text: "an answer", turn: "question-1", recordId: "response-1", calls: [aRequest(true)] });
		const link = el.querySelector<HTMLAnchorElement>(`.role ${targetSelector(SHU_TARGETS["chat-record"])}`);
		expect([link?.textContent, link?.getAttribute("href")]).toEqual([SHU_SYMBOLS.agent.glyph, paneHref({ paneType: "entity", persistedAs: NOTE_LABEL, id: "response-1" })]);
		expect(link?.parentElement?.title).toBe("The response");
		const opened = followPaneRequests();
		link?.click();
		expect(opened.requested).toEqual([{ paneType: "entity", persistedAs: NOTE_LABEL, id: "response-1" }]);
		expect(scopeEntry(currentSubjectState.get(), SCOPE.actionsBar)).toBeNull();
		opened.stop();
	});

	it("names the links of two messages that hold one text apart, by the record each opens", async () => {
		const digests = ["H2WhcBgU2H81Mn61-M8aHWHjUq3hdijanBrml0ZGFjs", "Fm0PGOinguDfy21A74-N3KvEyefwH0fo2ID8GxV603w"];
		const named = async (digest: string) => {
			const el = await rendered({ id: digest, role: "llm", text: "yes", recordId: `ni:///sha-256;${digest}` });
			return el.querySelector(targetSelector(SHU_TARGETS["chat-record"]))?.getAttribute("aria-label");
		};
		expect([await named(digests[0] ?? ""), await named(digests[1] ?? "")]).toEqual([`response: ${NOTE_LABEL} H2WhcBgU`, `response: ${NOTE_LABEL} Fm0PGOin`]);
	});

	it("offers the address a call's step returned for a view as a link by the view's title, and nothing for a call whose step returned none", async () => {
		// The second call is of another actuality feature at the same path, as a call of a conversation read back from an earlier run is.
		const call = { name: CALLED, ok: true, record: { persistedAs: TOOL_CALL, id: "1798612754680-1.0.-1.84" }, performer: MODEL };
		const el = await rendered({ id: "a1", role: "llm", status: "completed", calls: [call, { ...call, record: { persistedAs: TOOL_CALL, id: "1798600000000-1.0.-1.84" } }] });
		const offered = () => [...el.querySelectorAll(targetSelector(SHU_TARGETS["chat-call-shows"]))].map((link) => [link.getAttribute("href"), link.textContent]);
		expect(offered()).toEqual([]);
		// The page holds the view's element and no declaration of it, so the link's words are the element's name, where a declared view's are its title.
		stubViews(SHU_TAG.MONITOR_COLUMN);
		const href = paneHref({ paneType: "component", tag: SHU_TAG.MONITOR_COLUMN, label: SHU_VIEW_TITLE.monitor });
		liveCallsIn.set("1798612754680-1");
		shownLinks.set({ "0.-1.84": href });
		await el.updateComplete;
		expect(offered()).toEqual([[href, SHU_TAG.MONITOR_COLUMN]]);
	});

	it("links each call to its record, marked as a handed-out call is, and each context line to what it is about, and its spinner shows the words that name a record", async () => {
		const line = markdownRef(CALLED, TOOL_CALL, CALL_ID);
		const calls = [true, false].map((ok, at) => ({ name: CALLED, ok, record: { persistedAs: TOOL_CALL, id: CALL_ID }, performer: [MODEL, READER_KEY][at] }));
		const context = [markdownRef("ask-1 -> self -> the question", NOTE_LABEL, "ask-1")];
		const el = await rendered({ id: "a1", role: "llm", status: "running", context, calls, spinnerStatus: line, spinnerVisible: true });
		const within = (id: string) => el.querySelector(targetSelector(id)) as ParentNode;
		expect(refs(within(SHU_TARGETS["chat-calls"]))).toEqual(
			calls.flatMap(({ performer }) => [
				["step", { method: CALLED }],
				[REF_DENOTES.individual, { persistedAs: TOOL_CALL, id: CALL_ID }],
				[REF_DENOTES.individual, performer],
			]),
		);
		expect([...within(SHU_TARGETS["chat-calls"]).querySelectorAll(SHU_TAG.REF)].map((ref) => ref.textContent)).toEqual([
			`${SYMBOLS.passed.glyph} ${CALLED}`,
			"call record",
			MODEL.id,
			`${SYMBOLS.returnedToCaller.glyph} ${CALLED}`,
			"call record",
			READER_KEY.id,
		]);
		const performers = within(SHU_TARGETS["chat-calls"]).querySelectorAll(targetSelector(SHU_TARGETS["chat-call-performer"]));
		expect(performers, "each call links the agent that performed it").toHaveLength(calls.length);
		const opened = followPaneRequests();
		within(SHU_TARGETS["chat-calls"])
			.querySelector(targetSelector(SHU_TARGETS["chat-call-step"](CALLED)))
			?.shadowRoot?.querySelector("a")
			?.click();
		expect(opened.requested).toEqual([{ paneType: "step", method: CALLED }]);
		opened.stop();
		expect(refs(within(SHU_TARGETS["chat-context"]))).toEqual([[REF_DENOTES.individual, { persistedAs: NOTE_LABEL, id: "ask-1" }]]);
		expect((el.querySelector(SHU_TAG.SPINNER) as HTMLElement & { status?: string }).status).toBe(CALLED);
	});
});
