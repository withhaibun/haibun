/**
 * A conversation's sessions. Opening a session reads its turns back, and closing it leaves the next question to start a
 * session. Following actuality's reports reads the open session again when a turn's step starts or ends, which is how a
 * page holds a turn that a reader sends on another page, and when a record of a type that changes the conversation's sessions
 * is written, which is how a page holds a turn written beside the conversation's steps. Following the conversation activates each record of the page's
 * turn in the actions bar's scope, and writes the session to the page's route.
 */
import { NOTE_LABEL } from "@haibun/core/lib/domains/resources.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { CONVERSATION_DOMAIN, SESSION_PARAM } from "@haibun/core/lib/conversation/domains/conversation-names.js";
import { SessionListSchema, SessionReadSchema, type TSessionList, type TSessionTurn } from "@haibun/core/lib/conversation/domains/conversation.js";
import { type TContextPattern } from "@haibun/core/lib/conversation/domains/context-patterns.js";
import type { TEvent } from "../../ports.js";
import { reads } from "../../domains/links.js";
import { SCOPE, recordOf, type TEntry, type TRecord } from "../../domains/current-subject.js";
import type { TConversationState } from "../domains/conversation.js";
import { asksIn } from "../machines/conversation.js";
import { unheldRecordOf } from "../../domains/refusal.js";
import type { TConversationScope } from "../ports.js";
import { EVENT_KIND, EVENT_TYPE } from "@haibun/core/lib/domains/protocol.js";
import { extractQuadsFromEvents } from "@haibun/core/lib/steps/derivations/quad-events.js";

/** The sessions a conversation lists. */
export type TListedSessions = Pick<TSessionList, "sessions">;

/** The sessions of the page's conversation, over what the page reads and writes of it. */
export class ConversationSessions {
	/** What stops the read that opens the conversation, undefined while none does. */
	#opening: AbortController | undefined;

	constructor(private readonly scope: TConversationScope) {}

	/** What stops the read that opens the conversation, by which a view states the loads of it. */
	get opening(): AbortSignal | undefined {
		return this.#opening?.signal;
	}

