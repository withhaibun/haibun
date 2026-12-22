/**
 * Reads a config's evidence from the records store: its last actuality on one machine's class under one set of conditions, and the trace of
 * each feature as the last actuality that ran it recorded it. A run given --once leaves the features that hold as they were, so a feature's
 * trace is read from the actuality that last ran it.
 */
import * as z from "zod";
import { AccessLevelSchema, AccessQuery } from "../../domains/access-levels.js";
import { RECORDED_STATUS, EVENT_TYPE } from "../../domains/protocol.js";
import { SEQ_PATH_LABEL, SOURCE_VERSION_LABEL, STORE_READ_LABEL } from "../../domains/record-labels.js";
import { MAX_PAGE_ROWS } from "../../domains/counted-pages.js";
import { pageBound } from "../../steps/domains/quad-types.js";
import type { IQuadLayer, IQuadStore } from "../../steps/ports.js";
import { QuadStore, newStoreChain } from "../../steps/pipelines/quad-store.js";
import { mapDefinitionsToDomains } from "../../domains/domains.js";
import { readDeclarationsOf } from "../../records/derivations/read-records.js";
import { earlDomainDefinitions } from "../../domains/earl.js";
import type { TResolveOrigin } from "../../domains/declared-at.js";
import { seqPathDomainDefinition } from "../domains/seq-path.js";
import { equalTo, readOneOver, readUpTo, recordsNamed } from "../../records/pipelines/record-reads.js";
import { curieOf, referencedIds, type TRecordName } from "../../records/domains/unit.js";
import { LinkRelations } from "../../domains/link-relations.js";
import { FEATURE_SEPARATOR, SEQ_PATH_EDGE, SEQ_PATH_FIELD } from "../domains/seq-path.js";
import { ExternalSchema, READ_AS_STARTED, type TExternal, type TFeatureTrace } from "../domains/feature-trace.js";
import type { TEvidenceKey, TRecordedEvidence, TRecordedFeature, TTraceKey, TTracedLevel } from "../domains/recorded-evidence.js";
import { SourceVersionSchema, STORE_READ_FIELD, StoreReadSchema, TRACE_RECORD_DOMAINS, type TStoreRead } from "../domains/trace-records.js";

/** Returns a store over `layer` that reads and writes the records of a config's evidence: the levels of actuality, their traces' records,
 *  and the test subjects and assertions they name. A process that holds no actuality, such as a launcher, reads and writes a repository's
 *  store through it. */
export function evidenceStoreOver(layer: IQuadLayer, resolve: TResolveOrigin): IQuadStore {
	const declarations = readDeclarationsOf(mapDefinitionsToDomains([seqPathDomainDefinition, ...TRACE_RECORD_DOMAINS, ...earlDomainDefinitions], resolve));
	return new QuadStore(newStoreChain(), undefined, () => declarations, undefined, layer);
}

/** The actualities one read of an evidence's history reads at a time, newest first. */
const ACTUALITY_PAGE = 20;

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

/** The latest actuality as the evidence reads it: its record's id and level, its actuality feature, its outcome, when it ended where it
 *  ended, its config, and its digests where they aren't cleared. */
const ActualityLevelSchema = z.object({
	[SEQ_PATH_FIELD.id]: z.string(),
	accessLevel: AccessLevelSchema,
	[SEQ_PATH_FIELD.actuality]: z.string(),
	[SEQ_PATH_FIELD.actionStatus]: z.string(),
	[SEQ_PATH_FIELD.endedAtTime]: z.string().optional(),
	[SEQ_PATH_FIELD.digest]: z.string().optional(),
	[SEQ_PATH_FIELD.external]: z.string().optional(),
});

/** The start of the actuality feature of each level of the actuality whose own record states `actuality`. */
const levelsOf = (actuality: string): string => `${actuality.slice(0, actuality.lastIndexOf(FEATURE_SEPARATOR))}${FEATURE_SEPARATOR}`;

/** Reads the actualities of `key`, the last written first, from the `offset`th. An actuality's record is written again at its end, so one
 *  that started after another ended is read first, whether or not it ended. */
