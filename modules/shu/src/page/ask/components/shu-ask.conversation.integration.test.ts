// @vitest-environment jsdom
/**
 * The ask pane and the activity history over the page's turn and conversation, rendered in jsdom against a stream a case
 * holds open and finishes, and a store read a case resolves.
 *
 * The pane sends a question from the active record and the conversation, and shows beside its input why a question is
 * refused. The history renders the transcript, so the conversation outlives the pane the actions bar removes when it
 * closes. A session is read back from the store, a new conversation leaves it, and the page's route names it. A turn of
 * the conversation activates the actions bar's scope with each note it records.
 */
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { ActionSchema } from "@haibun/core/lib/domains/actions.js";
import type { TLink } from "../../domains/links.js";
import { fileDataParts } from "@haibun/core/lib/domains/media-object.js";
import { DENOTES } from "@haibun/core/lib/domains/references.js";
import type { TStreamChunk } from "@haibun/core/lib/step-stream-context.js";
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { drag } from "../../../test/drag.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { otherBranchesSaid, type TChatMessage } from "./shu-chat-message.js";
import { anIndividual } from "@haibun/core/lib/conversation/domains/context-patterns.js";
import { Access, AccessQuery, NOTE_LABEL, SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { ASSUMING_MODE, EARL_ASSERTION_EDGE, EARL_LABEL, EARL_OUTCOME } from "@haibun/core/lib/domains/earl.js";
import { EDGE_DIRECTION, type TPageBound } from "@haibun/core/lib/quad-types.js";
import { recordIri } from "@haibun/core/lib/records/derivations/record-iri.js";
import { CREATE_PARAM } from "../../domains/claims.js";
import { PageRefused, type TPageRefusal } from "../../domains/refusal.js";
import { pageRefusal } from "../../derivations/refusal.js";
import { fieldRefusal } from "@haibun/core/lib/domains/refusal-terms.js";
import { REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal.js";
import { individualRemedy } from "@haibun/core/lib/domains/references.js";
import { A_CATALOG, CHAT_STEP, MODEL_TYPE, RECORD_READ_STEP, answer, captureViewDrawer, chatDispatch, openAgent, question, readBack } from "./chat-pane.test-fake.js";
import type { TDriven as Driven } from "../../../test/driven-ask.js";
import { DrivenStream, STREAM_ABORTED, setupShuTest, type TDispatch, type TShuTestHandle, mounted, refusalsIn, nextTask } from "../../../test/setup.js";
import "../../components/shu-combobox.js";
import { ShuActivityHistory } from "../../components/shu-activity-history.js";
import { AS_BRANCH_OF_TURN, FORK_STARTS_BRANCH, ShuAsk, NEW_CONVERSATION, fileNotAddedSaid, removeFileLabel } from "./shu-ask.js";
import { CONVERSATION_OPENING, TURN_IN_FLIGHT } from "../domains/conversation.js";
import { CARRIES_NOTHING } from "../domains/question-draft.js";
import {
	CLOSED_CONVERSATION,
	STOPPED_BY_THE_READER,
	askCarries,
	askDraft,
	conversationState,
	dispatchConversationEvent,
	openConversation,
	conversationTarget,
} from "../controllers/conversation-controller.js";
import { CONVERSATION_PARAM, SHU_ATTR, SHU_TAG } from "../../../domains/elements.js";
import { pagePreferences, embeddedPageView } from "../../root.js";
import { INITIAL_SUBJECT } from "../../machines/current-subject.js";
import { currentSubjectState, dispatchSubjectEvent } from "../../controllers/subject-controller.js";
import { activeEntry, currentSubject, scopeEntry } from "../../derivations/current-subject.js";
import { SCOPE, entryOf } from "../../domains/current-subject.js";
import { EMBEDDED_PAGE_TYPE } from "../../../domains/embedding.js";
import { activePane } from "../../controllers/page-cell-controller.js";
import { counted, RECORD_REL } from "@haibun/core/lib/domains/hypermedia.js";
import { SHU_TARGETS } from "../../../domains/concern-targets.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { HISTORY, navigate, route } from "../../controllers/route-controller.js";

/** The pane the reader is on, the view it holds, and what a turn is sent of the page: that view's statement, then the
 *  columns open in the workspace. */
const ON_SCREEN_PANE = "the-active-pane";
const VIEW = { "@id": `view:${ON_SCREEN_PANE}` };
const VIEW_DATA = [VIEW, expect.objectContaining({ "@id": "view:panes" })];
/** What the view the reader is on states, or null where the reader is on the bar alone, so a case reads whether a turn sent it. */
let onScreen: Record<string, unknown> | null = VIEW;
/** What the turn states about itself before it writes anything. */
const stated: TStreamChunk[] = [];
/** What the stream fails with after actuality recorded the question, where it does; unset leaves it open. */
let streamFails: string | undefined;
/** What actuality refuses the turn with before it records anything, as a server refuses a target it does not hold. */
let refusedBeforeRecording: string | undefined;
/** What actuality waits on between starting the turn's step and recording its question, where a case holds it there. */
let recording: Promise<void> | undefined;
/** The context envelope sent with each turn, so a case reads what the pane requested. */
const sent: Array<{ patterns?: unknown[]; inReplyTo?: string; viewLd?: unknown[]; session?: string; target?: string; readingAt?: string }> = [];
/** The type actuality keeps a file a person adds as, which the pane reads from what the keep step returns. */
const KEPT_TYPE = "KeptFile";
/** The record a kept file is returned as. */
const keptAs = (name: string) => ({ persistedAs: KEPT_TYPE, id: `added/${name}` });
/** Each file the pane sent actuality to keep. */
const keptFiles: Array<{ file: string; name: string }> = [];
/** The keeps a case holds open, each resolved when the case releases it. */
const heldKeeps: Array<() => void> = [];
/** The names of the files whose keep actuality refuses, which a case sets, and why it refuses them. */
const refusedKeeps = new Set<string>();
const KEEP_REFUSED = pageRefusal(fieldRefusal("file", "is larger than actuality keeps"));
/** Whether the keep step holds each keep open until a case releases it. */
let holdingKeeps = false;
/** The seqPath each turn the stream starts is given, in order; a turn beyond them is given 0.1.2. Actuality records the
 *  turn's question as the step starts and its response when it finishes, each named by the turn. */
const turnSeqPaths: number[][] = [];
/** What a read of the model catalog returns, given the page it requests, or a promise a case holds open or rejects. */
let catalog: (query: { bound: TPageBound }) => unknown = () => A_CATALOG;
/** The running stream's abort signal, how a case streams a piece of the response, and its finish function. */
const stream: { signal: AbortSignal | undefined; piece: ((text: string) => void) | undefined; finish: (() => void) | undefined } = {
	signal: undefined,
	piece: undefined,
	finish: undefined,
};

/** A session the store holds, named by its first turn's question. */
const RESTORED_TURN = "0.1.1";
const RESTORED = question(RESTORED_TURN);
const RESTORED_RECORD = anIndividual("Email", "restored@bakery.test");
/** The turns the store reads back for a session, and the resolvers of the reads a case holds open, oldest first. */
let sessionTurns: unknown[] = [];
const sessionReads: Array<(failure?: string) => void> = [];

/** A turn actuality streams: it records the question once `recording` lets it, states what `stated` holds, and responds
 *  when a case finishes it, each record named by the turn. */
function aTurn(params: Record<string, unknown>): DrivenStream {
	const seqPath = turnSeqPaths.shift() ?? [0, 1, 2];
	const turn = seqPath.join(".");
	sent.push({ ...JSON.parse(String(params.context ?? "{}")), target: String(params.target) });
	return new DrivenStream(async (send, signal) => {
		stream.signal = signal;
		if (refusedBeforeRecording) return send({ error: refusedBeforeRecording });
		await recording;
		send({ recorded: { persistedAs: "Note", id: question(turn) } });
		for (const chunk of stated) send(chunk);
		if (streamFails) return send({ error: streamFails });
		// A case finishes the stream with the reply text.
		await new Promise<void>((resolve) => {
			stream.piece = (text) => send({ text });
			stream.finish = () => {
				send({ recorded: { persistedAs: "Note", id: answer(turn) } });
				send({ text: "an answer" });
				resolve();
			};
		});
	});
}

/** What actuality returns for each step the pane calls. */
function respond(step: string, params: Record<string, unknown>, link: TLink): unknown {
	if (step === CHAT_STEP.catalog) return catalog((params as { query: { bound: TPageBound } }).query);
	if (step === CHAT_STEP.keepFile) {
		const kept = { file: String(params.file), name: String(params.name) };
		keptFiles.push(kept);
		const ended = () => {
			if (refusedKeeps.has(kept.name)) throw new PageRefused(KEEP_REFUSED);
			return keptAs(kept.name);
		};
		return holdingKeeps ? new Promise<void>((resolve) => heldKeeps.push(resolve)).then(ended) : ended();
	}
	if (step === CHAT_STEP.sessions)
		return { sessions: [{ session: RESTORED, label: "an earlier conversation", generatedAtTime: "2026-05-17T05:00:00.000Z", turns: 1 }], ...counted(1) };
	// A read held open, resolved when a case reports what the store returned to the page.
	if (step === CHAT_STEP.session)
		return new Promise((resolve, reject) => {
			sessionReads.push((failure) => (failure ? reject(new Error(failure)) : resolve({ turns: sessionTurns, ...counted(sessionTurns.length) })));
		});
	if (step === CHAT_STEP.ask) return aTurn(params);
	if (step === RECORD_READ_STEP) return recordRead({ ...params, readingAt: link.readingAt });
	return {};
}

/** The method of the create call the read of an assertion offers. */
const CREATE_METHOD = stepMethodName("AskingStepper", "createTyped");
/** What a read of a record returns, which a case that reads one sets, and each read the pane made. */
let recordRead: (params: Record<string, unknown>) => unknown = () => ({});
const recordReads: Array<Record<string, unknown>> = [];
/** What the create call returns or throws, and the parameters of each one the pane followed. */
let created: () => unknown = () => ({});
const creates: Array<Record<string, unknown>> = [];
const chat = chatDispatch(respond, { steps: [...Object.values(CHAT_STEP), RECORD_READ_STEP] });
/** Actuality's response to the pane: the create call the read of an assertion offers, and else what the chat's steps return. */
const dispatch: TDispatch = (method, params, link) => {
	if (method !== CREATE_METHOD) return chat(method, params, link);
	creates.push(params);
	return created();
};
const EMAIL = entryOf([anIndividual("Email", "read-me@bakery.test")], "private");
const OTHER = entryOf([anIndividual("Email", "other@bakery.test")], "private");

// The machines are module state shared by every case. Each case starts without a turn in flight, a conversation or an
// active record, because a turn left running refuses the next case's question.
let t: TShuTestHandle;
let drawer: ReturnType<typeof captureViewDrawer>;
beforeEach(async () => {
	drawer = captureViewDrawer();
	t = setupShuTest({ dispatch });
	dispatchConversationEvent({ type: "stop", reason: "the case ended" });
	await nextTask();
	conversationState.set(CLOSED_CONVERSATION);
	currentSubjectState.set(INITIAL_SUBJECT);
	askDraft.set("");
	askCarries.set(CARRIES_NOTHING);
	for (const list of [stated, sent, turnSeqPaths, sessionReads, recordReads, creates, keptFiles, heldKeeps]) list.length = 0;
	holdingKeeps = false;
	refusedKeeps.clear();
	recordRead = () => ({});
	created = () => ({});
	streamFails = undefined;
	refusedBeforeRecording = undefined;
	recording = undefined;
	onScreen = VIEW;
	catalog = () => A_CATALOG;
	stream.signal = undefined;
	stream.piece = undefined;
	stream.finish = undefined;
	sessionTurns = [readBack(RESTORED_TURN, undefined, [RESTORED_RECORD])];
	pagePreferences().forget(SHU_TAG.ASK, "");
	navigate({ [CONVERSATION_PARAM]: null, access: AccessQuery.all }, { history: HISTORY.replace });
});
afterEach(() => {
	drawer.dispose();
	t.teardown();
});

/** The page's column strip as the view harvest reads it: the pane the reader is on, holding a view that states what it shows. */
function aViewOnScreen(): void {
	const strip = document.createElement(SHU_TAG.COLUMN_STRIP);
	const pane = document.createElement(SHU_TAG.COLUMN_PANE);
	pane.dataset.columnKey = ON_SCREEN_PANE;
	pane.append(Object.assign(document.createElement("div"), { summarizeForContext: () => onScreen }));
	strip.append(pane);
	document.body.append(strip);
	activePane.set(ON_SCREEN_PANE);
}

/** The bar's history and its ask pane, as the bar renders them. */
async function aPage(): Promise<{ pane: Driven; history: HTMLElement }> {
	if (onScreen) aViewOnScreen();
	const history = document.body.appendChild(new ShuActivityHistory());
	const pane = await aPane();
	return { pane, history };
}

/** An ask pane, as the bar builds one each time it opens, with its settings shown, as the pane's settings control shows them. */
async function aPane(): Promise<Driven> {
	const pane = new ShuAsk() as unknown as Driven;
	pane.setAttribute(SHU_ATTR.SHOW_CONTROLS, "");
	await mounted(pane);
	await nextTask();
	return pane;
}

/** The element the selector addresses inside the root, or a failure naming the one missing. */
function inside<T extends Element>(root: ParentNode | null | undefined, selector: string): T {
	const found = root?.querySelector<T>(selector);
	if (!found) throw new Error(`the selector addresses an absent element: ${selector}`);
	return found;
}
const chatInput = (pane: Driven) => inside<HTMLTextAreaElement>(pane.shadowRoot, targetSelector(SHU_TARGETS["chat-input"]));
const refusalOn = (pane: Driven) => refusalsIn(pane)[0]?.error ?? null;
const hidden = (pane: Driven, selector: string) => inside<HTMLElement>(pane.shadowRoot, selector).style.display === "none";
const onHistory = (history: HTMLElement) => Array.from(history.querySelectorAll(SHU_TAG.CHAT_MESSAGE)) as Array<HTMLElement & { message: TChatMessage }>;
const answers = (history: HTMLElement) => onHistory(history).filter((el) => el.message.role === "llm");
const turnsShown = (history: HTMLElement) => [
	...new Set(
		onHistory(history)
			.filter((el) => !el.hidden)
			.map((el) => el.message.turn ?? "pending"),
	),
];
const pickSession = (_pane: Driven, value: string) => inside(drawer.root, ".session-select").dispatchEvent(new CustomEvent("combo-change", { detail: { value } }));

/** Type the question and submit it, as a reader does, and let the turn start. */
async function submit(pane: Driven, prompt: string): Promise<void> {
	chatInput(pane).value = prompt;
	void pane.submitChat();
	await nextTask();
	await pane.updateComplete;
}

/** Resolve the oldest session read that the page awaits. */
async function answerTheSessionRead(failure?: string): Promise<void> {
	await nextTask();
	const oldest = sessionReads.shift();
	if (!oldest) throw new Error("the page hasn't made a session read to resolve");
	oldest(failure);
	await nextTask();
}

describe("a step request in a streamed turn", () => {
	it("shows the requested step and reason in the ask", async () => {
		const request = { step: stepMethodName("Example", "act"), actions: [ActionSchema.parse("Example:act")], reason: "to complete the task" };
		stated.push({ requested: request });
		const { pane } = await aPage();
		await submit(pane, "complete the task");
		await vi.waitFor(() => expect(conversationState.get().asked?.requested).toEqual([request]));
		stream.finish?.();
		await vi.waitFor(() => expect(pane.shadowRoot?.querySelector(".turn-authority")?.textContent).toContain(request.reason));
	});
});

describe("a question refused", () => {
	it("while a turn is in flight, shows it beside the input, keeps the question, and offers Stop rather than Send", async () => {
		const { pane, history } = await aPage();
		await submit(pane, "what do these have in common");
		await submit(pane, "which one mentions the crumb");
		expect(refusalOn(pane)).toBe(TURN_IN_FLIGHT);
		expect(chatInput(pane).value).toBe("which one mentions the crumb");
		expect(
			onHistory(history).filter((el) => el.message.role === "user"),
			"the refused question is not sent",
		).toHaveLength(1);
		expect(hidden(pane, ".send-btn")).toBe(true);
		expect(hidden(pane, ".stop-btn")).toBe(false);
	});

	it("while the conversation opens, shows it beside the input and doesn't send a question", async () => {
		const { pane } = await aPage();
		pickSession(pane, RESTORED);
		await submit(pane, "and what came of it");
		expect(refusalOn(pane)).toBe(CONVERSATION_OPENING);
		expect(sent).toHaveLength(0);
		await answerTheSessionRead();
		await pane.updateComplete;
		expect(refusalOn(pane), "and the refusal goes once the turns are shown").toBeNull();
	});
});

describe("the question being written", () => {
	/** Write in the input, as a reader types. */
	const write = (pane: Driven, text: string): void => {
		chatInput(pane).value = text;
		chatInput(pane).dispatchEvent(new Event("input"));
	};

	it("stays in the input while the ask pane closes and opens again", async () => {
		const writing = await aPane();
		write(writing, "which runs failed");
		writing.remove();
		const reopened = await aPane();
		expect(chatInput(reopened).value).toBe("which runs failed");
	});

	it("isn't in a pane opened after the question was sent", async () => {
		const { pane } = await aPage();
		write(pane, "which runs failed");
		void pane.submitChat();
		await nextTask();
		pane.remove();
		const reopened = await aPane();
		expect(sent, "the question was sent").toHaveLength(1);
		expect(chatInput(reopened).value).toBe("");
	});
});

describe("a question not sent", () => {
	it("while the model catalog is read, is refused where the reader opened a conversation meanwhile", async () => {
		let answerCatalog = (): void => undefined;
		catalog = () => new Promise((resolve) => (answerCatalog = () => resolve(A_CATALOG)));
		const { pane } = await aPage();
		await submit(pane, "and what came of it");
		pickSession(pane, RESTORED);
		answerCatalog();
		await nextTask();
		await pane.updateComplete;
		expect(sent, "a question isn't sent while the conversation opens").toHaveLength(0);
		expect(refusalOn(pane)).toBe(CONVERSATION_OPENING);
	});

	it("because the model catalog cannot be read, keeps the question and reports why", async () => {
		catalog = () => Promise.reject(new Error("the store is unreachable"));
		const { pane } = await aPage();
		await submit(pane, "what do these have in common");
		expect(sent).toHaveLength(0);
		expect(chatInput(pane).value).toBe("what do these have in common");
		expect(refusalOn(pane)).toContain("the store is unreachable");
	});

	it("because its view data cannot be stated, keeps the question and doesn't leave a turn in flight", async () => {
		dispatchSubjectEvent({ type: "activate", scope: SCOPE.page, entry: EMAIL });
		onScreen = { "@id": "view:counts", count: 1n };
		const { pane } = await aPage();
		await submit(pane, "what does this say");
		expect(sent).toHaveLength(0);
		expect(conversationState.get().asked, "the next question is not refused as in flight").toBeNull();
		expect(chatInput(pane).value).toBe("what does this say");
		expect(refusalOn(pane)).toContain("BigInt");
	});

	describe("keeps what the question carries with its text", () => {
		const forkingLine = (pane: Driven) => pane.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["chat-forking"])) ?? null;
		const discussingLine = (pane: Driven) => pane.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["chat-discussing"])) ?? null;
		/** The earlier question a case edits, which was about `EMAIL` and replied to `RESTORED`. */
		const EDITED = { prompt: "what is this", patterns: EMAIL.bundle.patterns, inReplyTo: RESTORED, send: false };
		/** The discussion a case opens, about another record. */
		const DISCUSSED = { patterns: OTHER.bundle.patterns, inReplyTo: question("0.1.3") };

		it("where an edited question is sent while the conversation opens, so sending it again replies where that question did", async () => {
			const { pane } = await aPage();
			await pane.fork(EDITED);
			pickSession(pane, RESTORED);
			await submit(pane, EDITED.prompt);
			expect(refusalOn(pane)).toBe(CONVERSATION_OPENING);
			await answerTheSessionRead();
			await pane.updateComplete;
			expect(forkingLine(pane), "the line that names the edit stays").not.toBeNull();
			await submit(pane, EDITED.prompt);
			expect(sent.at(-1)).toMatchObject({ inReplyTo: RESTORED, patterns: EMAIL.bundle.patterns });
		});

		it("where actuality refuses it before recording it, so sending it again names its files, and an image keeps its thumbnail until then", async () => {
			const DOOR = { name: "door.png", type: "image/png" };
			const released = vi.spyOn(URL, "revokeObjectURL");
			const { pane } = await aPage();
			const control = inside<HTMLInputElement>(pane.shadowRoot, "input[type=file]");
			Object.defineProperty(control, "files", { value: [new File(["png"], DOOR.name, { type: DOOR.type })], configurable: true });
			control.dispatchEvent(new Event("change"));
			await vi.waitFor(() => expect(pane.shadowRoot?.querySelector(".ask-files img")).not.toBeNull());
			refusedBeforeRecording = "the model isn't offered";
			await submit(pane, "what does the door look like");
			await vi.waitFor(() => expect(chatInput(pane).value).toBe("what does the door look like"));
			await pane.updateComplete;
			expect(pane.shadowRoot?.querySelector(".ask-files img"), "the file returns with the text").not.toBeNull();
			expect(released, "the thumbnail shown still has its image").not.toHaveBeenCalled();
			refusedBeforeRecording = undefined;
			await submit(pane, "what does the door look like");
			expect(sent.at(-1)?.patterns).toEqual(expect.arrayContaining([{ kind: DENOTES.individual, ...keptAs(DOOR.name) }]));
			stream.finish?.();
			await vi.waitFor(() => expect(released, "the recorded question releases it").toHaveBeenCalledTimes(1));
			released.mockRestore();
		});

		it("where no model is offered to receive it, so the discussion stays", async () => {
			catalog = () => ({ ...A_CATALOG, vertices: [], ...counted(0) });
			const { pane } = await aPage();
			await pane.discuss(DISCUSSED);
			await submit(pane, "why is this refuted");
			expect(sent).toHaveLength(0);
			expect(refusalOn(pane)).not.toBeNull();
			expect(discussingLine(pane)).not.toBeNull();
		});

		it("where the pane closes and opens again, so an edited question still replies where it did", async () => {
			conversationState.set({ status: "open", session: RESTORED, turns: [], asked: null });
			const { pane } = await aPage();
			await pane.fork(EDITED);
			pane.remove();
			const reopened = await aPane();
			expect(chatInput(reopened).value).toBe(EDITED.prompt);
			expect(forkingLine(reopened)).not.toBeNull();
			await submit(reopened, EDITED.prompt);
			expect(sent.at(-1)).toMatchObject({ inReplyTo: RESTORED, patterns: EMAIL.bundle.patterns });
		});

		it("as one branch, so a discussion opened during an edit replaces it, an edit opened during a discussion replaces that, and the line shown is what is sent", async () => {
			conversationState.set({ status: "open", session: RESTORED, turns: [], asked: null });
			const { pane } = await aPage();
			await pane.fork(EDITED);
			await pane.discuss(DISCUSSED);
			expect([forkingLine(pane), discussingLine(pane)].map((line) => line !== null)).toEqual([false, true]);
			await pane.fork(EDITED);
			expect([forkingLine(pane), discussingLine(pane)].map((line) => line !== null)).toEqual([true, false]);
			await submit(pane, EDITED.prompt);
			expect(sent.at(-1)).toMatchObject({ inReplyTo: RESTORED, patterns: EMAIL.bundle.patterns });
		});
	});

	it("while a turn is in flight, is not refused again for a conversation the reader opens after the turn ended", async () => {
		const { pane } = await aPage();
		await submit(pane, "what do these have in common");
		await submit(pane, "which one mentions the crumb");
		expect(refusalOn(pane)).toBe(TURN_IN_FLIGHT);
		stream.finish?.();
		await nextTask();
		pickSession(pane, RESTORED);
		await pane.updateComplete;
		expect(refusalOn(pane), "a question wasn't submitted while it opens").toBeNull();
	});
});

