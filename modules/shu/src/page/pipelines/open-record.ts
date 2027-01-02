/**
 * The records the page shows (`page/domains/entity.ts`), each kept current: a record opens from the copy the page holds and
 * reads through the site on each open, and its notes read by the same provenance. An observed quad updates a field of a
 * held record in place, an observed edge of a record a view shows, an edge that reaches it from a record it lists, an invalidation of it, and a
 * write of a stale one read the record again, and a note anchored in it from any page reads its notes again. The stream opening again after a break reads each record a
 * view shows, since the page didn't observe the writes between. Each read again takes its turn among the page's live reads
 * (`page/adapters/live-reads.ts`). A record no view shows is read again as it next opens, and the page holds a bounded number of them.
 */
import * as z from "zod";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { LinkRelations, SPECIFIC_RESOURCE_LABEL, type AccessQueryLevel } from "@haibun/core/lib/domains/resources.js";
import { INVALIDATION_EDGE } from "@haibun/core/lib/records/domains/invalidation.js";
import { bodiesOfRecord } from "@haibun/core/lib/records/derivations/bodies.js";
import { subjectKey, type TQuad } from "@haibun/core/lib/quad-types.js";
import { recordKey } from "@haibun/core/lib/records/domains/unit.js";
import type { TIndividualWithEdges } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import { selectsLevel } from "../derivations/access.js";
import { endsFeature, mayArrive, referenceCauseOf, unheldTargets } from "../derivations/reference.js";
import { ANNOTATES_A_PASSAGE, unreadView, type TAnnotationDraft, type TEntityView } from "../domains/entity.js";
import { LOAD_STATUS } from "../domains/load.js";
import { annotationsHeld, annotationsOnSite, type TAnnotationScope } from "./annotations.js";
import type { TCallOutcome, TWritten } from "./call-step.js";
import type { TLiveRead, TLiveReads } from "../ports.js";

/** A held record: its view, the level it was read at, the newest read of the record while it is under way, whether the record changed during that
 *  read, a count of the reads of its notes started, and the live reads of the record and of its notes. Only the newest read of each writes its
 *  result. */
type TEntry = {
	label: string;
	id: string;
	accessLevel: AccessQueryLevel;
	view: TEntityView;
	reading: Promise<void> | undefined;
	changed: boolean;
	annotationSeq: number;
	readAgain: TLiveRead;
	readNotesAgain: TLiveRead;
};

/** The Bodies a held record's notes are anchored in: the Bodies the record holds, or the record where it is a Body. */
const anchorSourcesOf = ({ label, id, view }: TEntry): Set<string> =>
	new Set(view.entity === undefined ? [id] : bodiesOfRecord(label, { ...view.entity.vertex, id }).map((body) => body.id));
/** A view that follows the record it shows: the record it shows now, or undefined where it shows none, and what a change of it calls. */
export type TRecordFollower = { shows: () => { label: string; id: string } | undefined; changed: () => void };

/** The most records the page holds that no view shows, so a session that opens many records holds the latest of them. */
export const MOST_UNSHOWN = 50;

/** The records the page holds, the views that follow them, and the subscription to observed quads, which the first open
 *  installs where the page has an event stream. */
export type TRecordStore = { entries: Map<string, TEntry>; followers: Set<TRecordFollower>; unsubscribe: (() => void) | undefined };

/** An observed edge, which names the type of the record it reaches. */
export type TReachingEdge = TQuad & { objectType: string };
const isReaching = (quad: TQuad): quad is TReachingEdge => quad.objectType !== undefined && quad.objectType !== "";

/** What an open reads: the store, whether the page carries a record of actuality, the subscription to observed quads where
 *  the page has an event stream, with the stream opening again after a break, the page's live reads, the read of a record, the reads of notes, and
 *  a diagnostic report. */
export type TOpenScope = {
	store: TRecordStore;
	offline: boolean;
	subscribe: ((follow: { onQuads: (quads: TQuad[]) => void; onReconnect: () => void }) => () => void) | undefined;
	live: TLiveReads;
	readAt: (label: string, id: string, accessLevel: AccessQueryLevel, signal?: AbortSignal) => Promise<TCallOutcome<TIndividualWithEdges>>;
	annotations: TAnnotationScope;
	/** Whether the record an edge reaches lists the record the edge is of. A record a read writes about itself isn't listed, so a read doesn't cause the next one. */
	lists: (edge: TReachingEdge) => boolean;
	report: (message: string) => void;
};