const actualitiesOf = async (store: IQuadStore, key: TEvidenceKey, offset: number) =>
	(
		await store.readRecords({
			label: SEQ_PATH_LABEL,
			filters: equalTo({ [SEQ_PATH_FIELD.machine]: key.machine, [SEQ_PATH_FIELD.conditions]: key.conditions, [SEQ_PATH_FIELD.actualityLevel]: EVENT_TYPE.actuality }),
			sortBy: SEQ_PATH_FIELD.recordedAtTime,
			sortOrder: "desc",
			offset,
			bound: pageBound(ACTUALITY_PAGE),
			skipCount: true,
			accessLevel: AccessQuery.all,
		})
	).vertices.map((vertex) => ActualityLevelSchema.parse(vertex));

/** The names of the store reads of the feature whose level record states the actuality feature `actuality`, each found by the one quad of it
 *  that states it, through the store's index, so finding thousands of them doesn't read each record whole. */
const storeReadNames = async (store: IQuadStore, actuality: string): Promise<TRecordName[]> =>
	(await store.query({ namedGraph: STORE_READ_LABEL, predicate: STORE_READ_FIELD.actuality, object: actuality })).map(({ subject }) => ({ label: STORE_READ_LABEL, id: subject }));

// C-DECISION: a feature's store reads are read whole, however many there are: its trace is what a rerun is decided from, and refusing a
// trace that haibun wrote left its config unable to start.
/** Reads each store read of the feature whose level record states the actuality feature `actuality`. */
const storeReadsOf = async (store: IQuadStore, actuality: string): Promise<TStoreRead[]> =>
	[...(await recordsNamed(store, await storeReadNames(store, actuality), AccessQuery.all)).values()].map((read) => StoreReadSchema.parse(read));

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
	const reads = new Map<string, TStoreRead[]>();
	for (const level of traced) reads.set(String(level[SEQ_PATH_FIELD.id]), await storeReadsOf(store, String(level[SEQ_PATH_FIELD.actuality])));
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
				used: Object.fromEntries((reads.get(record[SEQ_PATH_FIELD.id]) ?? []).map((read) => [read.key, read.writtenBy ?? READ_AS_STARTED])),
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

/** Returns a config's evidence under `key` as the store holds it, or undefined where its latest actuality didn't end, its digests were
 *  cleared, or none of its features ran with a trace: an actuality that ended in an error, or ran no feature, isn't evidence about the
 *  state. Each feature `wanted` names is read from the actuality that last ran it, reading back through the actualities of `key` that ended,
 *  newest first, until each is found or none is left. */
export async function recordedEvidence(store: IQuadStore, key: TEvidenceKey, wanted: readonly string[]): Promise<TRecordedEvidence | undefined> {
	const [latest] = await actualitiesOf(store, key, 0);
	const ended = latest?.[SEQ_PATH_FIELD.endedAtTime];
	const digest = latest?.[SEQ_PATH_FIELD.digest];
	if (latest === undefined || ended === undefined || digest === undefined) return undefined;
	const found = new Map<string, TRecordedFeature>();
	const missing = () => wanted.some((path) => !found.has(path));
	const take = async (actuality: z.infer<typeof ActualityLevelSchema>) => {
		for (const feature of await tracedFeaturesOf(store, actuality[SEQ_PATH_FIELD.actuality])) if (!found.has(feature.trace.path)) found.set(feature.trace.path, feature);
	};
	await take(latest);
	if (found.size === 0) return undefined;
	// The actualities before the latest that ended are read, a page at a time, while a feature `wanted` names isn't found.
	for (let offset = 1; missing(); offset += ACTUALITY_PAGE) {
		const page = await actualitiesOf(store, key, offset);
		if (page.length === 0) break;
		for (const actuality of page) if (missing() && actuality[SEQ_PATH_FIELD.endedAtTime] !== undefined) await take(actuality);
	}
	const external = latest[SEQ_PATH_FIELD.external];
	return {
		features: [...found.values()],
		outcome: latest[SEQ_PATH_FIELD.actionStatus],
		age: Date.parse(ended),
		digest,
		...(external === undefined ? {} : { external: ExternalSchema.parse(JSON.parse(external)) }),
	};
}

/** Merges `fields` into the record of the latest actuality of `key`, where the store holds one. A field null removes it. */
async function mergeLatest(store: IQuadStore, key: TEvidenceKey, fields: Record<string, unknown>): Promise<void> {
	const [latest] = await actualitiesOf(store, key, 0);
	if (latest === undefined) return;
	await store.merge({ "@type": SEQ_PATH_LABEL, [SEQ_PATH_FIELD.id]: latest[SEQ_PATH_FIELD.id], accessLevel: latest.accessLevel, ...fields });
}