describe("a turn that ends before its response", () => {
	it("shows what went wrong on its response, and doesn't leave a spinner running", async () => {
		streamFails = "the model did not answer: connection reset";
		const { pane, history } = await aPage();
		await submit(pane, "what do these have in common");
		const answer = itemAt(answers(history), 0);
		expect(answer.message.error).toContain("connection reset");
		expect(answer.message.status).toBe("failed");
		expect(answer.message.spinnerVisible).toBe(false);
	});

	it("names a reader's own stop as theirs, with what ended the stream beside it", async () => {
		const { pane, history } = await aPage();
		await submit(pane, "what do these have in common");
		inside<HTMLButtonElement>(pane.shadowRoot, ".stop-btn").click();
		await nextTask();
		expect(stream.signal?.aborted).toBe(true);
		expect(itemAt(answers(history), 0).message.error).toBe(`${STOPPED_BY_THE_READER}: ${STREAM_ABORTED}`);
		expect(conversationState.get().asked?.status).toBe("stopped");
	});
});

describe("a turn stopped before actuality records its question", () => {
	it("is aborted once the question is recorded, so the question opens its session and is not put back to send again", async () => {
		let recorded = (): void => undefined;
		recording = new Promise<void>((resolve) => (recorded = resolve));
		turnSeqPaths.push([0, 1, 5]);
		const { pane } = await aPage();
		await submit(pane, "what do these have in common");
		inside<HTMLButtonElement>(pane.shadowRoot, ".stop-btn").click();
		await nextTask();
		recorded();
		await nextTask();
		expect(conversationState.get()).toMatchObject({ session: question("0.1.5"), asked: { askId: question("0.1.5"), status: "stopped" } });
		expect(stream.signal?.aborted).toBe(true);
		expect(chatInput(pane).value).toBe("");
	});
});