	/** Stops the read that opens the conversation, and returns what stops the one that replaces it. */
	#reopens(next?: AbortController): AbortSignal | undefined {
		this.#opening?.abort();
		this.#opening = next;
		return next?.signal;
	}

	/** How many turns a session gained since this page last read it, by the turns the page read of each session. */
	gainedSince(session: string, turns: number): number {
		const held = this.scope.sessionsRead.get()[session];
		return Math.max(0, held === undefined ? turns : turns - held);
	}

	/** Reads the sessions the page's conversation lists, the newest first, or none where the conversation declares no step that lists them. A response that doesn't
	 *  carry a list is a failed read: the schema states what came back instead. */
	async list(signal: AbortSignal): Promise<TListedSessions> {
		await this.scope.readSteps();
		const list = this.scope.chosen()?.steps.sessions;
		return list === undefined ? { sessions: [] } : await this.scope.conduit().follow(reads(list.method), "conversation: list the sessions", SessionListSchema, signal);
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
	async open(session: string, answer: "activate" | "update"): Promise<void> {
		const signal = this.#reopens(new AbortController());
		this.scope.conversation.dispatch({ type: "open", session });
		this.scope.subject({ type: "clear", scope: SCOPE.actionsBar });
		try {
			const turns = await this.readSession(session, signal);
			this.readTurnsOf(session, turns.length);
			const before = this.scope.conversation.state.get();
			const latest = this.latestEntry(this.scope.conversation.dispatch({ type: "read", session, turns }));
			if (before.status !== "opening" || before.session !== session || !latest) return;
			this.scope.subject({ type: answer, scope: SCOPE.actionsBar, entry: latest });
		} catch (err) {
			if (signal?.aborted) return;
			this.scope.conversation.dispatch({ type: "failed", session });
			this.scope.report(`the conversation ${session} was not read back: ${errorDetail(err)}`);
		}
	}

	/** Closes the conversation, so the next question starts a session. Clears the actions bar's scope. */
	close(): void {
		this.#reopens();
		this.scope.conversation.dispatch({ type: "close" });
		this.scope.subject({ type: "clear", scope: SCOPE.actionsBar });
	}

	/** Calls `onReport` when actuality's stream reports a turn's step starting or ending, when it reports a write of a record of a
	 *  type the conversation's `changedBy` names, and when the stream reconnects. Any page can send the turn, and a page that didn't
	 *  send it reads a session's new turns this way. A record that another instance delivers is written beside the conversation's
	 *  steps, so its write is the one report of it. A report names the step that sends a turn and the type of a written record,
	 *  which the page reads from actuality's steps, so a report that arrives before that read can't be recognized, and `onReport`
	 *  is called once the read returns (TX21). A page without an event stream doesn't receive reports. Returns a function that
	 *  stops following. */
	followReportedTurns(onReport: () => void): () => void {
		if (!this.scope.streams()) return () => undefined;
		this.scope.readSteps().then(onReport, (err: unknown) => this.scope.report(`actuality's steps were not read, so its turns are not followed: ${errorDetail(err)}`));
		const reportsATurn = (event: TEvent): boolean => {
			const chosen = this.scope.chosen();
			if (chosen === undefined) return false;
			if (event.kind === EVENT_KIND.lifecycle) return event.type === EVENT_TYPE.step && event.actionName === chosen.steps.ask.stepName;
			return extractQuadsFromEvents([event]).some(({ namedGraph }) => chosen.changedBy.includes(namedGraph));
		};
		return this.scope.batched({ filter: reportsATurn, onBatch: onReport, onReconnect: onReport });
	}

	/** Reads the open conversation's session again on each report of a turn, in its turn among the page's live reads. A report that arrives while
	 *  the conversation opens causes a read once it opens, since the open's read may have read the session before the turn the report names
	 *  reached its record (TX21). Returns a function that stops following. */
	followRunningTurns(): () => void {
		let reportedAsItOpened = false;
		const readAgain = async (): Promise<void> => {
			const { status, session } = this.scope.conversation.state.get();
			if (status !== "open" || session === null) return;
			try {
				const read = await this.readSession(session);
				const now = this.scope.conversation.state.get();
				if (now.status !== "open" || now.session !== session) return;
				this.readTurnsOf(session, read.length);
				this.scope.conversation.dispatch({ type: "read", session, turns: read });
			} catch (err) {
				this.scope.report(`the conversation ${session} was not read again: ${errorDetail(err)}`);
			}
		};
		const stopOpening = this.scope.conversation.follow(({ before, after }) => {
			if (before.status !== "opening" || after.status !== "open" || !reportedAsItOpened) return;
			reportedAsItOpened = false;
			this.scope.live().again(readAgain);
		});
		const stopReports = this.followReportedTurns(() => {
			if (this.scope.conversation.state.get().status === "opening") reportedAsItOpened = true;
			else this.scope.live().again(readAgain);
		});
		return () => {
			stopOpening();
			stopReports();
			this.scope.live().withdraw(readAgain);
		};
	}

	/** Follows each move so the actions bar's scope holds the conversation's newest record. It activates each note and
	 *  each call of a step the page's turn records in the open conversation, not the requests to its model, and the newest note of another page's turn once a read
	 *  returns it. A turn refused for a record the instance doesn't hold drops that record from every scope, so the next question doesn't name it. It writes the
	 *  session to the page's route. A turn's records don't activate a conversation that is still
	 *  opening, since the read that opens it activates its latest turn. Returns a function that stops following. */
	follow(): () => void {
		return this.scope.conversation.follow(({ event, before, after }) => {
			const { asked } = after;
			const reached =
				event.type === "recorded"
					? event.record
					: event.type === "called"
						? event.calls.flatMap((call) => (call.request === undefined ? [recordOf(call.record)] : [])).at(-1)
						: undefined;
			if (reached && asked?.askId && asked !== before.asked && asksIn(after))
				this.scope.subject({ type: "activate", scope: SCOPE.actionsBar, entry: this.entryIn(reached, asked.askId, asked.bundle) });
			if (event.type === "read" && before.status === "open" && before.session === after.session) {
				const [was, now] = [this.latestEntry(before), this.latestEntry(after)];
				if (now && now.turn !== asked?.askId && now.record?.id !== was?.record?.id) this.scope.subject({ type: "activate", scope: SCOPE.actionsBar, entry: now });
			}
			const unheld = event.type === "erred" ? unheldRecordOf(event.refusal) : undefined;
			if (unheld !== undefined) this.scope.forget(unheld);
			// A removed Note leaves the turns the page still holds, and the next question replies to the newest of them, or to none where none remains.
			if (unheld?.label === NOTE_LABEL) {
				const newest = this.latestEntry({ ...after, turns: after.turns.filter((turn) => turn.askId !== null) });
				this.scope.subject(newest ? { type: "update", scope: SCOPE.actionsBar, entry: newest } : { type: "clear", scope: SCOPE.actionsBar });
			}
			if (after.session !== before.session) this.scope.address(after.session);
		});
	}

	/** Records that this page has read a session's turns. */
	private readTurnsOf(session: string, turns: number): void {
		const read = this.scope.sessionsRead.get();
		if (read[session] === turns) return;
		this.scope.sessionsRead.set({ ...read, [session]: turns });
	}

	/** Reads a session's turns back through the step that returns a session. */
	private async readSession(session: string, signal?: AbortSignal): Promise<TSessionTurn[]> {
		await this.scope.readSteps();
		const read = this.scope.chosen()?.steps.session;
		if (read === undefined) throw new Error(`the conversation's session can't be read back because actuality declares no step that returns ${CONVERSATION_DOMAIN.SESSION}`);
		return (await this.scope.conduit().follow(reads(read.method, { [SESSION_PARAM]: session }), "conversation: read a session back", SessionReadSchema, signal)).turns;
	}

	/** The actions bar's entry for a record of the turn `askId` names. Its bundle holds the patterns the turn's question references. */
	private entryIn(record: TRecord, askId: string, patterns: TContextPattern[]): TEntry {
		return { record, turn: askId, bundle: { patterns, accessLevel: this.scope.readLevel() } };
	}

	/** The entry for the newest record of a conversation's latest turn: its response where it has one, else its question. */
	private latestEntry(conversation: TConversationState): TEntry | null {
		const latest = conversation.turns.at(-1);
		if (!latest?.askId) return null;
		return this.entryIn({ id: latest.sayId === undefined ? latest.askId : latest.sayId, label: NOTE_LABEL }, latest.askId, latest.bundle);
	}
}
