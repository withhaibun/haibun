/**
 * One record as the page shows it: the record with its edges, the notes anchored in it, the bodies the reader opened, and
 * how the page read it.
 */
import type { AccessQueryLevel } from "@haibun/core/lib/domains/access-levels.js";
import type { TAnchorSource, TAnnotationView } from "@haibun/core/lib/domains/resources.js";
import type { TIndividualWithEdges } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import type { TPageRefusal } from "./refusal.js";
import { LOAD_STATUS, type TLoadStatus } from "./load.js";

/** A record with its edges and the count of the edges that reach it, as the site's read returns it. */
export type TEntityResult = TIndividualWithEdges;

/** The source of a record the page shows: `live` is a read on a served page, `cache` is the copy the page already holds,
 *  and `offline` is a read of the store of a page that carries a record of actuality. */
export type TProvenance = "live" | "cache" | "offline";

/** The page's view of one record. Each read of the record, its notes and its bodies, and each observed change, writes this
 *  one shape, so a view renders the record and its notes from one source. Its status is the read's, in the load machine's
 *  states. */
export type TEntityView = {
	status: TLoadStatus;
	/** The signal of the first read while it is under way, by which a wait for the record states the loads of it. */
	reading?: AbortSignal;
	provenance?: TProvenance;
	entity?: TEntityResult;
	annotations: TAnnotationView[];
	/** The level the entity was read at, held until a later read returns it at another. */
	readAt?: AccessQueryLevel;
	/** Why the record wasn't read, where its last read was refused: beside the entity an earlier read returned, where the page holds one. */
	refusal?: TPageRefusal;
};

/** A note draft: the passage the reader selected, the note's text, and, where the page read the passage in a Body of its own, that
 *  Body with the digest it showed, which the store compares with the Body it holds. Without it the store anchors the passage in the
 *  one Body of the record whose text holds it. */
export type TAnnotationDraft = { exact: string; prefix?: string; suffix?: string; text: string; quoted?: TAnchorSource };

/** Returns a new view of a record the page hasn't read: pending before its read starts, or running while it reads. Each call
 *  returns a new view, so one view can't change another view's copy. */
export const unreadView = (status: typeof LOAD_STATUS.PENDING | typeof LOAD_STATUS.RUNNING, reading?: AbortSignal): TEntityView => ({
	status,
	annotations: [],
	...(reading === undefined ? {} : { reading }),
});

/** Returns whether a view's record is still to read: its read is pending or running. */
export const unread = (view: TEntityView): boolean => view.status === LOAD_STATUS.PENDING || view.status === LOAD_STATUS.RUNNING;

/** The step that writes a note anchored in a passage of a record, by its name. */
export const ANNOTATES_A_PASSAGE = "annotateNote";
/** The step that creates a record of the type its call names, by its name. */
export const CREATES_A_RECORD = "createTyped";
/** The title of the control that starts a note on a passage. */
export const ANNOTATE_TITLE = "Write a note on this passage";
