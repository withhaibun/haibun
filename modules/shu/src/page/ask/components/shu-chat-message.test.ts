// @vitest-environment jsdom
/**
 * A chat message reads in the order its turn was made: what the response was made of comes before the response. A question
 * links to the records it carries, so a reader opens what was asked about from the message itself.
 */
import { STOPPED_BY_THE_READER } from "../domains/conversation.js";
import { mounted, refusalsIn, setupShuTest, type TShuTestHandle } from "../../../test/setup.js";
import { authorityLinks, declareDelegations } from "../../../test/authority-fixture.js";
import { AUTHORITY_SAID } from "../../../domains/guide.js";
import { BUILT_IN_SCENE } from "@haibun/core/lib/domains/record-labels.js";
import { declareSpec } from "../../../test/catalog-fixture.js";
import { afterEach, beforeEach, describe, expect, it, onTestFinished } from "vitest";
import { anIndividual, aType } from "@haibun/core/lib/conversation/domains/context-patterns.js";
import { INITIAL_SUBJECT } from "../../machines/current-subject.js";
import { currentSubjectState } from "../../controllers/subject-controller.js";
import { scopeEntry } from "../../derivations/current-subject.js";
import { SCOPE } from "../../domains/current-subject.js";
import { paneHref } from "../../derivations/pane-kinds.js";
import { stubViews } from "../../../test/pane-strip.js";
import { followPaneLink } from "../../components/ref-navigation.js";
import { allowedBySaid, deniedSaid, needsPermissionSaid } from "../../../domains/elements.js";
import { PAGE_BUNDLE_JS } from "../../../domains/serving.js";
import { setPageBundleUrl } from "../../domains/view-script.js";
import { AUTHORITY_LABEL, ChatMessageSchema, grantUsedSaid, notAllowableHereSaid, ShuChatMessage } from "./shu-chat-message.js";
import { rendererLoaded } from "../../controllers/markdown-renderer-controller.js";
import { SHU_TAG, SHU_VIEW_TITLE } from "../../../domains/elements.js";
import "../../components/shu-ref-element.js";
import { LinkRelations, NOTE_LABEL, PRINCIPAL_LABEL } from "@haibun/core/lib/domains/resources.js";
import { ActionSchema, CAPABILITY_LABEL } from "@haibun/core/lib/domains/actions.js";
import { expandedIri } from "@haibun/core/lib/domains/vocabularies.js";
import { REF_DENOTES, type TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { markdownRef } from "@haibun/core/lib/mdld/domains/typed-links.js";
import { followPaneRequests } from "../../../test/pane-requests.js";
import { liveCallsIn, pagePreferences, shownLinks } from "../../root.js";
import { SHU_TARGETS } from "../../../domains/concern-targets.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";
import { SHU_SYMBOLS } from "../../../domains/symbols.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";
import { STAGE_STATUS } from "../../domains/stage.js";
import type { ShuWaiting } from "../../components/shu-waiting.js";

const GET_INDIVIDUAL = stepMethodName("GraphStepper", "getIndividual");

/** The agents that perform a turn's calls: its model, and the reader's key that ran a call the turn was refused. */
const MODEL = { persistedAs: "Kihan", id: "openai:a-model" };
const READER_KEY = { persistedAs: PRINCIPAL_LABEL, id: "did:key:z6MkReader" };
const BUNDLE = { patterns: [anIndividual("Email", "a@test.com"), aType("Email")], accessLevel: Access.confidential };

/** A call of a turn that ran under `grant`. */
const callUnder = (grant: TIndividualAddress | undefined, id = "tcall-1") => ({
	name: GET_INDIVIDUAL,
	ok: true,
	record: { persistedAs: "ToolCall", id },
	performer: MODEL,
	...(grant === undefined ? {} : { grant }),
});

/** The action that a call was refused for want of, and the step that needs it. */
const LACKED = ActionSchema.parse("Example:act");
const NEEDS = { step: GET_INDIVIDUAL, actions: [LACKED], calledBy: [GET_INDIVIDUAL], decided: false };

/** A message's fields that a case doesn't vary: a settled message without text, context or calls, that carries an empty bundle. */
const SETTLED = { text: "", context: [], calls: [], needed: [], bundle: { patterns: [], accessLevel: Access.confidential }, recordType: NOTE_LABEL };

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

let page: TShuTestHandle;
beforeEach(() => {
	page = setupShuTest();
	currentSubjectState.set(INITIAL_SUBJECT);
	declareSpec({ types: [NOTE_LABEL] });
	document.addEventListener("click", followPaneLink, { capture: true });
});
afterEach(() => {
	document.removeEventListener("click", followPaneLink, { capture: true });
	page.teardown();
});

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
		const stopped = await rendered({ id: "m2", role: "llm", status: "stopped", error: `${STOPPED_BY_THE_READER}: aborted` });
		expect([refusalsIn(stopped), stopped.querySelector(".chat-stopped")?.textContent]).toEqual([[], `${STOPPED_BY_THE_READER}: aborted`]);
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

	it("states each grant that the turn's calls ran under once, with how many, and each step that still needs permission, each a link, and nothing where it has neither", async () => {
		const [first, second] = ["urn:grant:1", "urn:grant:2"].map((id) => ({ persistedAs: CAPABILITY_LABEL, id }));
		const calls = [first, second, first, undefined].map((grant, at) => callUnder(grant, `call-${at}`));
		const el = await rendered({ id: "m1", role: "llm", text: "an answer", calls, needed: [NEEDS] });
		const authority = el.querySelector(targetSelector(SHU_TARGETS["turn-held"]));
		expect(authority?.querySelector("summary")?.textContent).toBe(`${AUTHORITY_LABEL} (3) ${needsPermissionSaid(GET_INDIVIDUAL)}`);
		expect([...(authority?.querySelectorAll(SHU_TAG.REF) ?? [])].map((ref) => JSON.parse(ref.getAttribute("linkTarget") ?? "{}"))).toEqual([
			first,
			second,
			{ method: GET_INDIVIDUAL },
			{ action: LACKED },
		]);
		expect([...(authority?.querySelectorAll(targetSelector(SHU_TARGETS["turn-grant"])) ?? [])].map((line) => line.querySelector(SHU_TAG.REF)?.textContent)).toEqual([
			grantUsedSaid(2),
			grantUsedSaid(1),
		]);
		expect((await rendered({ id: "m2", role: "llm", text: "an answer" })).querySelector(targetSelector(SHU_TARGETS["turn-held"]))).toBeNull();
	});

	const GIVEN = { persistedAs: CAPABILITY_LABEL, id: "urn:grant:given" };
	const DECISIONS = [
		{ decision: "undecided", states: { decided: false }, said: needsPermissionSaid(GET_INDIVIDUAL), stage: STAGE_STATUS.pending },
		{ decision: "allowed", states: { decided: true, grant: GIVEN }, said: allowedBySaid(GET_INDIVIDUAL), stage: STAGE_STATUS.completed },
		{ decision: "declined", states: { decided: true }, said: deniedSaid(GET_INDIVIDUAL), stage: STAGE_STATUS.failed },
	];
	it.each(
		DECISIONS.flatMap((each) => ["running", "completed"].flatMap((status) => [0, 1, 2].map((used) => ({ ...each, status, used })))).filter(
			({ decision, used }) => decision === "allowed" || used === 0,
		),
	)(
		"states a permission $decision in a $status turn once, in the open where the reader decided it, with the $used calls that used it, and its refused call as that decision left it",
		async ({ states, said, stage, status, used }) => {
			const refused = { ...callUnder(undefined, "refused"), ok: false, lacks: LACKED };
			const made = Array.from({ length: used }, (_, at) => callUnder(GIVEN, `made-${at}`));
			const doing = status === "running" ? { doing: "responding" } : {};
			const el = await rendered({ id: "m1", role: "llm", status, calls: [refused, ...made], needed: [{ ...NEEDS, ...states }], ...doing });
			const lines = [...el.querySelectorAll(targetSelector(SHU_TARGETS["turn-decision"](GET_INDIVIDUAL)))];
			expect(lines.map((line) => line.querySelector(SHU_TAG.REF)?.textContent)).toEqual([said]);
			expect(lines[0]?.closest("details") === null, "in the open").toBe(states.decided);
			expect(lines[0]?.textContent.match(/used for (\d+)/)?.[1]).toBe(used === 0 ? undefined : String(used));
			expect(el.querySelector(targetSelector(SHU_TARGETS["turn-grant"])), "the permission isn't stated again").toBeNull();
			const stages = el.querySelector<ShuWaiting>(SHU_TAG.WAITING)?.stages;
			expect(stages?.[0]).toEqual(status === "running" ? expect.objectContaining({ said, status: stage }) : undefined);
		},
	);

	it.each([
		{ notAllowable: { because: "lacks", actions: [LACKED] }, links: [GET_INDIVIDUAL, LACKED], own: 1, phrase: "notAllowable" },
		{ notAllowable: { because: "unread" }, links: [GET_INDIVIDUAL], own: 0, phrase: "unreadInTurn" },
	] as const)(
		"states in the open why its reader can't allow a step ($notAllowable.because), each part a link: the step, the guide, each missing action and the permissions here",
		async (row) => {
			onTestFinished(setupShuTest({ may: () => true }).teardown);
			setPageBundleUrl(new URL(PAGE_BUNDLE_JS, "https://site.example/").href);
			declareDelegations();
			const el = await rendered({ id: "m1", role: "llm", text: "an answer", needed: [{ ...NEEDS, decided: false, notAllowable: row.notAllowable }] });
			const line = el.querySelector(targetSelector(SHU_TARGETS["turn-decision"](GET_INDIVIDUAL)));
			expect(line?.closest("details"), "in the open").toBeNull();
			expect(line?.textContent).toContain(notAllowableHereSaid(GET_INDIVIDUAL, row.notAllowable));
			expect([...(line?.querySelectorAll(SHU_TAG.REF) ?? [])].map((ref) => ref.textContent)).toEqual(row.links);
			expect(line?.querySelectorAll(targetSelector(SHU_TARGETS["guide-phrase"](row.phrase)))).toHaveLength(1);
			expect(line?.querySelectorAll(targetSelector(SHU_TARGETS["authority-link"]("key")))).toHaveLength(row.own);
			expect(el.querySelector(targetSelector(SHU_TARGETS["turn-held"])), "it isn't repeated in the closed part").toBeNull();
		},
	);

	it("links each grant to the graph of who gave it", async () => {
		onTestFinished(setupShuTest({ may: () => true }).teardown);
		declareDelegations();
		const el = await rendered({ id: "m1", role: "llm", text: "an answer", calls: [callUnder({ persistedAs: CAPABILITY_LABEL, id: "urn:grant:1" })] });
		expect(authorityLinks(el, "turn")).toEqual([{ said: AUTHORITY_SAID.turn, shown: { scene: BUILT_IN_SCENE.authority, focus: { label: CAPABILITY_LABEL, id: "urn:grant:1" } } }]);
	});

	it.each(["chat-context", "chat-calls", "turn-held"] as const)(
		"keeps a message's %s disclosure open after an update and remount without opening another message's",
		async (disclosure) => {
			const calls = [callUnder({ persistedAs: CAPABILITY_LABEL, id: "urn:grant:1" })];
			const message = { id: "disclosure-turn:say", turn: "disclosure-turn", role: "llm", text: "First response", context: ["A source"], calls };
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
		expect(carried(await rendered({ id: "q2", role: "user", text: "anything", bundle: { patterns: [], accessLevel: Access.disclosed } }))).toEqual([]);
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

describe("a question", () => {
	it("holds no control beside the asker's icon, which states what the message is and links its record, where a reader edits it", async () => {
		const el = await rendered({ id: "q2", role: "user", text: "what is this", turn: "question-0.1.2", recordId: "question-0.1.2", inReplyTo: "question-0.1.1", bundle: BUNDLE });
		expect(el.querySelectorAll(".msg-label button")).toHaveLength(0);
		expect(el.querySelector(".msg-label .role")?.getAttribute("title")).toBe(SHU_SYMBOLS.reader.title);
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

	it("links each call to its record, marked as a handed-out call is, and each context line to what it is about, and states what it does now in the words that name a record, after each call", async () => {
		const line = markdownRef(CALLED, TOOL_CALL, CALL_ID);
		const calls = [true, false].map((ok, at) => ({ name: CALLED, ok, record: { persistedAs: TOOL_CALL, id: CALL_ID }, performer: [MODEL, READER_KEY][at] }));
		const context = [markdownRef("ask-1 -> self -> the question", NOTE_LABEL, "ask-1")];
		const el = await rendered({ id: "a1", role: "llm", status: "running", context, calls, doing: line });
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
		const waiting = el.querySelector<ShuWaiting>(SHU_TAG.WAITING);
		expect(waiting?.textContent).toBe(CALLED);
		expect(waiting?.stages?.map(({ status }) => status)).toEqual([STAGE_STATUS.completed, STAGE_STATUS.failed]);
	});
});
