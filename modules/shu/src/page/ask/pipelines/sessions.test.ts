// @vitest-environment jsdom
/**
 * `followRunningTurns` follows actuality's stream for the turns of the open conversation. The page reads the open
 * conversation's session again when the stream reports a turn's step starting or ending. That read returns each turn that
 * a reader asks on another page.
 */
import { buildConcernCatalog, counted, type TConcernCatalog } from "@haibun/core/lib/domains/hypermedia.js";
import { mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import { quadObservation } from "@haibun/core/lib/steps/domains/quad-types.js";
import { CONVERSATION_LINK, CONVERSATION_MODEL_CLASS } from "@haibun/core/lib/conversation/domains/conversation-names.js";
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { CHAT_STEP, CONVERSE_LINKS, MODELS_ONLY, MODEL_TYPE, answer, chatDispatch, question, readBack as aReadBack } from "../components/chat-pane.test-fake.js";
import { NOTE_LABEL, Access } from "@haibun/core/lib/domains/resources.js";
import { INITIAL_SUBJECT } from "../../machines/current-subject.js";
import { currentSubjectState, dispatchSubjectEvent } from "../../controllers/subject-controller.js";
import { pageRefusal } from "../../derivations/refusal.js";
import { unheldRefusal } from "@haibun/core/lib/domains/references.js";
import { scopeEntry } from "../../derivations/current-subject.js";
import { SCOPE } from "../../domains/current-subject.js";
import { carryAnActuality, persistedTypeDefinition, setupShuTest, type TShuTestHandle, nextTask } from "../../../test/setup.js";
import { getAvailableSteps } from "../../controllers/registry-controller.js";
import { conversationState, dispatchConversationEvent, followRunningTurns, gainedSince, openConversation } from "../controllers/conversation-controller.js";
import type { TSessionTurn } from "@haibun/core/lib/conversation/domains/conversation.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";

/** The turns the store returns for the session and the number of times the page read the session. */
const read: { turns: TSessionTurn[]; reads: number } = { turns: [], reads: 0 };

const SESSION = question("0.1.1");
/** The lifecycle event actuality emits when a turn's step starts or ends. This page receives only this event for a turn that a reader asks on another page. */
const reportOf = (stage: "start" | "end") => ({ kind: "lifecycle", type: "step", stage, actionName: CHAT_STEP.ask });
/** Waits for the next animation frame and then the next task. The stream delivers its events as a batch in that frame.
 *  The promises that the batch's handler starts settle before that task. */
const batchSettled = async () => {
	await new Promise((resolve) => requestAnimationFrame(resolve));
	await nextTask();
};

/** Starts a page whose actuality declares `concerns`, with the conversation open on a session of one turn. */
function openedOn(concerns: TConcernCatalog): TShuTestHandle {
	const t = setupShuTest({
		dispatch: chatDispatch(
			(step) => {
				if (step !== CHAT_STEP.session) throw new Error(`the test dispatch doesn't serve ${step}`);
				read.reads += 1;
				return { turns: read.turns, ...counted(read.turns.length) };
			},
			{ concerns },
		),
	});
	carryAnActuality();
	read.reads = 0;
	read.turns = [aReadBack("0.1.1")];
	currentSubjectState.set(INITIAL_SUBJECT);
	dispatchConversationEvent({ type: "close" });
	dispatchConversationEvent({ type: "open", session: SESSION });
	dispatchConversationEvent({ type: "read", session: SESSION, turns: read.turns });
	return t;
}

describe("the page follows actuality's turns in the open conversation", () => {
	let t: TShuTestHandle;
	beforeEach(() => {
		t = openedOn(MODELS_ONLY);
	});
	afterEach(() => t.teardown());

	it("reads the session again when actuality reports a turn's step starting, so this page holds a turn that a reader asks on another page", async () => {
		followRunningTurns();
		// A report names the step that sends a turn, which the page reads from actuality's steps first.
		await getAvailableSteps();
		read.turns = [aReadBack("0.1.1"), aReadBack("0.1.2", SESSION)];
		t.emit(reportOf("start"));
		await vi.waitFor(() => expect(conversationState.get().turns).toHaveLength(2));
	});

	it("reads the session again when actuality reports a turn's step ending", async () => {
		followRunningTurns();
		// A report names the step that sends a turn, which the page reads from actuality's steps first.
		await getAvailableSteps();
		read.turns = [aReadBack("0.1.1"), aReadBack("0.1.2", SESSION)];
		t.emit(reportOf("end"));
		await vi.waitFor(() => expect(conversationState.get().turns).toHaveLength(2));
	});

	it("reads the session again once it opens where a turn's step ended while it opened, since the open's read may predate the end (TX21)", async () => {
		followRunningTurns();
		await getAvailableSteps();
		dispatchConversationEvent({ type: "close" });
		dispatchConversationEvent({ type: "open", session: SESSION });
		t.emit(reportOf("end"));
		await batchSettled();
		expect(read.reads, "a conversation that opens holds a read under way, so the report waits for it").toBe(0);
		read.turns = [aReadBack("0.1.1"), aReadBack("0.1.2", SESSION)];
		dispatchConversationEvent({ type: "read", session: SESSION, turns: [aReadBack("0.1.1")] });
		await vi.waitFor(() => expect(conversationState.get().turns).toHaveLength(2));
	});

	it("reads the session again once it reads actuality's steps, since a report that arrives before then can't be recognized (TX21)", async () => {
		read.turns = [aReadBack("0.1.1"), aReadBack("0.1.2", SESSION)];
		followRunningTurns();
		t.emit(reportOf("end"));
		await vi.waitFor(() => expect(conversationState.get().turns).toHaveLength(2));
	});

	it("activates the newest note of another page's turn once a read returns it", async () => {
		followRunningTurns();
		// A report names the step that sends a turn, which the page reads from actuality's steps first.
		await getAvailableSteps();
		read.turns = [aReadBack("0.1.1"), aReadBack("0.1.2", SESSION)];
		t.emit(reportOf("end"));
		await vi.waitFor(() => expect(scopeEntry(currentSubjectState.get(), SCOPE.actionsBar)?.record).toEqual({ id: answer("0.1.2"), label: NOTE_LABEL }));
		expect(scopeEntry(currentSubjectState.get(), SCOPE.actionsBar)?.turn, "and the entry names that note's turn").toBe(question("0.1.2"));
	});

	it("drops a Note the instance doesn't hold from the actions bar's scope where a turn is refused for it, and replies to the newest turn the page still holds", () => {
		const removed = question("0.1.2");
		dispatchConversationEvent({ type: "read", session: SESSION, turns: [aReadBack("0.1.1"), aReadBack("0.1.2", SESSION)] });
		dispatchSubjectEvent({
			type: "activate",
			scope: SCOPE.actionsBar,
			entry: { record: { id: answer("0.1.2"), label: NOTE_LABEL }, turn: removed, bundle: { patterns: [], accessLevel: Access.confidential } },
		});
		const unheld = (id: string) => dispatchConversationEvent({ type: "erred", refusal: pageRefusal(unheldRefusal({ label: NOTE_LABEL, id })) });
		const ask = (inReplyTo: string) => dispatchConversationEvent({ type: "ask", prompt: "and then", patterns: [], session: SESSION, inReplyTo, target: "openai:a-model" });
		ask(removed);
		unheld(removed);
		expect(scopeEntry(currentSubjectState.get(), SCOPE.actionsBar)?.turn, "the next question replies to the turn before the removed one").toBe(SESSION);
		// The bar's entry names a later turn, which a question without a session can't reply to.
		dispatchSubjectEvent({
			type: "activate",
			scope: SCOPE.actionsBar,
			entry: { record: { id: answer("0.1.3"), label: NOTE_LABEL }, turn: question("0.1.3"), bundle: { patterns: [], accessLevel: Access.confidential } },
		});
		ask(question("0.1.3"));
		unheld(SESSION);
		expect(scopeEntry(currentSubjectState.get(), SCOPE.actionsBar), "a removed session leaves no turn to reply to").toBeNull();
		expect(conversationState.get().session, "and the next question starts a session").toBeNull();
	});

	it("`gainedSince` returns the number of turns a session gained since this page last read it, and returns 0 once the reader opens it", async () => {
		expect(gainedSince("question-0.9.9", 4), "a page that hasn't opened a session hasn't read its turns").toBe(4);
		read.turns = [aReadBack("0.9.9"), aReadBack("0.9.10", "question-0.9.9")];
		await openConversation("question-0.9.9", "activate");
		expect(gainedSince("question-0.9.9", 2), "a session the reader read doesn't hold a new turn").toBe(0);
		expect(gainedSince("question-0.9.9", 5), "and each turn recorded since that read counts as gained").toBe(3);
	});

	it("doesn't read a session while the conversation is closed, so a report doesn't open a conversation", async () => {
		dispatchConversationEvent({ type: "close" });
		followRunningTurns();
		t.emit(reportOf("start"));
		await batchSettled();
		expect(read.reads).toBe(0);
	});
});

/** The type of the records another instance delivers into a session, which the conversation's `converse` link names as changing it. */
const DELIVERED = "Reply";
/** A write of a record of type `namedGraph`, as actuality's stream reports it. */
const writeOf = (namedGraph: string) =>
	quadObservation(`${namedGraph}.q`, 1, [{ accessLevel: Access.confidential, subject: `${namedGraph}-1`, predicate: "content", object: "a reply", namedGraph, timestamp: 1 }]);
/** A catalog whose model type's `converse` link states that a write of a `Reply` changes its sessions. */
const CHANGED_BY_REPLY = buildConcernCatalog(
	mapDefinitionsToDomains(
		[
			persistedTypeDefinition(MODEL_TYPE, {
				subClassOf: CONVERSATION_MODEL_CLASS,
				links: { [CONVERSATION_LINK]: { ...CONVERSE_LINKS[CONVERSATION_LINK], changedBy: [DELIVERED] } },
			}),
			persistedTypeDefinition(DELIVERED),
		],
		resolveOrigin,
	),
	[],
);

describe("the page follows the writes of the types its conversation's link names as changing its sessions", () => {
	let t: TShuTestHandle;
	beforeEach(() => {
		t = openedOn(CHANGED_BY_REPLY);
	});
	afterEach(() => t.teardown());

	it("reads the session again when actuality reports a write of a type the link names, so this page holds a turn another instance delivers", async () => {
		followRunningTurns();
		await getAvailableSteps();
		await batchSettled();
		const before = read.reads;
		read.turns = [aReadBack("0.1.1"), aReadBack("0.1.2", SESSION)];
		t.emit(writeOf(DELIVERED));
		await vi.waitFor(() => expect(conversationState.get().turns).toHaveLength(2));
		expect(read.reads, "the write caused one read").toBe(before + 1);
	});

	it("doesn't read the session again for a write of a type the link doesn't name", async () => {
		followRunningTurns();
		await getAvailableSteps();
		await batchSettled();
		const before = read.reads;
		t.emit(writeOf(MODEL_TYPE));
		await batchSettled();
		expect(read.reads).toBe(before);
	});
});
