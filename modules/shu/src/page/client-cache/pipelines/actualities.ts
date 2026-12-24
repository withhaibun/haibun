/**
 * The actualities this device holds, and what it deletes to hold another.
 *
 * A record's id names its actuality feature, and an actuality feature names the actuality whose feature it ran, so the ids themselves
 * separate what a device holds of many actualities, rather than a second index beside them. The actualities are read from
 * records of its features, each of which names a feature of an actuality for a reader.
 */
import { ACTUALITY_FIELD, SEQ_PATH_FIELD, actualityOf, parseRecordName } from "@haibun/core/lib/seq-path.js";
import { EVENT_TYPE } from "@haibun/core/lib/domains/protocol.js";
import { AccessQuery, SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { GraphQuerySchema, pageBound, type TQuad } from "@haibun/core/lib/quad-types.js";
import { equalTo } from "@haibun/core/lib/records/pipelines/record-reads.js";
import type { TCachedGraph, TDeviceReport, THeldGraph } from "../ports.js";
import { parsedStep } from "../derivations/actuality-rows.js";
import { subjectKey } from "../derivations/quads.js";

/** What the feature records of an actuality state: the features it ran, the actuality feature of its newest feature, and the
 *  moments its features span. */
type TFeaturesRun = { features: string[]; newest: string; first: number; last: number };

/** An actuality as this device holds it: its key, the graph of its records, whether that graph is this actuality's alone, and
 *  what its feature records state. A database that holds no feature record is listed by the actuality it is named by, without
 *  `ran`, so a reader can delete what it holds. */
export type THeldActuality = { actuality: string; graph: THeldGraph; alone: boolean; ran?: TFeaturesRun };

/** How many records of features the listing reads: what names the actualities a reader is offered. */
export const FEATURES_READ = 500;

/** What holding an actuality reads and writes: the graphs of every actuality the device holds, the graph of the one the
 *  site serves, whether the page reads another graph the device holds, the actuality feature the page reads, and the report of
 *  what the device couldn't hold. */
type THoldScope = { held: () => Promise<THeldGraph[]>; served: () => TCachedGraph; readsHeld: () => boolean; reading: () => string | undefined; report: TDeviceReport };

/** The actualities of every graph, newest first, each named by the features it ran, then those without a feature record. */
export async function actualitiesHeld(graphs: THeldGraph[]): Promise<THeldActuality[]> {
	const began = ({ ran }: THeldActuality): number => (ran === undefined ? Number.NEGATIVE_INFINITY : ran.first);
	const held = await Promise.all(graphs.map(actualitiesIn));
	return held.flat().sort((a, b) => (began(a) === began(b) ? 0 : began(b) - began(a)));
}

/** The actualities one graph holds: those its feature records name, or the one its database is named by where it holds none. */
async function actualitiesIn(graph: THeldGraph): Promise<THeldActuality[]> {
	const run = await featuresRunIn(graph.store);
	if (run.size === 0) return graph.database === undefined ? [] : [{ actuality: graph.database.actuality, graph, alone: true }];
	return [...run].map(([actuality, ran]) => ({ actuality, graph, alone: run.size === 1, ran }));
}

/** What the feature records of a graph state of each actuality, by its key, from the newest `FEATURES_READ` of them. */
async function featuresRunIn(store: TCachedGraph): Promise<Map<string, TFeaturesRun>> {
	const read = {
		label: SEQ_PATH_LABEL,
		accessLevel: AccessQuery.all,
		filters: equalTo({ [SEQ_PATH_FIELD.actualityLevel]: EVENT_TYPE.feature }),
		sortBy: SEQ_PATH_FIELD.generatedAtTime,
		sortOrder: "desc",
	};
	const declared = (await store.readRecords(GraphQuerySchema.parse({ ...read, bound: pageBound(FEATURES_READ), skipCount: true }))).vertices.map((record) => parsedStep(record));
	const byActuality = new Map<string, TFeaturesRun>();
	for (const step of declared) {
		const name = parseRecordName(step.id);
		if (name === undefined) throw new Error(`the id of the feature record ${step.id} doesn't contain the name of its actuality feature`);
		const at = Date.parse(step[SEQ_PATH_FIELD.generatedAtTime]);
		if (Number.isNaN(at)) throw new Error(`the feature record ${step.id} has the start time ${step[SEQ_PATH_FIELD.generatedAtTime]}, which isn't a valid date and time`);
		const feature = step[SEQ_PATH_FIELD.stepText];
		const actuality = actualityOf(name.actuality);
		const ran = byActuality.get(actuality);
		// The newest feature comes first, so each later one is an earlier feature.
		if (ran === undefined) byActuality.set(actuality, { features: [feature], newest: name.actuality, first: at, last: at });
		else {
			if (!ran.features.includes(feature)) ran.features.unshift(feature);
			ran.first = at;
		}
	}
	return byActuality;
}

/**
 * Deletes what this device holds of one actuality, and returns how many records went. A graph that is this actuality's alone also
 * holds the records of other types a view read while the page was served by it, such as notes and mail, which state no actuality:
 * its database is deleted, or the graph is emptied where the page is served by it. In a graph that holds other actualities, the
 * records that state this one are removed.
 */
// C-DECISION: a graph that holds one actuality is deleted whole, so a deletion doesn't leave private records of other types on the device.
export async function deleteActuality({ actuality, graph, alone }: THeldActuality): Promise<number> {
	const { store, database } = graph;
	const quads = await store.query(alone ? {} : { predicate: ACTUALITY_FIELD });
	const records = new Map(
		quads.filter(({ object }) => alone || actualityOf(String(object)) === actuality).map((quad) => [subjectKey(quad), { label: quad.namedGraph, id: quad.subject }]),
	);
	if (!alone) for (const record of records.values()) await store.remove(record);
	else if (database === undefined) await store.clear();
	else await database.remove();
	return records.size;
}

/** What the device reports of the actuality it deleted to make room, with how many of its records went. */
export const deletedForRoomSaid = (actuality: string, records: number): string =>
	`this device's storage is full, so its oldest stored actuality, ${actuality}, and its ${records} records were deleted`;

/** Whether a write failed because the browser lacks room for what this page holds. */
const storageIsFull = (err: unknown): boolean => err instanceof DOMException && err.name === "QuotaExceededError";

/**
 * Holds what a window read on this device, in one write.
 *
 * What a device holds is the actualities a reader can come back to, and it holds them until the browser lacks room. At
 * that point the oldest actuality the reader isn't reading is deleted and the write is tried once more, so what is kept is
 * the actualities nearest to what a reader reads rather than whichever ones were written first. A device without an
 * actuality it can delete reports so: reading carries on against the site, and a reader who loses the site loses what
 * this write would have held. A window read from another graph the device holds is held in that graph already, so it isn't
 * written to the graph of the actuality the site serves, which holds that actuality's records alone.
 */
export async function holdOnDevice(scope: THoldScope, quads: TQuad[]): Promise<void> {
	if (quads.length === 0 || scope.readsHeld()) return;
	try {
		await scope.served().setMany(quads);
	} catch (err: unknown) {
		if (!storageIsFull(err)) return scope.report.failure("actuality's records could not be stored on this device", err);
		const reading = scope.reading();
		const readingActuality = reading === undefined ? undefined : actualityOf(reading);
		const oldest = (await actualitiesHeld(await scope.held())).filter((one) => one.actuality !== readingActuality).pop();
		if (oldest === undefined)
			return scope.report.failure("this device's storage is full, and the only actuality stored on it is the one being read, so nothing can be deleted to make room", err);
		const gone = await deleteActuality(oldest);
		// Making room is what a full device does rather than a failure of the page, so it is reported rather than thrown:
		// a reader whose earlier actuality is gone reads why.
		scope.report.warn(deletedForRoomSaid(oldest.actuality, gone));
		await scope
			.served()
			.setMany(quads)
			.catch((again: unknown) => scope.report.failure("actuality's records could not be stored on this device, even after deleting an actuality", again));
	}
}
