import type { ReactiveController, ReactiveControllerHost } from "lit";
import { instructed } from "@haibun/core/lib/domains/refusal-terms.js";
import { extractQuadsFromEvents } from "@haibun/core/lib/steps/derivations/quad-events.js";
import type { AccessQueryLevel } from "@haibun/core/lib/domains/access-levels.js";
import { LEVEL_ALONE, SelectionController } from "./selection-controller.js";
import { appAccessLevel } from "./view-query-controller.js";
import * as OpenRecord from "../pipelines/open-record.js";
import type { TWritten } from "../pipelines/call-step.js";
import { unreadView, type TAnnotationDraft, type TEntityView } from "../domains/entity.js";
import { LOAD_STATUS } from "../domains/load.js";
import { hasEventStream, pageLiveReads, pageRecords } from "../root.js";
import { callStep, recordReadAt } from "./read-controller.js";
import { subscribeBatchedEvents } from "./event-stream-controller.js";
import { isOffline } from "./hydration-controller.js";
import { reportToRun } from "./client-log-controller.js";
import { cachedGraph } from "../client-cache/controllers/device-controller.js";
import { catalog, incomingRelationsOf } from "./catalog-controller.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";

/** What an open of a record reads: the page's records, its reads and calls, its stream of observed quads, its live reads, and its report. */
const scope = (): OpenRecord.TOpenScope => ({
	store: pageRecords(),
	offline: isOffline(),
	subscribe: hasEventStream() ? ({ onQuads, onReconnect }) => subscribeBatchedEvents({ onBatch: (events) => onQuads(extractQuadsFromEvents(events)), onReconnect }) : undefined,
	live: pageLiveReads(),
	readAt: recordReadAt,
	annotations: {
		call: callStep,
		quads: (pattern) => cachedGraph().query(pattern),
		declaresRelation: (label, rel) => {
			const concern = catalog().type(label)?.declared;
			return concern !== undefined && Object.values(concern.edges).some((edge) => edge.rel === rel);
		},
		properties: (label) => catalog().type(label)?.properties,
	},
	lists: ({ objectType, namedGraph, predicate }) => incomingRelationsOf(objectType).some(({ from, edge }) => from === namedGraph && edge === predicate),
	report: (message) => reportToRun("warn", "open-record", message),
});

/** Opens a record and its notes, and resolves once both are read. */
export const openRecord = (label: string, id: string, accessLevel: AccessQueryLevel): Promise<void> => OpenRecord.openRecord(scope(), label, id, accessLevel);

/** Reads a held record's notes again. */
export const refreshAnnotations = (label: string, id: string): Promise<void> => OpenRecord.refreshAnnotations(scope(), label, id);

/** Writes a note anchored in a passage of the record `label` `id`, then reads that record's notes again, so the note shows wherever
 *  the record's text shows. Every view that shows a record's text writes its note through here, as a column's offers do. */
export const annotatePassage = (label: string, id: string, draft: TAnnotationDraft): Promise<TWritten> => OpenRecord.annotateRecord(scope(), label, id, draft);

/** Returns a record's view, or a loading view until the record first opens. */
export const recordView = (label: string, id: string): TEntityView => OpenRecord.recordView(pageRecords(), label, id);

/** Adds a view that follows the record it shows, and returns its removal. */
export const followRecord = (follower: OpenRecord.TRecordFollower): (() => void) => OpenRecord.followRecord(pageRecords(), follower);

/**
 * EntityController: a view's handle to one record (`page/pipelines/open-record.ts`): the record, the notes anchored in it,
 * and how the page read it. A view holds one and calls `open(label, id)`. The page holds each record, reads it on each open, at the level its
 * reader views the page at, and keeps it current, for every view of it, so the controller passes the record's view to its host on the open, on an
 * observed change, and on a new note, by one path. It opens the record again where the reader chooses another level.
 */
export class EntityController implements ReactiveController {
	view: TEntityView;
	private readonly host: ReactiveControllerHost;
	private readonly onChange: (view: TEntityView) => void;
	/** The record the controller opened, undefined before the first open and once released. */
	#opened: TRecordName | undefined;
	private unsubscribe: (() => void) | null = null;
	readonly #level = new SelectionController(() => {
		if (this.#opened !== undefined) void this.open(this.#opened.label, this.#opened.id);
	}, LEVEL_ALONE);

	constructor(host: ReactiveControllerHost, onChange: (view: TEntityView) => void) {
		this.host = host;
		this.onChange = onChange;
		this.view = unreadView(LOAD_STATUS.PENDING);
		host.addController(this);
	}

	hostConnected(): void {
		this.unsubscribe = followRecord({ shows: () => this.#opened, changed: () => this.sync() });
		this.#level.connect();
	}

	hostDisconnected(): void {
		this.#level.disconnect();
		this.unsubscribe?.();
		this.unsubscribe = null;
	}

	/** Opens a record at the page's access level: shows the copy the page holds at once, then reads the record and its notes. Resolves once both
	 *  are read, so a caller can await the whole view. */
	async open(label: string, id: string): Promise<void> {
		const opened = { label, id };
		this.#opened = opened;
		this.sync();
		this.#level.began();
		await openRecord(label, id, appAccessLevel());
		if (this.#opened === opened) this.sync();
	}

	/** Reads the open record's notes again, after a note is written here, before the stream reports it. */
	refreshAnnotations(): void {
		if (this.#opened !== undefined) void refreshAnnotations(this.#opened.label, this.#opened.id);
	}

	/** Writes a note anchored in a passage of the open record, then reads its notes again so the note shows anchored. */
	annotate(draft: TAnnotationDraft): Promise<TWritten> {
		if (this.#opened === undefined)
			return Promise.resolve({ ok: false as const, refusal: { error: "a record isn't open to annotate", remedy: instructed("open the record, and select the passage again") } });
		return annotatePassage(this.#opened.label, this.#opened.id, draft);
	}

	/** Stops following the open record. A host that shows a step's products in place of a record then keeps them, where a
	 *  change to the record it last opened would otherwise replace them. */
	release(): void {
		this.#opened = undefined;
		this.view = unreadView(LOAD_STATUS.PENDING);
		this.#level.forget();
	}

	private sync(): void {
		if (this.#opened === undefined) return;
		this.view = recordView(this.#opened.label, this.#opened.id);
		this.onChange(this.view);
		this.host.requestUpdate();
	}
}