/** Whether a view shows the record of `entry`. */
const isShown = (store: TRecordStore, entry: TEntry): boolean =>
	[...store.followers].some(({ shows }) => {
		const shown = shows();
		return shown !== undefined && shown.label === entry.label && shown.id === entry.id;
	});

/** Removes the records opened first of those that no view shows and no read is under way for, past the most the page holds. */
function dropUnshown(store: TRecordStore): void {
	const unshown = [...store.entries].filter(([, entry]) => entry.reading === undefined && !isShown(store, entry));
	for (const [key] of unshown.slice(0, Math.max(0, unshown.length - MOST_UNSHOWN))) store.entries.delete(key);
}

/** Returns the entry of a record the page opens at `accessLevel`. A later read of the record reads at that level. A live read is made where a view
 *  still shows the record in its turn. */
function entryOf(scope: TOpenScope, label: string, id: string, accessLevel: AccessQueryLevel): TEntry {
	const { store } = scope;
	const key = recordKey({ label, id });
	const held = store.entries.get(key);
	if (held !== undefined) {
		held.accessLevel = accessLevel;
		return held;
	}
	const whereShown =
		(read: () => Promise<void>): TLiveRead =>
		async () => {
			if (isShown(store, entry)) await read();
		};
	const entry: TEntry = {
		label,
		id,
		accessLevel,
		view: unreadView(LOAD_STATUS.PENDING),
		reading: undefined,
		changed: false,
		annotationSeq: 0,
		readAgain: whereShown(() => readRecordInto(scope, entry)),
		readNotesAgain: whereShown(() => refreshAnnotations(scope, label, id)),
	};
	dropUnshown(store);
	store.entries.set(key, entry);
	return entry;
}

/** Calls each view that shows the record of `entry`, which changed. A failing view is reported, and the rest still run. */
function notify(scope: TOpenScope, { label, id }: TEntry): void {
	for (const { shows, changed } of scope.store.followers) {
		try {
			const shown = shows();
			if (shown !== undefined && shown.label === label && shown.id === id) changed();
		} catch (err) {
			scope.report(`a view of ${label}:${id} failed: ${errorDetail(err)}`);
		}
	}
}

/** Whether the read of a held record states it stale. */
const readsStale = ({ view }: TEntry): boolean => view.entity !== undefined && "invalidation" in view.entity.stale && view.entity.stale.invalidation !== null;

/** Whether the read of a record states a reference, the record itself or a prerequisite of it, that a later step of a running feature may write. */
function awaitsStep({ view: { refusal, entity } }: TEntry): boolean {
	const itself = referenceCauseOf(refusal);
	const tasks = entity !== undefined && "tasks" in entity.taskStates ? entity.taskStates.tasks : [];
	return [...(itself === undefined ? [] : [itself]), ...tasks.flatMap(({ unresolved }) => unresolved)].some(mayArrive);
}

/** Applies observed quads. A field quad updates the held copy in place, without a read, apart from a record read as stale, which its
 *  write states current, a record whose read is under way, which may state the field as it was before, and a record that moved to a level its read
 *  doesn't return, so each is read again. An invalidation's edge to a held record states that record stale, so it is read again too, and so is a record
 *  that lists the record an edge to it is of, as a collection lists its groups and its summary. A record
 *  whose read was refused is read again as it is written, and one that awaits a step of a running feature as a feature ends. An edge quad of a record the page
 *  holds or reads changes what the record links, as its bodies, so the record is read again: a read that started before the
 *  edge was written doesn't hold it. A record a view shows that names a written record as a reference is read again too, so its link to that record
 *  resolves. An `oa:hasSource` quad whose object is a Body of a held record, and an edge to a passage
 *  a held record's notes are anchored in, which another record now links, read that record's notes again. */
