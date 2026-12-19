/**
 * Reads a config's evidence from the records store: its last actuality on one machine's class under one set of conditions, and the trace of
 * each feature as the last actuality that ran it recorded it. A run given --once leaves the features that hold as they were, so a feature's
 * trace is read from the actuality that last ran it.
 */
import * as z from "zod";
import { AccessQuery } from "../../domains/access-levels.js";
import { RECORDED_STATUS, EVENT_TYPE } from "../../domains/protocol.js";
import { SEQ_PATH_LABEL, SOURCE_VERSION_LABEL, STORE_READ_LABEL } from "../../domains/record-labels.js";
import { MAX_PAGE_ROWS } from "../../domains/counted-pages.js";
import { pageBound } from "../../steps/domains/quad-types.js";
import type { IQuadStore } from "../../steps/ports.js";
import { equalTo, readUpTo, recordsNamed } from "../../records/pipelines/record-reads.js";
import { curieOf, referencedIds } from "../../records/domains/unit.js";
import { FEATURE_SEPARATOR, SEQ_PATH_EDGE, SEQ_PATH_FIELD } from "../domains/seq-path.js";
import { READ_AS_STARTED, type TExternal, type TFeatureTrace } from "../domains/feature-trace.js";
import { SourceVersionSchema, STORE_READ_EDGE, StoreReadSchema } from "../domains/trace-records.js";

/** The class of a machine and the digest of the conditions an actuality ran under, which key a config's evidence. */
export type TEvidenceKey = { machine: string; conditions: string };

/** A feature as the actuality that last ran it recorded it: its trace, how it ended, how many steps ended within it, and how long it took. */
export type TRecordedFeature = { trace: TFeatureTrace; status: string; steps: number; tookMs: number };

/** A config's evidence as the store holds it: each feature's record from the actuality that last ran it, the latest actuality's first,
 *  each in the order its actuality ran them; the latest actuality's outcome, the instant it ended, its digests, and the digest of each
 *  directory outside the repository that it left, where its launcher stated them. */
export type TRecordedEvidence = { features: readonly TRecordedFeature[]; outcome: string; age: number; digest: string; external: TExternal | undefined };

/** The actualities one read of an evidence's history reads at a time, newest first. */
const ACTUALITY_PAGE = 20;

/** The earliest instant an ended record states, by which a read selects the actualities that ended. */
const EARLIEST = new Date(0).toISOString();

/** A feature's level record as the evidence reads it. A record of a feature that ran without a trace states no `recordsWhole`. */
const FeatureLevelSchema = z.object({
	[SEQ_PATH_FIELD.id]: z.string(),
	[SEQ_PATH_FIELD.actuality]: z.string(),
	[SEQ_PATH_FIELD.path]: z.string(),
	[SEQ_PATH_FIELD.actionStatus]: z.string(),
	[SEQ_PATH_FIELD.generatedAtTime]: z.string(),
	[SEQ_PATH_FIELD.endedAtTime]: z.string(),
	[SEQ_PATH_FIELD.steps]: z.number().int(),
	[SEQ_PATH_FIELD.generatedKeys]: z.array(z.string()).optional(),
	[SEQ_PATH_FIELD.recordsWhole]: z.boolean().optional(),
	[SEQ_PATH_FIELD.untestedLine]: z.string().optional(),
	[SEQ_PATH_FIELD.untestedWhy]: z.string().optional(),
});

/** The latest actuality as the evidence reads it: its actuality feature, its outcome, when it ended, and its digests where they aren't cleared. */
const ActualityLevelSchema = z.object({
	[SEQ_PATH_FIELD.actuality]: z.string(),
	[SEQ_PATH_FIELD.actionStatus]: z.string(),
	[SEQ_PATH_FIELD.endedAtTime]: z.string(),
	[SEQ_PATH_FIELD.digest]: z.string().optional(),
	[SEQ_PATH_FIELD.external]: z.string().optional(),
});

/** The start of the actuality feature of each level of the actuality whose own record states `actuality`. */
const levelsOf = (actuality: string): string => `${actuality.slice(0, actuality.lastIndexOf(FEATURE_SEPARATOR))}${FEATURE_SEPARATOR}`;

/** Reads the actualities of `key` that ended, newest first, from the `offset`th. */
const endedActualities = (store: IQuadStore, key: TEvidenceKey, offset: number) =>
	store.readRecords({
		label: SEQ_PATH_LABEL,
		filters: [
			...equalTo({ [SEQ_PATH_FIELD.machine]: key.machine, [SEQ_PATH_FIELD.conditions]: key.conditions, [SEQ_PATH_FIELD.actualityLevel]: EVENT_TYPE.actuality }),
			{ predicate: SEQ_PATH_FIELD.endedAtTime, operator: "gte", value: EARLIEST },
		],
		sortBy: SEQ_PATH_FIELD.endedAtTime,
		sortOrder: "desc",
		offset,
		bound: pageBound(ACTUALITY_PAGE),
		skipCount: true,
		accessLevel: AccessQuery.all,
	});

