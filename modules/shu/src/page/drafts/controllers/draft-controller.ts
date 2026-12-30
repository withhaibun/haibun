/**
 * DraftController: a view's session of the text it edits (collab-crdt.md). It opens the session over the page's calls, passes on what the page's
 * event stream announces of the text and its draft, and ends the session with the view. The reads of what it hears of take their turn among the page's
 * live reads.
 */
import * as z from "zod";
import type { ReactiveController, ReactiveControllerHost } from "lit";
import { IndividualAddressSchema } from "@haibun/core/lib/domains/references.js";
import { extractQuadsFromEvents } from "@haibun/core/lib/steps/derivations/quad-events.js";
import { catalog } from "../../controllers/catalog-controller.js";
import { hasEventStream, subscribeBatchedEvents } from "../../controllers/event-stream-controller.js";
import { followCall, recordOnSite, rowsOnSite } from "../../controllers/read-controller.js";
import { idOf } from "../../controllers/record-controller.js";
import { pageLiveReads } from "../../root.js";
import { heardOf } from "../derivations/heard-changes.js";
import { isSameText, type TDraftedText } from "../domains/draft-session.js";
import { DraftRecords, type TDraftCalls, type TForksText } from "../pipelines/draft-records.js";
import { DraftSession } from "../pipelines/draft-session.js";
import { draftPorts } from "../root.js";

/** Returns the page's calls that read and write the draft of `text`, whose field is of the media type `mediaType`. */
const pageCalls = (mediaType: string): TDraftCalls => ({
	record: recordOnSite,
	rows: (query) => rowsOnSite(query, z.record(z.string(), z.unknown())),
	write: async (link) => (await followCall(link, "draft: write a record of a text's draft", IndividualAddressSchema)).id,
	offered: (label, id, rel) => catalog().type(label)?.callOf(id, rel),
	mediaType,
	idOf,
});

/** The message for a field that holds no text a person edits. */
export const notATextRefusal = ({ record, field }: TDraftedText): string => `the ${field} of a ${record.label} isn't a content field its type declares, so it has no text to edit`;

export class DraftController implements ReactiveController {
	#session: DraftSession | undefined;
	#text: TDraftedText | undefined;
	#stops: (() => void)[] = [];

	constructor(private readonly host: ReactiveControllerHost) {
		host.addController(this);
	}

	/** The open session, or undefined where the view edits no text. */
	get session(): DraftSession | undefined {
		return this.#session;
	}

	/** Whether the open session edits `text`. */
	edits(text: TDraftedText): boolean {
		return this.#text !== undefined && isSameText(this.#text, text);
	}

	/** Opens the draft of `text`, and ends the session of any other. `forks` makes the new record where saving an edit of the text's record forks it. */
	open(text: TDraftedText, forks?: TForksText): DraftSession {
		this.close();
		const mediaType = catalog().type(text.record.label)?.mediaOf(text.field);
		if (mediaType === undefined) throw new Error(notATextRefusal(text));
		const session = new DraftSession({ records: new DraftRecords(pageCalls(mediaType), text, forks), ...draftPorts(text) });
		this.#session = session;
		this.#text = text;
		const update = () => this.host.requestUpdate();
		this.#stops = [session.view.subscribe(update), session.document.subscribe(update), ...(hasEventStream() ? [this.#follow(session, text.body)] : [])];
		void session.open();
		update();
		return session;
	}

	/** Ends the session, which first sends what the person typed. */
	close(): void {
		for (const stop of this.#stops) stop();
		this.#stops = [];
		this.#session?.end();
		this.#session = undefined;
		this.#text = undefined;
	}

	hostDisconnected(): void {
		this.close();
	}

	/** Passes on what the page's events announce of the text of `body`. Returns the call that stops it. */
	#follow(session: DraftSession, body: string): () => void {
		const heard = new Set<string>();
		const live = pageLiveReads();
		const readHeard = async () => {
			const ids = [...heard];
			heard.clear();
			await session.heard(ids);
		};
		const readAgain = () => session.again();
		const stop = subscribeBatchedEvents({
			onBatch: (events) => {
				const { updates, rewritten } = heardOf(extractQuadsFromEvents(events), body);
				for (const id of updates) heard.add(id);
				if (updates.length > 0) live.again(readHeard);
				if (rewritten) live.again(readAgain);
			},
			onReconnect: () => void session.again(),
		});
		return () => {
			stop();
			live.withdraw(readHeard);
			live.withdraw(readAgain);
		};
	}
}