/** Clears the digests of the latest actuality of `key`, so it isn't evidence about the state: its dependencies changed while it ran. */
export const forgetLatest = (store: IQuadStore, key: TEvidenceKey): Promise<void> => mergeLatest(store, key, { [SEQ_PATH_FIELD.digest]: null });

/** States on the latest actuality of `key` the digest of each directory outside the repository its steppers keep, as it left them. */
export const stateExternal = (store: IQuadStore, key: TEvidenceKey, external: TExternal): Promise<void> =>
	mergeLatest(store, key, { [SEQ_PATH_FIELD.external]: JSON.stringify(external) });

/** The traced level records one read reads at a time. */
const TRACED_LEVEL_PAGE = 100;
/** Each value a traced level record states as `recordsWhole`, as a read's filter compares it. */
const RECORDS_WHOLE_VALUES = [String(true), String(false)];

/** A traced level record of a feature as a later record of the feature reads it: its id and level, and its actuality feature, which its
 *  store reads state. */
const TracedLevelSchema = z.object({ [SEQ_PATH_FIELD.id]: z.string(), accessLevel: AccessLevelSchema, [SEQ_PATH_FIELD.actuality]: z.string() });

/** The refusal of a store read the store didn't remove, which names the feature's level record and the store's reason. */
export const storeReadKeptRefusal = (level: string, why: string): string => `a store read of the superseded feature record ${level} wasn't removed: ${why}`;

/** The refusal of a store that holds more traced level records than one removal of superseded traces reads. */
export const tracedLevelsOverRefusal = (held: number): string =>
	`the store holds ${held} feature records with a trace, more than the ${MAX_PAGE_ROWS} that a removal of superseded traces reads. Remove the store's file, so the next actuality records each feature again.`;

/** Reads the level records `ids` name, each by its id, with one read. */
async function levelsNamed(store: IQuadStore, ids: readonly string[]): Promise<Record<string, unknown>[]> {
	if (ids.length === 0) return [];
	return (await store.readRecords({ label: SEQ_PATH_LABEL, named: [...ids], bound: pageBound(ids.length), skipCount: true, accessLevel: AccessQuery.all })).vertices;
}

/** Removes each store read of the feature whose level record states the actuality feature `actuality`. */
async function removeStoreReads(store: IQuadStore, level: string, actuality: string): Promise<void> {
	const removed = await store.removeMany(await storeReadNames(store, actuality));
	for (const one of removed) if ("refused" in one) throw new Error(storeReadKeptRefusal(level, one.refused));
}

/** Reads the level record of each feature that states a trace: one that states `recordsWhole`, whichever it states. Throws where the
 *  store holds more than `MAX_PAGE_ROWS` of them. */
async function tracedLevels(store: IQuadStore): Promise<Record<string, unknown>[]> {
	const traced: Record<string, unknown>[] = [];
	for (const whole of RECORDS_WHOLE_VALUES) {
		const filters = equalTo({ [SEQ_PATH_FIELD.actualityLevel]: EVENT_TYPE.feature, [SEQ_PATH_FIELD.recordsWhole]: whole });
		traced.push(...(await readOneOver(store, { label: SEQ_PATH_LABEL, filters, accessLevel: AccessQuery.all }, MAX_PAGE_ROWS)));
		if (traced.length > MAX_PAGE_ROWS) throw new Error(tracedLevelsOverRefusal(traced.length));
	}
	return traced;
}

/**
 * Removes the trace of each earlier level record of each feature `latest` records, among the actualities of `key`: its store reads, the
 * keys it generated, and its statement that it records them. A config's evidence reads a feature's trace from the actuality that last ran
 * it with one, so an earlier trace is never read again, whether the later feature passed or failed. An earlier record keeps its other
 * fields, the versions of the sources it used and its assertions. A record without a trace is read as a feature that ran without one, which
 * runs again, so the evidence of the config's other conditions doesn't state a trace the store no longer holds. The records with a trace
 * are read by the `recordsWhole` they state, through the store's paged read, so the removal reads the traces the store holds and
 * not every level record. Throws where the store holds more than `MAX_PAGE_ROWS` of them.
 */