/** Reads the traced features of the actuality whose own record states `actuality`, each with its trace, in the order it ran them. */
async function tracedFeaturesOf(store: IQuadStore, actuality: string): Promise<TRecordedFeature[]> {
	const prefix = levelsOf(actuality);
	const within = [{ predicate: SEQ_PATH_FIELD.actuality, operator: "startsWith" as const, value: prefix }];
	const levels = await readUpTo(
		store,
		{ label: SEQ_PATH_LABEL, filters: [...within, ...equalTo({ [SEQ_PATH_FIELD.actualityLevel]: EVENT_TYPE.feature })], accessLevel: AccessQuery.all },
		MAX_PAGE_ROWS,
	);
	const traced = levels.filter((level) => level[SEQ_PATH_FIELD.recordsWhole] !== undefined);
	if (traced.length === 0) return [];
	const versions = await recordsNamed(
		store,
		traced.flatMap((level) => referencedIds(level[SEQ_PATH_EDGE.used]).map((id) => ({ label: SOURCE_VERSION_LABEL, id }))),
		AccessQuery.all,
	);
	const reads = (await readUpTo(store, { label: STORE_READ_LABEL, filters: within, accessLevel: AccessQuery.all }, MAX_PAGE_ROWS * traced.length)).map((read) => ({
		read: StoreReadSchema.parse(read),
		by: referencedIds(read[STORE_READ_EDGE.isPartOf]),
	}));
	return traced
		.map((level) => ({ level, record: FeatureLevelSchema.parse(level) }))
		.sort((a, b) => featureNumOf(a.record[SEQ_PATH_FIELD.actuality]) - featureNumOf(b.record[SEQ_PATH_FIELD.actuality]))
		.map(({ level, record }) => {
			const path = record[SEQ_PATH_FIELD.path];
			const used = referencedIds(level[SEQ_PATH_EDGE.used]).map((id) => {
				const version = versions.get(curieOf({ label: SOURCE_VERSION_LABEL, id }));
				if (version === undefined) throw new Error(`the feature ${path} used the source version ${id}, which the store doesn't hold`);
				return SourceVersionSchema.parse(version);
			});
			const own = used.find(({ source }) => source === path);
			const line = record[SEQ_PATH_FIELD.untestedLine];
			const why = record[SEQ_PATH_FIELD.untestedWhy];
			const status = record[SEQ_PATH_FIELD.actionStatus];
			const trace: TFeatureTrace = {
				path,
				passed: status === RECORDED_STATUS.completed,
				source: own?.digest,
				sources: Object.fromEntries(used.filter((version) => version !== own).map(({ source, digest }) => [source, digest])),
				used: Object.fromEntries(reads.filter(({ by }) => by.includes(record[SEQ_PATH_FIELD.id])).map(({ read }) => [read.key, read.writtenBy ?? READ_AS_STARTED])),
				generated: record[SEQ_PATH_FIELD.generatedKeys] ?? [],
				recorded: record[SEQ_PATH_FIELD.recordsWhole] === true,
				untested: line === undefined || why === undefined ? undefined : { line, why },
			};
			const tookMs = Date.parse(record[SEQ_PATH_FIELD.endedAtTime]) - Date.parse(record[SEQ_PATH_FIELD.generatedAtTime]);
			return { trace, status, steps: record[SEQ_PATH_FIELD.steps], tookMs };
		});
}

/** The number of a level's feature in its actuality, from the actuality feature its record states. */
const featureNumOf = (actuality: string): number => Number(actuality.slice(actuality.lastIndexOf(FEATURE_SEPARATOR) + FEATURE_SEPARATOR.length));

/** Returns a config's evidence under `key` as the store holds it, or undefined where the store holds no actuality of it that ended, or the
 *  latest one's digests were cleared. Each feature `wanted` names is read from the actuality that last ran it, reading back through the
 *  actualities of `key`, newest first, until each is found or none is left. */
export async function recordedEvidence(store: IQuadStore, key: TEvidenceKey, wanted: readonly string[]): Promise<TRecordedEvidence | undefined> {
	const first = await endedActualities(store, key, 0);
	const latest = first.vertices[0];
	if (latest === undefined) return undefined;
	const held = ActualityLevelSchema.parse(latest);
	const digest = held[SEQ_PATH_FIELD.digest];
	if (digest === undefined) return undefined;
	const found = new Map<string, TRecordedFeature>();
	const missing = () => wanted.some((path) => !found.has(path));
	const take = async (actuality: Record<string, unknown>) => {
		for (const feature of await tracedFeaturesOf(store, ActualityLevelSchema.parse(actuality)[SEQ_PATH_FIELD.actuality]))
			if (!found.has(feature.trace.path)) found.set(feature.trace.path, feature);
	};
	await take(latest);
	// The actualities before the latest are read, a page at a time, while a feature `wanted` names isn't found.
	for (let offset = 1; missing(); offset += ACTUALITY_PAGE) {
		const { vertices } = await endedActualities(store, key, offset);

		if (vertices.length === 0) break;
		for (const actuality of vertices) if (missing()) await take(actuality);
	}
	const external = held[SEQ_PATH_FIELD.external];
	return {
		features: [...found.values()],
		outcome: held[SEQ_PATH_FIELD.actionStatus],
		age: Date.parse(held[SEQ_PATH_FIELD.endedAtTime]),
		digest,
		external: external === undefined ? undefined : z.record(z.string(), z.string()).parse(JSON.parse(external)),
	};
}