describe("the model a question is sent to", () => {
	it("is found among every model of the catalog, so a stored model choice among many is the one that receives the question", async () => {
		const offered = Array.from({ length: 120 }, (_, at) => ({ id: `openai:model-${at}`, capabilities: { tools: true } }));
		catalog = ({ bound }) => ({ vertices: offered.slice(0, bound.limit), ...counted(offered.length) });
		const { pane } = await aPage();
		pane.setState({ model: "openai:model-117" });
		await submit(pane, "what is this");
		expect(sent.at(-1)?.target).toBe("openai:model-117");
	});

	it("is one actuality offers: a remembered model it no longer offers, as one stored under a provider since renamed, is replaced by the first offered", async () => {
		const { pane } = await aPage();
		pane.setState({ model: "llama:thinker" });
		await submit(pane, "what is this");
		expect(sent.at(-1)?.target).toBe("openai:a-model");
		await openAgent(pane);
		expect(inside<HTMLElement & { value?: string }>(drawer.root, ".model-select").value, "and the selector shows the model that received the question").toBe("openai:a-model");
	});

	it("is actuality's standing default where the reader hasn't chosen a model actuality offers, before a model without reasoning", async () => {
		catalog = () => ({
			vertices: [
				{ id: "openai:quick", capabilities: { tools: true, thinking: false } },
				{ id: "openai:standing", standing: true, capabilities: { tools: true, thinking: true } },
			],
			...counted(2),
		});
		const { pane } = await aPage();
		pane.setState({ model: "llama:thinker" });
		await submit(pane, "what is this");
		expect(sent.at(-1)?.target).toBe("openai:standing");
	});

	it("is the one that states it does not reason, where the catalog offers that beside ones that reason, so a question gets a response within its turn", async () => {
		catalog = () => ({
			vertices: [
				{ id: "openai:deep", displayName: "deep", capabilities: { tools: true, thinking: true } },
				{ id: "openai:nothink", displayName: "nothink", capabilities: { tools: true, thinking: false } },
			],
			...counted(2),
		});
		const { pane } = await aPage();
		await submit(pane, "what is this");
		expect(sent.at(-1)?.target, "the question is sent to the model that responds within its turn").toBe("openai:nothink");
	});
});