function onQuads(scope: TOpenScope, quads: TQuad[]): void {
	const touched = new Set<TEntry>();
	const restructured = new Set<TEntry>();
	const reanchored = new Set<string>();
	const linkedPassages = new Set<string>();
	for (const q of quads) {
		if (q.predicate === LinkRelations.HAS_SOURCE.rel && typeof q.object === "string") {
			reanchored.add(q.object);
			continue;
		}
		if (q.objectType === SPECIFIC_RESOURCE_LABEL) linkedPassages.add(String(q.object));
		const entry = scope.store.entries.get(subjectKey(q));
		if (isReaching(q)) {
			const reached = scope.store.entries.get(recordKey({ label: q.objectType, id: String(q.object) }));
			if (reached && (q.predicate === INVALIDATION_EDGE.invalidated || scope.lists(q))) restructured.add(reached);
			if (entry) restructured.add(entry);
			continue;
		}
		if (entry === undefined) continue;
		const { entity, readAt, refusal } = entry.view;
		const moved = readAt !== undefined && !selectsLevel(readAt)(q);
		if (entry.reading !== undefined || readsStale(entry) || refusal !== undefined || moved) restructured.add(entry);
		if (entity === undefined || moved) continue;
		entity.vertex[q.predicate] = q.object;
		touched.add(entry);
	}
	const written = new Set(quads.map(subjectKey));
	for (const entry of shownEntries(scope.store))
		if (entry.view.entity !== undefined && [...unheldTargets(entry.view.entity.edges)].some((named) => written.has(named))) restructured.add(entry);
	if (endsFeature(quads)) for (const entry of shownEntries(scope.store).filter(awaitsStep)) restructured.add(entry);
	for (const entry of touched) notify(scope, entry);
	for (const entry of restructured) readChanged(scope, entry);
	if (reanchored.size === 0 && linkedPassages.size === 0) return;
	for (const entry of shownEntries(scope.store)) {
		const anchored = [...anchorSourcesOf(entry)].some((source) => reanchored.has(source));
		if (anchored || entry.view.annotations.some(({ specificResourceId }) => linkedPassages.has(specificResourceId))) scope.live.again(entry.readNotesAgain);
	}
}

/** The held records a view shows. */
const shownEntries = (store: TRecordStore): TEntry[] => [...store.entries.values()].filter((entry) => isShown(store, entry));

/** Reads the record of `entry`, which changed, again in its turn among the page's live reads: after the read under way where there is one, so a
 *  stream of changes doesn't stop each read before it ends. A record no view shows is read as it next opens. */
function readChanged(scope: TOpenScope, entry: TEntry): void {
	if (entry.reading !== undefined) entry.changed = true;
	else if (isShown(scope.store, entry)) scope.live.again(entry.readAgain);
}

/** Reads each record a view shows, and its notes, again, since a break of the stream left the writes during it unobserved. */
function onReconnect(scope: TOpenScope): void {
	for (const entry of shownEntries(scope.store)) {
		readChanged(scope, entry);
		scope.live.again(entry.readNotesAgain);
	}
}

/**
 * Reads a record at the level it was opened at, keeps its notes and the bodies the reader read, and calls the views that show it. A
 * refused read of a record the page holds keeps the held record and states the refusal beside it, and a refused first read holds the refusal.
 * Only the newest read writes, so a read of an earlier open can't replace a later one's. Where the record changed during the read, one live read
 * follows it. A superseded read resolves with the newest, so a caller awaits the record as the newest read returns it.
 */
function readRecordInto(scope: TOpenScope, entry: TEntry, signal?: AbortSignal): Promise<void> {
	const readAt = entry.accessLevel;
	entry.changed = false;
	scope.live.withdraw(entry.readAgain);
	const reading: Promise<void> = scope.readAt(entry.label, entry.id, readAt, signal).then((read) => {
		if (entry.reading !== reading) return entry.reading;
		entry.reading = undefined;
		if (read.ok)
			entry.view = {
				...entry.view,
				reading: undefined,
				status: LOAD_STATUS.COMPLETED,
				provenance: scope.offline ? "offline" : "live",
				entity: read.value,
				readAt,
				refusal: undefined,
			};
		else if (entry.view.entity !== undefined) entry.view = { ...entry.view, refusal: read.refusal };
		else entry.view = { status: LOAD_STATUS.FAILED, annotations: [], refusal: read.refusal };
		notify(scope, entry);
		if (entry.changed) scope.live.again(entry.readAgain);
	});
	entry.reading = reading;
	return reading;
}