export async function removeSupersededTraces(store: IQuadStore, key: TTraceKey, latest: readonly TTracedLevel[]): Promise<void> {
	if (latest.length === 0) return;
	const [paths, own] = [new Set(latest.map(({ path }) => path)), new Set(latest.map(({ id }) => id))];
	const earlier = (await tracedLevels(store)).filter((level) => !own.has(String(level[SEQ_PATH_FIELD.id])) && paths.has(String(level[SEQ_PATH_FIELD.path])));
	for (let from = 0; from < earlier.length; from += TRACED_LEVEL_PAGE) {
		const page = earlier.slice(from, from + TRACED_LEVEL_PAGE);
		const actualities = new Map(
			(await levelsNamed(store, [...new Set(page.flatMap((level) => referencedIds(level[SEQ_PATH_EDGE.isPartOf])))])).map((actuality) => [
				String(actuality[SEQ_PATH_FIELD.id]),
				actuality,
			]),
		);
		const superseded = page.filter((level) =>
			referencedIds(level[SEQ_PATH_EDGE.isPartOf]).some((id) => {
				const actuality = actualities.get(id);
				return actuality?.[SEQ_PATH_FIELD.machine] === key.machine && referencedIds(actuality[SEQ_PATH_EDGE.config]).includes(key.config);
			}),
		);
		for (const level of superseded) {
			const record = TracedLevelSchema.parse(level);
			await removeStoreReads(store, record[SEQ_PATH_FIELD.id], record[SEQ_PATH_FIELD.actuality]);
			const cleared = { [SEQ_PATH_FIELD.generatedKeys]: null, [SEQ_PATH_FIELD.recordsWhole]: null };
			await store.merge({ "@type": SEQ_PATH_LABEL, [SEQ_PATH_FIELD.id]: record[SEQ_PATH_FIELD.id], accessLevel: record.accessLevel, ...cleared });
		}
	}
}

/** Clears what the actualities of the config whose test subject is `config` hold of the features `selects` selects, so a run given --once
 *  runs them again in any state, and the features that read what they wrote: each such feature's record no longer states that it used its
 *  own file. Where `selects` is absent, it clears each actuality's digests, so every feature runs again. */
export async function forgetConfig(store: IQuadStore, config: string, selects?: (path: string) => boolean): Promise<void> {
	const all = await readUpTo(
		store,
		{ label: SEQ_PATH_LABEL, filters: equalTo({ [SEQ_PATH_FIELD.actualityLevel]: EVENT_TYPE.actuality }), accessLevel: AccessQuery.all },
		MAX_PAGE_ROWS,
	);
	const ofConfig = all.filter((vertex) => referencedIds(vertex[SEQ_PATH_EDGE.config]).includes(config)).map((vertex) => ActualityLevelSchema.parse(vertex));
	for (const actuality of ofConfig) {
		if (selects === undefined) {
			if (actuality[SEQ_PATH_FIELD.digest] !== undefined)
				await store.merge({ "@type": SEQ_PATH_LABEL, [SEQ_PATH_FIELD.id]: actuality[SEQ_PATH_FIELD.id], accessLevel: actuality.accessLevel, [SEQ_PATH_FIELD.digest]: null });
			continue;
		}
		const within = [{ predicate: SEQ_PATH_FIELD.actuality, operator: "startsWith" as const, value: levelsOf(actuality[SEQ_PATH_FIELD.actuality]) }];
		const features = await readUpTo(
			store,
			{ label: SEQ_PATH_LABEL, filters: [...within, ...equalTo({ [SEQ_PATH_FIELD.actualityLevel]: EVENT_TYPE.feature })], accessLevel: AccessQuery.all },
			MAX_PAGE_ROWS,
		);
		for (const feature of features) {
			const path = feature[SEQ_PATH_FIELD.path];
			if (typeof path !== "string" || !selects(path)) continue;
			const used = referencedIds(feature[SEQ_PATH_EDGE.used]);
			const versions = await recordsNamed(
				store,
				used.map((id) => ({ label: SOURCE_VERSION_LABEL, id })),
				AccessQuery.all,
			);
			const own = used.filter((id) => SourceVersionSchema.parse(versions.get(curieOf({ label: SOURCE_VERSION_LABEL, id }))).source === path);
			const id = String(feature[SEQ_PATH_FIELD.id]);
			for (const version of own) await store.remove({ label: SEQ_PATH_LABEL, id, edge: { rel: LinkRelations.USED.rel, to: { label: SOURCE_VERSION_LABEL, id: version } } });
		}
	}
}