describe("what a turn states about itself", () => {
	it("keeps the context it sent and the calls it made on its response, each in order, and the spinner shows its latest progress", async () => {
		const call = {
			name: stepMethodName("GraphStepper", "graphQuery"),
			ok: true,
			record: { persistedAs: "ToolCall", id: "tcall-1" },
			performer: { persistedAs: "Kihan", id: "openai:a-model" },
		};
		stated.push({ context: "Email -> total -> 2" }, { status: "dispatching GraphStepper-graphQuery, reading the emails" }, { called: call }, { status: "generated 40 chars" });
		const { pane, history } = await aPage();
		await submit(pane, "what do these have in common");
		const { message } = itemAt(answers(history), 0);
		expect(message.context).toEqual(["Email -> total -> 2"]);
		expect(message.calls).toEqual([call]);
		expect(message.spinnerStatus).toBe("generated 40 chars");
	});

	it("moves its response once for the pieces the stream brings within a frame, and keeps what the stream ends on", async () => {
		const { pane, history } = await aPage();
		await submit(pane, "what do these have in common");
		const moves: string[] = [];
		const unsubscribe = conversationState.subscribe(({ asked }, before) => {
			if (asked && before.asked && asked.response !== before.asked.response) moves.push(asked.response);
		});
		stream.piece?.("crumb ");
		stream.piece?.("and dough, ");
		expect(moves, "the view doesn't move before the frame is drawn").toEqual([]);
		await new Promise((resolve) => requestAnimationFrame(resolve));
		stream.piece?.("then ");
		stream.finish?.();
		await nextTask();
		unsubscribe();
		expect(moves).toEqual(["crumb and dough, ", "crumb and dough, then an answer"]);
		expect(itemAt(answers(history), 0).message).toMatchObject({ status: "completed", text: "crumb and dough, then an answer" });
	});
});

