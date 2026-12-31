/**
 * The one way a lifecycle event of a level leaves actuality: as a move of the actuality machine. The machine takes the
 * event, the record of the level it starts or ends is written, then the events hub emits it, so a reader of the stream
 * holds the levels the machine holds and a reader of the store holds their records.
 */
import type { TLifecycleEvent, TStepEndEvent } from "../../domains/protocol.js";
import type { TWorld } from "../domains/world.js";
import type { TWritePort } from "../../records/domains/unit.js";
import { SEQ_PATH_LABEL, type AccessLevel } from "../../domains/resources.js";
import { callReadLevelOf, returnedLevel } from "../../domains/capability-context.js";
import { actualityFeatureOf, SEQ_PATH_LEVELS } from "../domains/seq-path.js";
import { recordTime } from "../domains/record-time.js";
import type { TActuality, TActualityMove } from "../machines/actuality.js";
import { backgroundRecord, levelRecord, lineRecord, tracedFeatureOf, type TLevelNaming, type TRecordedAs, type TStepRecord } from "../derivations/step-records.js";
import { traceNodes } from "../derivations/trace-records.js";
import { EVENT_TYPE, LIFECYCLE_STAGE } from "../../domains/protocol.js";
import { performingPrincipal } from "../../pipelines/principal.js";
import { mergeAll } from "../../records/pipelines/write-many.js";
import { runEngineWrite } from "../../records/domains/engine-writes.js";

/** The records of actuality's levels by their events' id: a level's start writes its record, and its end extends it. */
export type TLevelRecords = Map<string, TStepRecord>;

/** A move of the actuality machine, the state after it and when it happened, from which a level's record is written. */
export type TLevelMoved = { move: TActualityMove; after: TActuality; timestamp: number };

/** A line of another process that ended: the event that states its end, and when it began. */
export type TLineEnded = { ended: TStepEndEvent; began: number };

const levelNode = (record: TStepRecord) => ({ "@type": SEQ_PATH_LABEL, ...record });

/** The level at which the call in progress writes a SeqPath record, which is the level it reads at. */
export const recordLevel = (): AccessLevel => callReadLevelOf(SEQ_PATH_LEVELS);

/** The levels of the values that the call in progress reads: `readAt`, the level a record that states them is written at, and `quotedAt`, the level up to which the call is returned a value (`returnedLevel`). */
export type TValueLevels = { readonly readAt: AccessLevel; readonly quotedAt: AccessLevel };
export function valueLevels(): TValueLevels {
	const readAt = recordLevel();
	return { readAt, quotedAt: returnedLevel(readAt) };
}

/** What a SeqPath record that the call in progress writes of an activity `performedBy` performs states of the call: the level the call writes it at, and that principal. */
export const recordedAs = (performedBy: string): TRecordedAs => ({ accessLevel: recordLevel(), performedBy });

/** Returns the record of the work `work` states, which the call in progress starts now as part of the activity `partOf`: the activity that wrote each record written in it. */
export const startedWork = (world: TWorld, work: Parameters<typeof backgroundRecord>[1], partOf: string): TStepRecord =>
	backgroundRecord(actualityFeatureOf(world.tag), work, partOf, recordedAs(performingPrincipal(world)), recordTime(world));

/** Writes the record of each line of another process, which `performedBy` started, whose end its events state. */
export async function writeLineRecords(store: Pick<TWritePort, "writeMany">, lines: readonly TLineEnded[], naming: TLevelNaming, performedBy: string): Promise<void> {
	await runEngineWrite(() =>
		mergeAll(
			store,
			lines.map(({ ended, began }) => levelNode(lineRecord(ended, began, naming, recordedAs(performedBy)))),
		),
	);
}

/** Writes the record of the level a move starts or ends, performed by `performedBy`, with the fields `stated` adds to it, at the level the call in progress
 *  writes a SeqPath record at, and returns it. A step's move doesn't write a record here, since dispatchStep writes a step's record. */
export async function writeLevelRecord(
	store: Pick<TWritePort, "writeMany">,
	levels: TLevelRecords,
	{ move, after, timestamp }: TLevelMoved,
	naming: TLevelNaming,
	performedBy: string,
	stated?: Readonly<Record<string, unknown>>,
) {
	const as = recordedAs(performedBy);
	const record = levelRecord(move, after, naming, move.stage === LIFECYCLE_STAGE.end ? levels.get(move.id) : undefined, timestamp, as);
	if (record === undefined) return undefined;
	const written = { ...record, ...stated };
	levels.set(move.id, written);
	// A feature's end writes the records of its trace in the unit of its level record, before it, since the record's edges reach them.
	const { trace } = move;
	const traced = move.type === EVENT_TYPE.feature && move.stage === LIFECYCLE_STAGE.end && trace !== undefined;
	const nodes = traced ? traceNodes(tracedFeatureOf(written), trace, as.accessLevel, new Date(timestamp).toISOString()) : [];
	await runEngineWrite(() => mergeAll(store, [...nodes, levelNode(written)]));
	return written;
}

/** Moves the actuality machine with a level's event, writes the level's record with the fields `stated` adds, and emits the
 *  event. Throws where the machine refuses it: the Executor moves each level in order, so a refused move is a fault. */
export async function moveActuality(world: TWorld, event: TLifecycleEvent, stated?: Readonly<Record<string, unknown>>): Promise<void> {
	const held = world.runtime.actuality;
	const before = held.state.get();
	const after = held.dispatch(event);
	if (after === before)
		throw new Error(
			`the ${event.stage} event of the ${event.type} ${event.id} was rejected because the actuality is ${before.status}. A level must start before it ends, and it ends only once.`,
		);
	await writeLevelRecord(world.shared.defaultStore(), world.runtime.levels, { move: event, after, timestamp: event.timestamp }, world.tag, performingPrincipal(world), stated);
	world.eventLogger.emit(event);
}
