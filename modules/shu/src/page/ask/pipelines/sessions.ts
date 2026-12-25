/**
 * A conversation's sessions. Opening a session reads its turns back, and closing it leaves the next question to start a
 * session. Following actuality's reports reads the open session again when a turn's step starts or ends, which is how a
 * page holds a turn that a reader sends on another page, and when a record of a type that changes the conversation's sessions
 * is written, which is how a page holds a turn written beside the conversation's steps. Following the conversation activates each record of the page's
 * turn in the actions bar's scope, and writes the session to the page's route.
 */
import { NOTE_LABEL } from "@haibun/core/lib/domains/resources.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { CONVERSATION_DOMAIN, FILE_PARAM, SESSION_PARAM } from "@haibun/core/lib/conversation/domains/conversation-names.js";
import { SessionListSchema, SessionReadSchema, type TSessionTurn } from "@haibun/core/lib/conversation/domains/conversation.js";
import { IndividualAddressSchema, type TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { type TContextPattern } from "@haibun/core/lib/conversation/domains/context-patterns.js";
import type { TEvent } from "../../ports.js";
import { acts, reads } from "../../domains/links.js";
import type { TListedSession } from "../derivations/session-label.js";
import { SCOPE, recordOf, type TEntry, type TRecord } from "../../domains/current-subject.js";
import type { TConversationState } from "../domains/conversation.js";
import { asksIn } from "../machines/conversation.js";
import type { TConversationScope } from "../ports.js";
import { EVENT_KIND, EVENT_TYPE } from "@haibun/core/lib/domains/protocol.js";
import { extractQuadsFromEvents } from "@haibun/core/lib/steps/derivations/quad-events.js";

/** How many turns a session gained since this page last read it, by the turns the page read of each session. */
export function gainedSince(read: Readonly<Record<string, number>>, session: string, turns: number): number {
	const held = read[session];
	return Math.max(0, held === undefined ? turns : turns - held);
}

/** Records that this page has read a session's turns. */
function readTurnsOf(scope: TConversationScope, session: string, turns: number): void {
	const read = scope.sessionsRead.get();
	if (read[session] === turns) return;
	scope.sessionsRead.set({ ...read, [session]: turns });
}

/** Reads a session's turns back through the step that returns a session. */
async function readSession(scope: TConversationScope, session: string): Promise<TSessionTurn[]> {
	await scope.readSteps();
	const read = scope.chosen()?.steps.session;
	if (read === undefined) throw new Error(`the conversation's session can't be read back because actuality declares no step that returns ${CONVERSATION_DOMAIN.SESSION}`);
	return (await scope.conduit().follow(reads(read.method, { [SESSION_PARAM]: session }), "conversation: read a session back", SessionReadSchema)).turns;
}

/** Reads the sessions the page's conversation lists, the newest first, or none where the conversation declares no step that lists them. A response that doesn't
 *  carry a list is a failed read: the schema states what came back instead. */
export async function listSessions(scope: TConversationScope, signal: AbortSignal): Promise<TListedSession[]> {
	await scope.readSteps();
	const list = scope.chosen()?.steps.sessions;
	return list === undefined ? [] : (await scope.conduit().follow(reads(list.method), "conversation: list the sessions", SessionListSchema, signal)).sessions;
}

/** Keeps a file the reader adds to a question as a record of actuality's, which the question then names, and returns the record's address. */
export async function keepFile(scope: TConversationScope, name: string, content: string): Promise<TIndividualAddress> {
	const keep = scope.chosen()?.steps.file;
	if (keep === undefined) throw new Error(`the file can't be added to the question because actuality declares no step that returns ${CONVERSATION_DOMAIN.FILE}`);
	const params = { [FILE_PARAM.file]: content, [FILE_PARAM.name]: name };
	return await scope.conduit().follow(acts(keep.method, params), "conversation: keep the question's file", IndividualAddressSchema);
}

/**
 * Opens the conversation on a session and reads its turns back. The actions bar's scope doesn't hold a turn while the
 * session is read. The event type that `answer` names is then raised on the scope with an entry for the latest turn.
 * The entry holds that turn's response record, else its question record. `answer` is `update` for a page that opens the
 * conversation its address names. It is `activate` for a reader who selected the session. Only the read that opened
 * the conversation raises the event. A read that returns after the reader closed the conversation or opened another
 * session doesn't change the scope, nor does a read that returns after another read opened the conversation: the
 * reader's later selection stays. A read that fails closes the conversation and is reported to actuality.
 */
export async function openConversation(scope: TConversationScope, session: string, answer: "activate" | "update"): Promise<void> {
	scope.conversation.dispatch({ type: "open", session });
	scope.subject({ type: "clear", scope: SCOPE.actionsBar });
	try {
		const turns = await readSession(scope, session);
		readTurnsOf(scope, session, turns.length);
		const before = scope.conversation.state.get();
		const latest = latestEntry(scope, scope.conversation.dispatch({ type: "read", session, turns }));
		if (before.status !== "opening" || before.session !== session || !latest) return;
		scope.subject({ type: answer, scope: SCOPE.actionsBar, entry: latest });
	} catch (err) {
		scope.conversation.dispatch({ type: "failed", session });
		scope.report(`the conversation ${session} was not read back: ${errorDetail(err)}`);
	}
}

/** Closes the conversation, so the next question starts a session. Clears the actions bar's scope. */
export function closeConversation(scope: TConversationScope): void {
	scope.conversation.dispatch({ type: "close" });
	scope.subject({ type: "clear", scope: SCOPE.actionsBar });
}

/** Calls `onReport` when actuality's stream reports a turn's step starting or ending, when it reports a write of a record of a
 *  type the conversation's `changedBy` names, and when the stream reconnects. Any page can send the turn, and a page that didn't
 *  send it reads a session's new turns this way. A record that another instance delivers is written beside the conversation's
 *  steps, so its write is the one report of it. A report names the step that sends a turn and the type of a written record,
 *  which the page reads from actuality's steps, so a report that arrives before that read can't be recognized, and `onReport`
 *  is called once the read returns (TX21). A page without an event stream doesn't receive reports. Returns a function that
 *  stops following. */
export function followReportedTurns(scope: TConversationScope, onReport: () => void): () => void {
	if (!scope.streams()) return () => undefined;
	scope.readSteps().then(onReport, (err: unknown) => scope.report(`actuality's steps were not read, so its turns are not followed: ${errorDetail(err)}`));
	const reportsATurn = (event: TEvent): boolean => {
		const chosen = scope.chosen();
		if (chosen === undefined) return false;
		if (event.kind === EVENT_KIND.lifecycle) return event.type === EVENT_TYPE.step && event.actionName === chosen.steps.ask.stepName;
		return extractQuadsFromEvents([event]).some(({ namedGraph }) => chosen.changedBy.includes(namedGraph));
	};
	return scope.batched({ filter: reportsATurn, onBatch: onReport, onReconnect: onReport });
}

/** Reads the open conversation's session again on each report of a turn, in its turn among the page's live reads. A report that arrives while
 *  the conversation opens causes a read once it opens, since the open's read may have read the session before the turn the report names
 *  reached its record (TX21). Returns a function that stops following. */
export function followRunningTurns(scope: TConversationScope): () => void {
	let reportedAsItOpened = false;
	const readAgain = async (): Promise<void> => {
		const { status, session } = scope.conversation.state.get();
		if (status !== "open" || session === null) return;
		try {
			const read = await readSession(scope, session);
			const now = scope.conversation.state.get();
			if (now.status !== "open" || now.session !== session) return;
			readTurnsOf(scope, session, read.length);
			scope.conversation.dispatch({ type: "read", session, turns: read });
		} catch (err) {
			scope.report(`the conversation ${session} was not read again: ${errorDetail(err)}`);
		}
	};
	const stopOpening = scope.conversation.follow(({ before, after }) => {
		if (before.status !== "opening" || after.status !== "open" || !reportedAsItOpened) return;
		reportedAsItOpened = false;
		scope.live().again(readAgain);
	});
	const stopReports = followReportedTurns(scope, () => {
		if (scope.conversation.state.get().status === "opening") reportedAsItOpened = true;
		else scope.live().again(readAgain);
	});
	return () => {
		stopOpening();
		stopReports();
		scope.live().withdraw(readAgain);
	};
}

/** The actions bar's entry for a record of the turn `askId` names. Its bundle holds the patterns the turn's question references. */
const entryIn = (scope: TConversationScope, record: TRecord, askId: string, patterns: TContextPattern[]): TEntry => ({
	record,
	turn: askId,
	bundle: { patterns, accessLevel: scope.readLevel() },
});

/** The entry for the newest record of a conversation's latest turn: its response where it has one, else its question. */
function latestEntry(scope: TConversationScope, conversation: TConversationState): TEntry | null {
	const latest = conversation.turns.at(-1);
	if (!latest?.askId) return null;
	return entryIn(scope, { id: latest.sayId === undefined ? latest.askId : latest.sayId, label: NOTE_LABEL }, latest.askId, latest.bundle);
}

/** Follows each move so the actions bar's scope holds the conversation's newest record. It activates each note and
 *  each call the page's turn records in the open conversation, and the newest note of another page's turn once a read
 *  returns it. It writes the session to the page's route. A turn's records don't activate a conversation that is still
 *  opening, since the read that opens it activates its latest turn. Returns a function that stops following. */
export function followConversation(scope: TConversationScope): () => void {
	return scope.conversation.follow(({ event, before, after }) => {
		const { asked } = after;
		const reached = event.type === "recorded" ? event.record : event.type === "called" ? event.calls.map((call) => recordOf(call.record)).at(-1) : undefined;
		if (reached && asked?.askId && asked !== before.asked && asksIn(after))
			scope.subject({ type: "activate", scope: SCOPE.actionsBar, entry: entryIn(scope, reached, asked.askId, asked.bundle) });
		if (event.type === "read" && before.status === "open" && before.session === after.session) {
			const [was, now] = [latestEntry(scope, before), latestEntry(scope, after)];
			if (now && now.turn !== asked?.askId && now.record?.id !== was?.record?.id) scope.subject({ type: "activate", scope: SCOPE.actionsBar, entry: now });
		}
		if (after.session !== before.session) scope.address(after.session);
	});
}