describe("the ask and the active record", () => {
	it("sends the bundle of the record the page activated, with the pane's view data, and doesn't reply to a turn yet", async () => {
		dispatchSubjectEvent({ type: "activate", scope: SCOPE.page, entry: EMAIL });
		const { pane } = await aPage();
		await submit(pane, "what does this say");
		expect(sent.at(-1)).toMatchObject({ patterns: EMAIL.bundle.patterns, viewLd: VIEW_DATA });
		expect(sent.at(-1)?.inReplyTo).toBeUndefined();
		expect(sent.at(-1)?.session).toBeUndefined();
	});

	it("sends the page an embedding page posted as the turn's view, with only the bar open", async () => {
		onScreen = null;
		const page = { "@id": "https://example.com/bakery", "@type": EMBEDDED_PAGE_TYPE, name: "The bakery" } as const;
		embeddedPageView.set(page);
		const { pane } = await aPage();
		await submit(pane, "what does this page say");
		embeddedPageView.set(null);
		expect(sent.at(-1)?.viewLd).toEqual([page]);
	});

	it("keeps each file the reader adds as a record, shows an image as a thumbnail and another file by its name, and names the records in one question only", async () => {
		const DOOR = { name: "door.png", type: "image/png" };
		const LEASE = { name: "lease.pdf", type: "application/pdf" };
		const { pane } = await aPage();
		const control = inside<HTMLInputElement>(pane.shadowRoot, "input[type=file]");
		expect(control.accept, "any file type").toBe("");
		const chosen = [new File(["png"], DOOR.name, { type: DOOR.type }), new File(["%PDF-1.7"], LEASE.name, { type: LEASE.type })];
		Object.defineProperty(control, "files", { value: chosen, configurable: true });
		control.dispatchEvent(new Event("change"));
		await vi.waitFor(() => expect(keptFiles).toHaveLength(2));
		expect(keptFiles.map((kept) => kept.name)).toEqual([DOOR.name, LEASE.name]);
		expect(fileDataParts(keptFiles[1]?.file ?? "").encodingFormat, "the file, as actuality keeps it").toBe(LEASE.type);
		await pane.updateComplete;
		const shown = [...(pane.shadowRoot?.querySelectorAll(".ask-files span") ?? [])];
		expect(shown.map((span) => span.querySelector("img") !== null)).toEqual([true, false]);
		expect(shown[1]?.textContent).toBe(LEASE.name);
		const files = inside<HTMLDetailsElement>(pane.shadowRoot, ".ask-files details");
		expect(inside(files, "summary").textContent.trim(), "one line states their count and names").toBe(`2 files: ${DOOR.name}, ${LEASE.name}`);
		expect(files.open, "each file with its Remove is behind that line").toBe(false);
		expect([...files.querySelectorAll("li button")].map((button) => button.getAttribute("aria-label"))).toEqual([removeFileLabel(DOOR.name), removeFileLabel(LEASE.name)]);
		await submit(pane, "what does the lease say about the door");
		expect(sent.at(-1)?.patterns, "each file is a record the question names").toEqual(
			expect.arrayContaining([DOOR, LEASE].map((file) => ({ kind: DENOTES.individual, ...keptAs(file.name) }))),
		);
		expect(pane.shadowRoot?.querySelectorAll(".ask-files"), "the files went with the question").toHaveLength(0);
	});

	it("offers a file control only where the conversation holds a step that keeps a question's file", async () => {
		t.teardown();
		t = setupShuTest({ dispatch: chatDispatch(respond, { steps: Object.values(CHAT_STEP).filter((step) => step !== CHAT_STEP.keepFile) }) });
		const { pane } = await aPage();
		expect(pane.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["chat-input"])), "the pane renders").not.toBeNull();
		expect(pane.shadowRoot?.querySelector("input[type=file]")).toBeNull();
	});

	/** Chooses the text files `names` in the pane's file control. */
	const choose = (pane: HTMLElement, names: string[]): void => {
		const control = inside<HTMLInputElement>(pane.shadowRoot, "input[type=file]");
		Object.defineProperty(control, "files", { value: names.map((name) => new File([name], name, { type: "text/plain" })), configurable: true });
		control.dispatchEvent(new Event("change"));
	};

	/** Waits for the pane to draw the refusal of each file of `names`, with its remedy, under the file's name. */
	const refusedFiles = async (pane: HTMLElement, names: string[]): Promise<void> => {
		await vi.waitFor(() => expect(refusalsIn(pane)).toEqual(names.map(() => KEEP_REFUSED)));
		for (const name of names) expect(pane.shadowRoot?.textContent).toContain(fileNotAddedSaid(name));
	};

	it("adds files dropped on the pane to the question, as chosen files are", async () => {
		const { pane } = await aPage();
		drag(
			pane,
			"drop",
			["door.txt", "lease.txt"].map((name) => new File([name], name, { type: "text/plain" })),
		);
		await vi.waitFor(() => expect(keptFiles.map((kept) => kept.name)).toEqual(["door.txt", "lease.txt"]));
	});

	it("sends a question asked while its file is kept once the keep ends, naming the file", async () => {
		holdingKeeps = true;
		const { pane } = await aPage();
		choose(pane, ["note.txt"]);
		await vi.waitFor(() => expect(heldKeeps).toHaveLength(1));
		const asked = sent.length;
		await submit(pane, "what does the note say");
		expect(sent, "the question waits for the keep").toHaveLength(asked);
		itemAt(heldKeeps, 0)();
		await vi.waitFor(() => expect(sent).toHaveLength(asked + 1));
		expect(sent.at(-1)?.patterns, "the question names the kept file").toEqual(expect.arrayContaining([{ kind: DENOTES.individual, ...keptAs("note.txt") }]));
	});

	it("names each file the reader chose, where two choices are kept as the question is sent", async () => {
		const names = ["large.txt", "small.txt"];
		holdingKeeps = true;
		const { pane } = await aPage();
		for (const name of names) choose(pane, [name]);
		await submit(pane, "what do the notes say");
		// Each release ends the keep started last, so a question that waits for one choice alone is sent before the other is kept.
		for (const _name of names) {
			await vi.waitFor(() => expect(heldKeeps).not.toHaveLength(0));
			heldKeeps.pop()?.();
			await nextTask();
		}
		await vi.waitFor(() => expect(sent).toHaveLength(1));
		expect(sent[0]?.patterns).toEqual(expect.arrayContaining(names.map((name) => ({ kind: DENOTES.individual, ...keptAs(name) }))));
	});

	it("keeps the other files of a choice where actuality refuses some, and draws the refusal of each under its name", async () => {
		const tooLarge = ["large.txt", "larger.txt"];
		for (const name of tooLarge) refusedKeeps.add(name);
		const { pane } = await aPage();
		choose(pane, [...tooLarge, "small.txt"]);
		await refusedFiles(pane, tooLarge);
		await submit(pane, "what does the note say");
		expect(sent.at(-1)?.patterns).toEqual(expect.arrayContaining([{ kind: DENOTES.individual, ...keptAs("small.txt") }]));
	});

	it("doesn't send a question whose file actuality refuses while the question waits for it, and keeps its text in the input beside the refusal", async () => {
		refusedKeeps.add("large.txt");
		holdingKeeps = true;
		const { pane } = await aPage();
		choose(pane, ["large.txt"]);
		await vi.waitFor(() => expect(heldKeeps).toHaveLength(1));
		await submit(pane, "what does the note say");
		heldKeeps.pop()?.();
		await refusedFiles(pane, ["large.txt"]);
		expect(sent).toEqual([]);
		expect(inside<HTMLTextAreaElement>(pane.shadowRoot, ".chat-input").value).toBe("what does the note say");
		await submit(pane, "what does the note say");
		await vi.waitFor(() => expect(sent, "the reader read the refusal, and asks without the file").toHaveLength(1));
		expect(refusalsIn(pane)).toEqual([]);
	});

	it("activates each note its turn records with the turn's bundle, and the note leads while the bar is open", async () => {
		dispatchSubjectEvent({ type: "activate", scope: SCOPE.page, entry: EMAIL });
		dispatchSubjectEvent({ type: "open", scope: SCOPE.actionsBar });
		navigate({ access: EMAIL.bundle.accessLevel }, { history: HISTORY.replace });
		const { pane } = await aPage();
		await submit(pane, "what does this say");
		expect(scopeEntry(currentSubjectState.get(), SCOPE.actionsBar)).toEqual({ record: { id: "question-0.1.2", label: "Note" }, turn: "question-0.1.2", bundle: EMAIL.bundle });
		expect(currentSubject(currentSubjectState.get())).toEqual({ id: "question-0.1.2", label: "Note" });
		dispatchSubjectEvent({ type: "close", scope: SCOPE.actionsBar });
		expect(currentSubject(currentSubjectState.get()), "the bar closed: the page's record again").toEqual(EMAIL.record);
	});

	it("activates each call its turn makes after its question, so the record the turn reached last leads", async () => {
		dispatchSubjectEvent({ type: "open", scope: SCOPE.actionsBar });
		const call = {
			name: stepMethodName("GraphStepper", "getIndividual"),
			ok: true,
			record: { persistedAs: "ToolCall", id: "tcall-1" },
			performer: { persistedAs: "Kihan", id: "openai:a-model" },
		};
		stated.push({ called: call });
		const { pane } = await aPage();
		await submit(pane, "what does this say");
		await new Promise((resolve) => requestAnimationFrame(resolve));
		expect(scopeEntry(currentSubjectState.get(), SCOPE.actionsBar)).toMatchObject({ record: { id: "tcall-1", label: "ToolCall" }, turn: "question-0.1.2" });
	});

	it("is sent at the level at which the address reads, narrowed since the record was activated, and its notes activate at that level", async () => {
		dispatchSubjectEvent({ type: "activate", scope: SCOPE.page, entry: EMAIL });
		dispatchSubjectEvent({ type: "open", scope: SCOPE.actionsBar });
		navigate({ access: "public" }, { history: HISTORY.replace });
		const { pane } = await aPage();
		await submit(pane, "what does this say");
		expect(sent.at(-1)).toMatchObject({ patterns: EMAIL.bundle.patterns, readingAt: "public" });
		expect(scopeEntry(currentSubjectState.get(), SCOPE.actionsBar)?.bundle).toEqual({ patterns: EMAIL.bundle.patterns, accessLevel: "public" });
	});

	it("replies to the bar's turn and carries its bundle, with the active pane's view data, so a selected earlier message branches there", async () => {
		dispatchSubjectEvent({ type: "activate", scope: SCOPE.page, entry: EMAIL });
		dispatchSubjectEvent({ type: "open", scope: SCOPE.actionsBar });
		dispatchSubjectEvent({ type: "activate", scope: SCOPE.actionsBar, entry: { record: { id: "response-0.1.1", label: "Note" }, turn: "question-0.1.1", bundle: OTHER.bundle } });
		conversationState.set({ status: "open", session: "question-0.1.1", turns: [], asked: null });
		const { pane } = await aPage();
		await submit(pane, "and what came of it");
		expect(sent.at(-1)).toMatchObject({ session: "question-0.1.1", inReplyTo: "question-0.1.1", patterns: OTHER.bundle.patterns, viewLd: VIEW_DATA });
	});

	it("selecting a message makes its note the active record, and marks that message alone current", async () => {
		dispatchSubjectEvent({ type: "open", scope: SCOPE.actionsBar });
		const { pane, history } = await aPage();
		await submit(pane, "what does this say");
		stream.finish?.();
		await nextTask();
		const question = history.querySelector(`${SHU_TAG.CHAT_MESSAGE}[data-record='question-0.1.2']`) as HTMLElement;
		dispatchSubjectEvent({ type: "activate", scope: SCOPE.page, entry: EMAIL });
		inside<HTMLElement>(question, ".msg").click();
		expect(currentSubject(currentSubjectState.get())).toEqual({ id: "question-0.1.2", label: "Note" });
		expect(question.getAttribute("aria-current")).toBe("true");
		expect(history.querySelectorAll("[aria-current]")).toHaveLength(1);
	});
});