function followQuads(scope: TOpenScope): void {
	if (scope.store.unsubscribe !== undefined || scope.subscribe === undefined) return;
	scope.store.unsubscribe = scope.subscribe({ onQuads: (quads) => onQuads(scope, quads), onReconnect: () => onReconnect(scope) });
}

/** Reads a held record's notes by its provenance: an `offline` record's from the quads the page holds, and any other's
 *  through the site. A refused read keeps the notes the page holds and is reported; the quads the page holds aren't the
 *  site's graph, so a read of them would show a failure as an empty set of notes. Only the newest read writes, so a slower
 *  earlier read can't replace a newer result. */
async function readAnnotationsInto(scope: TOpenScope, entry: TEntry): Promise<void> {
	const seq = ++entry.annotationSeq;
	if (entry.view.provenance === "offline") {
		const held = await annotationsHeld(scope.annotations, anchorSourcesOf(entry));
		if (seq === entry.annotationSeq) entry.view = { ...entry.view, annotations: held };
		return;
	}
	const read = await annotationsOnSite(scope.annotations, entry.label, entry.id);
	if (!read.ok) return scope.report(`the notes of ${entry.label}:${entry.id} weren't read: ${read.refusal.error}`);
	if (seq === entry.annotationSeq) entry.view = { ...entry.view, annotations: read.value };
}

/** Opens a record and its notes, and calls the views that show it at each step. A held record shows at once as `cache`, and every
 *  open reads the record through `readAt`, as `offline` where the page carries a record of actuality and `live` otherwise:
 *  a held copy read at another level, or by a read that doesn't state every field, lacks fields this read returns. A
 *  refused first read holds the refusal. */
export async function openRecord(scope: TOpenScope, label: string, id: string, accessLevel: AccessQueryLevel): Promise<void> {
	followQuads(scope);
	const entry = entryOf(scope, label, id, accessLevel);
	const { signal } = new AbortController();
	entry.view = entry.view.entity === undefined ? unreadView(LOAD_STATUS.RUNNING, signal) : { ...entry.view, status: LOAD_STATUS.COMPLETED, provenance: "cache" };
	notify(scope, entry);
	await readRecordInto(scope, entry, signal);
	if (entry.view.entity === undefined) return;
	await readAnnotationsInto(scope, entry);
	notify(scope, entry);
}

/** Writes a note anchored in a passage of a held record through `annotateNote`, then reads the record's notes again so
 *  the note reads back anchored. Returns the refusal, so the caller can remove its placeholder and show the cause. */
export async function annotateRecord(scope: TOpenScope, label: string, id: string, draft: TAnnotationDraft): Promise<TWritten> {
	// The note's write returns the note, which the read of the record's notes reads back anchored.
	const written = await scope.annotations.call(ANNOTATES_A_PASSAGE, { data: { label, id, ...draft } }, `a note on ${label}:${id}`, z.unknown());
	if (!written.ok) return written;
	await refreshAnnotations(scope, label, id);
	return { ok: true };
}

/** Reads a held record's notes again, and calls the views that show it, without changing the record. */
export async function refreshAnnotations(scope: TOpenScope, label: string, id: string): Promise<void> {
	const entry = scope.store.entries.get(recordKey({ label, id }));
	if (entry?.view.entity === undefined) return;
	await readAnnotationsInto(scope, entry);
	notify(scope, entry);
}

/** Returns a record's view, or a pending view until the record first opens. */
export const recordView = (store: TRecordStore, label: string, id: string): TEntityView => store.entries.get(recordKey({ label, id }))?.view ?? unreadView(LOAD_STATUS.PENDING);

/** Adds a view that follows the record it shows, and returns its removal. */
export function followRecord(store: TRecordStore, follower: TRecordFollower): () => void {
	store.followers.add(follower);
	return () => store.followers.delete(follower);
}