describe("a conversation", () => {
	it("opens on its first turn, which the page's route then names, and the next question continues it", async () => {
		turnSeqPaths.push([0, 1, 5]);
		const { pane } = await aPage();
		await submit(pane, "what do these have in common");
		expect(conversationState.get()).toMatchObject({ status: "open", session: question("0.1.5") });
		expect(route()[CONVERSATION_PARAM]).toBe(question("0.1.5"));
		stream.finish?.();
		await nextTask();
		await submit(pane, "and what came of it");
		expect(sent.at(-1)).toMatchObject({ session: question("0.1.5"), inReplyTo: question("0.1.5") });
	});

	it("outlives the pane: a turn left running when the bar closes ends, the history shows its response, and the next pane continues the session", async () => {
		turnSeqPaths.push([0, 1, 5]);
		const { pane, history } = await aPage();
		await submit(pane, "what do these have in common");
		pane.remove(); // the bar closed itself
		expect(stream.signal?.aborted, "removing the pane does not abort the stream").toBe(false);
		stream.finish?.();
		await nextTask();
		expect(answers(history).map((el) => [el.message.text, el.message.status, el.message.spinnerVisible])).toEqual([["an answer", "completed", false]]);
		const again = await aPane(); // the bar opened again
		await submit(again, "and what came of it");
		expect(sent.at(-1)?.session).toBe(question("0.1.5"));
		expect(onHistory(history).map((el) => el.message.text)).toEqual(["what do these have in common", "an answer", "and what came of it", ""]);
	});

	it("picked by a reader, is read back, and its last response becomes the active record with the records its question referenced", async () => {
		dispatchSubjectEvent({ type: "activate", scope: SCOPE.page, entry: EMAIL });
		dispatchSubjectEvent({ type: "open", scope: SCOPE.actionsBar });
		const { pane, history } = await aPage();
		pickSession(pane, RESTORED);
		await answerTheSessionRead();
		expect(currentSubject(currentSubjectState.get())).toEqual({ id: answer(RESTORED_TURN), label: "Note" });
		expect(activeEntry(currentSubjectState.get())?.bundle.patterns).toEqual([RESTORED_RECORD]);
		expect(onHistory(history).map((el) => el.message.text)).toEqual([`asked ${RESTORED_TURN}`, `answered ${RESTORED_TURN}`]);
		expect(route()[CONVERSATION_PARAM]).toBe(RESTORED);
	});

	it("opened from the address, updates the bar's turn without taking the lead, and the next question replies to it about the record that leads", async () => {
		dispatchSubjectEvent({ type: "activate", scope: SCOPE.page, entry: EMAIL });
		dispatchSubjectEvent({ type: "open", scope: SCOPE.actionsBar });
		const { pane } = await aPage();
		const opening = openConversation(RESTORED, "update");
		await answerTheSessionRead();
		await opening;
		expect(scopeEntry(currentSubjectState.get(), SCOPE.actionsBar)?.record).toEqual({ id: answer(RESTORED_TURN), label: "Note" });
		expect(currentSubject(currentSubjectState.get())).toEqual(EMAIL.record);
		await submit(pane, "and what came of it");
		expect(sent.at(-1)).toMatchObject({ inReplyTo: RESTORED, session: RESTORED, patterns: EMAIL.bundle.patterns });
	});

	it("picked while a turn of another session runs, leaves that turn running, and the notes it records don't activate a record", async () => {
		dispatchSubjectEvent({ type: "open", scope: SCOPE.actionsBar });
		const { pane, history } = await aPage();
		await submit(pane, "what do these have in common");
		pickSession(pane, RESTORED);
		await answerTheSessionRead();
		stream.finish?.();
		await nextTask();
		expect(stream.signal?.aborted).toBe(false);
		expect(currentSubject(currentSubjectState.get()), "the session the reader picked still leads").toEqual({ id: answer(RESTORED_TURN), label: "Note" });
		expect(turnsShown(history), "and its transcript is the picked session's").toEqual([RESTORED]);
	});

	it("isn't named by a session on a first turn actuality refused before it recorded anything, whose question returns to the input", async () => {
		refusedBeforeRecording = 'a Kihan isn\'t registered for target "openai:gone"';
		const { pane } = await aPage();
		await submit(pane, "what do these have in common");
		await nextTask();
		expect(conversationState.get().session).toBeNull();
		expect(route()[CONVERSATION_PARAM]).toBeNull();
		expect(chatInput(pane).value).toBe("what do these have in common");
		refusedBeforeRecording = undefined;
		await submit(pane, "what do these have in common");
		expect(sent.at(-1)?.session, "the next question starts a session").toBeUndefined();
	});

	it("read back twice, takes the last turn from the read that opened it, and the later read leaves what the reader selected since", async () => {
		sessionTurns = [readBack("0.1.1"), readBack("0.1.2", "0.1.1")];
		dispatchSubjectEvent({ type: "open", scope: SCOPE.actionsBar });
		const { pane, history } = await aPage();
		pickSession(pane, question("0.1.1"));
		pickSession(pane, NEW_CONVERSATION.value);
		pickSession(pane, question("0.1.1"));
		await answerTheSessionRead();
		inside<HTMLElement>(
			answers(history).find((el) => el.message.turn === question("0.1.1")),
			".msg",
		).click();
		await answerTheSessionRead();
		turnSeqPaths.push([0, 1, 9]);
		await submit(pane, "and what else");
		expect(sent.at(-1)?.inReplyTo).toBe(question("0.1.1"));
	});

	it("whose turn records its response while the session is read again, and the read fails, leaves that turn out of the bar's scope", async () => {
		dispatchSubjectEvent({ type: "open", scope: SCOPE.actionsBar });
		const { pane } = await aPage();
		pickSession(pane, RESTORED);
		await answerTheSessionRead();
		await submit(pane, "and what came of it");
		pickSession(pane, NEW_CONVERSATION.value);
		pickSession(pane, RESTORED);
		stream.finish?.();
		await nextTask();
		await answerTheSessionRead("the store is unreachable");
		await submit(pane, "a new question");
		expect(sent.at(-1)?.session).toBeUndefined();
		expect(sent.at(-1)?.inReplyTo, "and doesn't reply to a turn of the session that did not open").toBeUndefined();
	});

	it("that fails to read back is closed, so the next question starts a session", async () => {
		const { pane } = await aPage();
		pickSession(pane, RESTORED);
		await answerTheSessionRead("the store is unreachable");
		expect(conversationState.get()).toEqual(CLOSED_CONVERSATION);
		await submit(pane, "what do these have in common");
		expect(sent.at(-1)?.session).toBeUndefined();
	});

	it("left for a new conversation, clears the transcript and the bar's turn, and the next question starts a session", async () => {
		dispatchSubjectEvent({ type: "activate", scope: SCOPE.page, entry: EMAIL });
		dispatchSubjectEvent({ type: "open", scope: SCOPE.actionsBar });
		const { pane, history } = await aPage();
		pickSession(pane, RESTORED);
		await answerTheSessionRead();
		pickSession(pane, NEW_CONVERSATION.value);
		await pane.updateComplete;
		expect(onHistory(history)).toHaveLength(0);
		expect(route()[CONVERSATION_PARAM]).toBeNull();
		expect(currentSubject(currentSubjectState.get()), "the page's record leads again").toEqual(EMAIL.record);
		await submit(pane, "what does this say");
		expect(sent.at(-1)?.session).toBeUndefined();
		expect(sent.at(-1)?.inReplyTo).toBeUndefined();
	});
});

describe("the transcript of a conversation that branches", () => {
	/** The first turn, a reply to it, a reply to that, and a second reply to the first turn, in the store's order. */
	const BRANCHED = [readBack("0.1.1"), readBack("0.1.3", "0.1.1"), readBack("0.1.4", "0.1.3"), readBack("0.1.5", "0.1.1")];
	const otherBranchOn = (history: HTMLElement, turn: string) =>
		answers(history)
			.find((el) => el.message.turn === question(turn))
			?.querySelector(targetSelector(SHU_TARGETS["chat-other-branch"])) as HTMLElement | null;

	async function onTheBranchedSession(): Promise<{ pane: Driven; history: HTMLElement }> {
		sessionTurns = BRANCHED;
		dispatchSubjectEvent({ type: "open", scope: SCOPE.actionsBar });
		const page = await aPage();
		pickSession(page.pane, question("0.1.1"));
		await answerTheSessionRead();
		await page.pane.updateComplete;
		return page;
	}

	it("shows the branch the conversation is on, hides the other, and offers it where it leaves", async () => {
		const { history } = await onTheBranchedSession();
		expect(turnsShown(history)).toEqual([question("0.1.1"), question("0.1.5")]);
		expect(onHistory(history), "every message is placed, so each keeps its place in time").toHaveLength(8);
		expect(otherBranchOn(history, "0.1.1")).not.toBeNull();
	});

	it("follows the other branch from where it leaves, and offers the branch it left", async () => {
		const { history } = await onTheBranchedSession();
		otherBranchOn(history, "0.1.1")?.click();
		expect(turnsShown(history)).toEqual([question("0.1.1"), question("0.1.3"), question("0.1.4")]);
		expect(currentSubject(currentSubjectState.get())).toEqual({ id: "response-0.1.4", label: "Note" });
		await nextTask();
		expect(otherBranchOn(history, "0.1.1")).not.toBeNull();
	});

	it("shows a question about an earlier response on the branch it starts there", async () => {
		const { pane, history } = await onTheBranchedSession();
		inside<HTMLElement>(
			answers(history).find((el) => el.message.turn === question("0.1.1")),
			".msg",
		).click();
		turnSeqPaths.push([0, 1, 9]);
		await submit(pane, "and what else");
		expect(turnsShown(history)).toEqual([question("0.1.1"), question("0.1.9")]);
		await nextTask();
		expect(otherBranchOn(history, "0.1.1")?.textContent).toContain(otherBranchesSaid(2));
	});
});

describe("a question from the history sent again", () => {
	/** The bar's turn and a record the page activated, which a question asked again replies past and doesn't carry. */
	const elsewhere = () => {
		dispatchSubjectEvent({ type: "activate", scope: SCOPE.page, entry: OTHER });
		dispatchSubjectEvent({ type: "open", scope: SCOPE.actionsBar });
		dispatchSubjectEvent({ type: "activate", scope: SCOPE.actionsBar, entry: { record: { id: answer("0.1.4"), label: "Note" }, turn: question("0.1.4"), bundle: OTHER.bundle } });
		conversationState.set({ status: "open", session: RESTORED, turns: [], asked: null });
	};

	it("is sent as it was, with the records it was about, replying where it replied", async () => {
		elsewhere();
		const { pane } = await aPage();
		await pane.fork({ prompt: "what is this", patterns: EMAIL.bundle.patterns, inReplyTo: RESTORED, send: true });
		await nextTask();
		await nextTask();
		expect(sent.at(-1)).toMatchObject({ inReplyTo: RESTORED, patterns: EMAIL.bundle.patterns });
	});

	it("from a stale question cell, opens its session and is sent to the model its turn named, with the records it was about, replying where it replied", async () => {
		sessionTurns = [readBack("0.1.1"), readBack("0.1.2", "0.1.1", EMAIL.bundle.patterns)];
		const { pane } = await aPage();
		const asked = pane.askAgain({ session: question("0.1.1"), question: question("0.1.2"), targetType: MODEL_TYPE, target: "openai:the-turn-model" });
		await answerTheSessionRead();
		await nextTask();
		expect(conversationState.get().session).toBe(question("0.1.1"));
		expect(sent.at(-1)).toMatchObject({ session: question("0.1.1"), inReplyTo: question("0.1.1"), patterns: EMAIL.bundle.patterns, target: "openai:the-turn-model" });
		stream.finish?.();
		await asked;
		expect(conversationTarget.get(), "the next question goes to the reader's own choice of model again").toEqual({ persistedAs: MODEL_TYPE, id: "openai:a-model" });
	});

	it("from a question cell its session doesn't hold, is refused as unheld with the remedy that opens the session, and isn't sent", async () => {
		sessionTurns = [readBack("0.1.1")];
		const { pane } = await aPage();
		const asked = pane.askAgain({ session: question("0.1.1"), question: question("0.1.7"), targetType: MODEL_TYPE, target: "openai:the-turn-model" });
		await answerTheSessionRead();
		await asked;
		await pane.updateComplete;
		expect(sent).toHaveLength(0);
		const refused = { cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: NOTE_LABEL, id: question("0.1.7") } };
		expect(refusalsIn(pane)).toMatchObject([{ refused, remedy: individualRemedy({ persistedAs: NOTE_LABEL, id: question("0.1.1") }) }]);
	});

	it("is put in the input to edit, and sent with the records it was about, replying where it replied", async () => {
		elsewhere();
		const { pane } = await aPage();
		await pane.fork({ prompt: "what is this", patterns: EMAIL.bundle.patterns, inReplyTo: RESTORED, send: false });
		expect(chatInput(pane).value).toBe("what is this");
		const forking = inside<HTMLElement>(pane.shadowRoot, targetSelector(SHU_TARGETS["chat-forking"]));
		expect(forking.parentElement?.classList.contains("input-line"), "it states on one line beside the draft that Send starts a branch").toBe(true);
		expect(forking.textContent).toContain(FORK_STARTS_BRANCH);
		expect(pane.shadowRoot?.activeElement, "the draft takes the focus").toBe(chatInput(pane));
		await submit(pane, "what is this, briefly");
		expect(sent.at(-1)).toMatchObject({ inReplyTo: RESTORED, patterns: EMAIL.bundle.patterns });
	});

	it("put in the input and cancelled, leaves the next question replying to the bar's turn", async () => {
		elsewhere();
		const { pane } = await aPage();
		await pane.fork({ prompt: "what is this", patterns: EMAIL.bundle.patterns, inReplyTo: RESTORED, send: false });
		inside<HTMLButtonElement>(pane.shadowRoot, `${targetSelector(SHU_TARGETS["chat-forking"])} button`).click();
		await pane.updateComplete;
		await submit(pane, "a new question");
		expect(sent.at(-1)).toMatchObject({ inReplyTo: question("0.1.4"), patterns: OTHER.bundle.patterns });
	});
});

describe("a discussion of a badge", () => {
	/** The records a refuted claim's badge names: the record the claim is about, and the step that made the claim. */
	const BADGE = [anIndividual("Email", "read-me@bakery.test"), anIndividual(SEQ_PATH_LABEL, "1790000000000-1.0.3")];
	const barTurn = () => {
		dispatchSubjectEvent({ type: "open", scope: SCOPE.actionsBar });
		dispatchSubjectEvent({ type: "activate", scope: SCOPE.actionsBar, entry: { record: { id: answer("0.1.4"), label: "Note" }, turn: question("0.1.4"), bundle: OTHER.bundle } });
		conversationState.set({ status: "open", session: RESTORED, turns: [], asked: null });
	};

	it("sends the next question about the badge's records, as a reply to the turn that holds the badge, which starts a branch there", async () => {
		barTurn();
		const { pane } = await aPage();
		await pane.discuss({ patterns: BADGE, inReplyTo: RESTORED });
		const discussing = inside<HTMLElement>(pane.shadowRoot, targetSelector(SHU_TARGETS["chat-discussing"])).textContent;
		expect(discussing).toContain(AS_BRANCH_OF_TURN);
		expect(discussing, "a comma separates the records").toMatch(/^\s*Discussing [^,]*, [^,]*,/);
		await submit(pane, "why is this refuted");
		expect(sent.at(-1)).toMatchObject({ inReplyTo: RESTORED, patterns: [...OTHER.bundle.patterns, ...BADGE] });
	});

	it("of a badge outside a turn, replies to the bar's turn", async () => {
		barTurn();
		const { pane } = await aPage();
		await pane.discuss({ patterns: BADGE });
		await submit(pane, "why is this refuted");
		expect(sent.at(-1)).toMatchObject({ inReplyTo: question("0.1.4"), patterns: [...OTHER.bundle.patterns, ...BADGE] });
	});

	it("cancelled, leaves the next question without the badge's records, replying to the bar's turn", async () => {
		barTurn();
		const { pane } = await aPage();
		await pane.discuss({ patterns: BADGE, inReplyTo: RESTORED });
		inside<HTMLButtonElement>(pane.shadowRoot, `${targetSelector(SHU_TARGETS["chat-discussing"])} button`).click();
		await pane.updateComplete;
		await submit(pane, "a new question");
		expect(sent.at(-1)).toMatchObject({ inReplyTo: question("0.1.4"), patterns: OTHER.bundle.patterns });
	});

	/** The assertion a refuted badge's state rests on, the set that states its other outcome, and the assertion as actuality reads it. */
	const CORRECTION = { assertion: "a-1", outcome: EARL_OUTCOME.failed, accessLevel: Access.private };
	const SET = { persistedAs: EARL_LABEL.assertionSet, id: "set-1" };
	const CREATE = { method: CREATE_METHOD, params: { [CREATE_PARAM.label]: EARL_LABEL.assertion }, summary: "Create a new record of this type" };
	const assertionRead = (links: Record<string, unknown>) => ({
		vertex: { id: "a-1", _links: links },
		edges: [
			{ type: EARL_ASSERTION_EDGE.subject, direction: EDGE_DIRECTION.out, target: { "@id": recordIri(EARL_LABEL.testSubject, "Email:read-me@bakery.test") } },
			{ type: EARL_ASSERTION_EDGE.test, direction: EDGE_DIRECTION.out, target: { "@id": recordIri(EARL_LABEL.testCase, "urn:haibun:claim:Email:abc") } },
		],
		incomingCount: counted(0),
		stale: { invalidation: null },
		corrected: { correction: null },
		modelDerived: { verdict: VERDICT.refuted },
		taskStates: { tasks: [] },
	});
	const assume = (pane: Driven) => pane.shadowRoot?.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["chat-assume-otherwise"])) ?? null;

	it("of a badge that doesn't rest on an assertion, doesn't offer a hypothesis", async () => {
		barTurn();
		const { pane } = await aPage();
		await pane.discuss({ patterns: BADGE, inReplyTo: RESTORED });
		expect(assume(pane)).toBeNull();
	});

	it("of a badge that rests on an assertion, writes the set of its other outcome through the create call the assertion's read states, and sends the next question with the set", async () => {
		barTurn();
		recordRead = (params) => {
			recordReads.push(params);
			return assertionRead({ [RECORD_REL.create]: CREATE });
		};
		created = () => SET;
		const { pane } = await aPage();
		await pane.discuss({ patterns: BADGE, inReplyTo: RESTORED, assertion: CORRECTION });
		assume(pane)?.click();
		const assuming = await vi.waitFor(() => inside<HTMLElement>(pane.shadowRoot, targetSelector(SHU_TARGETS["chat-assuming"])));
		expect(recordReads).toEqual([{ label: EARL_LABEL.assertion, id: "a-1", readingAt: Access.private }]);
		expect(creates).toEqual([
			{
				[CREATE_PARAM.label]: EARL_LABEL.assertionSet,
				[CREATE_PARAM.data]: expect.objectContaining({
					mode: ASSUMING_MODE.inPlaceOf,
					accessLevel: Access.private,
					members: [expect.objectContaining({ subject: "Email:read-me@bakery.test", test: "urn:haibun:claim:Email:abc", outcome: EARL_OUTCOME.passed })],
				}),
			},
		]);
		expect(assuming.getAttribute("role"), "the line announces the set its branch runs under").toBe("status");
		expect(assuming.querySelector(SHU_TAG.REF)?.textContent).toContain(SET.id);
		expect(assume(pane), "a discussion that holds its set doesn't offer another").toBeNull();
		await submit(pane, "what follows if it held");
		expect(sent.at(-1)).toMatchObject({ inReplyTo: RESTORED, patterns: [...OTHER.bundle.patterns, ...BADGE, anIndividual(SET.persistedAs, SET.id)] });
	});

	it("shows the refusal of a hypothesis whose assertion's read doesn't state a create call, with the remedy that opens the assertion, and keeps offering it", async () => {
		barTurn();
		recordRead = () => assertionRead({});
		const { pane } = await aPage();
		await pane.discuss({ patterns: BADGE, inReplyTo: RESTORED, assertion: CORRECTION });
		assume(pane)?.click();
		const refusal = await vi.waitFor(() => inside<HTMLElement & { refusal: TPageRefusal }>(pane.shadowRoot, targetSelector(SHU_TARGETS["chat-assume-refusal"])));
		expect(refusal.localName).toBe(SHU_TAG.REFUSAL);
		expect(refusal.refusal).toMatchObject({
			refused: { cause: REFUSAL_CAUSE.invalid, field: RECORD_REL.create },
			remedy: individualRemedy({ persistedAs: EARL_LABEL.assertion, id: "a-1" }),
		});
		expect(creates).toEqual([]);
		expect(assume(pane)?.disabled, "the reader presses it again once the read states the call").toBe(false);
		expect(pane.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["chat-assuming"]))).toBeNull();
	});
});
