/**
 * Reads a config's evidence from the records store: its last actuality on one machine's class under one set of conditions, and the trace of
 * each feature as the last actuality that ran it recorded it. A run given --once leaves the features that hold as they were, so a feature's
 * trace is read from the actuality that last ran it.
 */
import { runEngineWrite } from "../../records/domains/engine-writes.js";
import { RECORDS_STORE_BOUND } from "../../records/domains/suite.js";
import * as z from "zod";
import { AccessQuery } from "../../domains/access-levels.js";
import { RECORDED_STATUS, EVENT_TYPE } from "../../domains/protocol.js";
import { SEQ_PATH_LABEL, SOURCE_VERSION_LABEL, STORE_READ_LABEL } from "../../domains/record-labels.js";
import { MAX_PAGE_ROWS } from "../../domains/counted-pages.js";
import { pageBound } from "../../steps/domains/quad-types.js";
import type { IQuadLayer, IQuadStore } from "../../steps/ports.js";
import { QuadStore, newStoreChain } from "../../steps/pipelines/quad-store.js";
import { mapDefinitionsToDomains } from "../../domains/domains.js";
import { readDeclarationsOf } from "../../records/derivations/read-records.js";
import type { TResolveOrigin } from "../../domains/declared-at.js";
import { equalTo, readOneOver, readUpTo, recordsNamed } from "../../records/pipelines/record-reads.js";
import { curieOf, keptLevel, referencedIds } from "../../records/domains/unit.js";
import { LinkRelations } from "../../domains/link-relations.js";
import { FEATURE_SEPARATOR, SEQ_PATH_EDGE, SEQ_PATH_FIELD } from "../domains/seq-path.js";
import { ExternalSchema, OUTSIDE_STORE, WrittenSchema, type TExternal, type TFeatureTrace, type TWritten } from "../domains/feature-trace.js";
import { EVIDENCE_DEFINITIONS, type TEvidenceKey, type TRecordedEvidence, type TRecordedFeature, type TTraceKey, type TTracedLevel } from "../domains/recorded-evidence.js";
import { SourceVersionSchema, STORE_READ_EDGE, STORE_READ_FIELD, StoreReadSchema, type TStoreRead } from "../domains/trace-records.js";

/** Returns a store over `layer` that reads and writes the records of a config's evidence (`EVIDENCE_DEFINITIONS`). A process that holds no actuality, such as a launcher, reads and writes a repository's
 *  store through it. */
export function evidenceStoreOver(layer: IQuadLayer, resolve: TResolveOrigin): IQuadStore {
	const declarations = readDeclarationsOf(mapDefinitionsToDomains(EVIDENCE_DEFINITIONS, resolve));
	return new QuadStore(newStoreChain(), undefined, () => declarations, undefined, layer);
}

/** The actualities one read of an evidence's history reads at a time, newest first. */
const ACTUALITY_PAGE = 20;

/** A feature's level record as the evidence reads it. A record of a feature that ran without a trace states no `generatedKeys`. */
const FeatureLevelSchema = z.object({
	[SEQ_PATH_FIELD.id]: z.string(),
	[SEQ_PATH_FIELD.actuality]: z.string(),
	[SEQ_PATH_FIELD.path]: z.string(),
	[SEQ_PATH_FIELD.stepText]: z.string(),
	[SEQ_PATH_FIELD.actionStatus]: z.string(),
	[SEQ_PATH_FIELD.generatedAtTime]: z.string(),
	[SEQ_PATH_FIELD.endedAtTime]: z.string(),
	[SEQ_PATH_FIELD.steps]: z.number().int(),
	[SEQ_PATH_FIELD.generatedKeys]: z.string().optional(),
	[SEQ_PATH_FIELD.untestedLine]: z.string().optional(),
	[SEQ_PATH_FIELD.untestedWhy]: z.string().optional(),
});

/** The latest actuality as the evidence reads it: its record's id, its actuality feature, its outcome, when it ended where it
 *  ended, its config, and its digests where they aren't cleared. */
const ActualityLevelSchema = z.object({
	[SEQ_PATH_FIELD.id]: z.string(),
	[SEQ_PATH_FIELD.actuality]: z.string(),
	[SEQ_PATH_FIELD.actionStatus]: z.string(),
	[SEQ_PATH_FIELD.endedAtTime]: z.string().optional(),
	[SEQ_PATH_FIELD.digest]: z.string().optional(),
	[SEQ_PATH_FIELD.external]: z.string().optional(),
});

/** The start of the actuality feature of each level of the actuality whose own record states `actuality`. */
const levelsOf = (actuality: string): string => `${actuality.slice(0, actuality.lastIndexOf(FEATURE_SEPARATOR))}${FEATURE_SEPARATOR}`;

/** The number of a level's feature in its actuality, from the actuality feature its record states. */
const featureNumOf = (actuality: string): number => Number(actuality.slice(actuality.lastIndexOf(FEATURE_SEPARATOR) + FEATURE_SEPARATOR.length));

/** The traced level records one read reads at a time. */
const TRACED_LEVEL_PAGE = 100;
/** Returns what a trace's JSON text states of what features wrote, or nothing where the record states none. */
const writtenIn = (text: string | undefined): TWritten => (text === undefined ? {} : WrittenSchema.parse(JSON.parse(text)));

/** Returns two features of one file, `later` having run after `earlier`, as the file's: what either read, apart from what the file wrote itself, and the last each wrote under each key. The file passed where both did. */
function ofOneFile(earlier: TRecordedFeature, later: TRecordedFeature): TRecordedFeature {
	const { path } = earlier.trace;
	const used = { ...earlier.trace.used };
	for (const [key, written] of Object.entries(later.trace.used)) {
		const { [path]: own, ...others } = written;
		if (own === undefined || Object.keys(others).length > 0) used[key] = { ...used[key], ...others };
	}
	return {
		trace: {
			...later.trace,
			passed: earlier.trace.passed && later.trace.passed,
			sources: { ...earlier.trace.sources, ...later.trace.sources },
			used,
			generated: { ...earlier.trace.generated, ...later.trace.generated },
			untested: earlier.trace.untested ?? later.trace.untested,
		},
		names: [...earlier.names, ...later.names],
		status: earlier.status === RECORDED_STATUS.completed ? later.status : earlier.status,
		steps: earlier.steps + later.steps,
		tookMs: earlier.tookMs + later.tookMs,
	};
}

/** The refusal of a store read the store didn't remove, which names the feature's level record and the store's reason. */
export const storeReadKeptRefusal = (level: string, why: string): string => `a store read of the superseded feature record ${level} wasn't removed: ${why}`;

/** The refusal of a store that holds more traced level records than one removal of superseded traces reads. */
export const tracedLevelsOverRefusal = (held: number): string =>
	`the store holds ${held} feature records with a trace, more than the ${MAX_PAGE_ROWS} that a removal of superseded traces reads. Remove the store's file, so the next actuality records each feature again.`;

/** A config's evidence in one records store. */
export class RecordedEvidence {
	constructor(private readonly store: IQuadStore) {}

	/** Reads the actualities of `key`, the last written first, from the `offset`th. An actuality's record is written again at its end, so one
	 *  that started after another ended is read first, whether or not it ended. */
	private async actualitiesOf(key: TEvidenceKey, offset: number) {
		return (
			await this.store.readRecords({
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
	}

	// C-DECISION: a feature's store reads are read whole, a page at a time, up to as many as a store of records holds: its trace is what a rerun is decided from,
	// and refusing a trace that haibun wrote left its config unable to start. They are read by their link to the feature's level record through a
	// filter, since a store that serves a graph reads quads by a link up to a ceiling.
	/** Reads each store read of the feature whose level record is `level`. */
	private async storeReadsOf(level: string): Promise<TStoreRead[]> {
		return (
			await readUpTo(
				this.store,
				{ label: STORE_READ_LABEL, filters: equalTo({ [STORE_READ_EDGE.isPartOf]: level }), sortOrder: "asc", accessLevel: AccessQuery.all },
				RECORDS_STORE_BOUND,
			)
		).map((read) => StoreReadSchema.parse(read));
	}

	/** Reads the traced features of the actuality whose own record states `actuality`, each with its trace, in the order it ran them. */
	private async tracedFeaturesOf(actuality: string): Promise<TRecordedFeature[]> {
		const prefix = levelsOf(actuality);
		const within = [{ predicate: SEQ_PATH_FIELD.actuality, operator: "startsWith" as const, value: prefix }];
		const levels = await readUpTo(
			this.store,
			{ label: SEQ_PATH_LABEL, filters: [...within, ...equalTo({ [SEQ_PATH_FIELD.actualityLevel]: EVENT_TYPE.feature })], accessLevel: AccessQuery.all },
			MAX_PAGE_ROWS,
		);
		const traced = levels.filter((level) => level[SEQ_PATH_FIELD.generatedKeys] !== undefined);
		if (traced.length === 0) return [];
		const versions = await recordsNamed(
			this.store,
			traced.flatMap((level) => referencedIds(level[SEQ_PATH_EDGE.used]).map((id) => ({ label: SOURCE_VERSION_LABEL, id }))),
			AccessQuery.all,
		);
		const reads = new Map<string, TStoreRead[]>();
		for (const level of traced) reads.set(String(level[SEQ_PATH_FIELD.id]), await this.storeReadsOf(String(level[SEQ_PATH_FIELD.id])));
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
					used: Object.fromEntries((reads.get(record[SEQ_PATH_FIELD.id]) ?? []).map((read) => [read.key, writtenIn(read.writtenBy)])),
					generated: writtenIn(record[SEQ_PATH_FIELD.generatedKeys]),
					untested: line === undefined || why === undefined ? undefined : { line, why },
				};
				const tookMs = Date.parse(record[SEQ_PATH_FIELD.endedAtTime]) - Date.parse(record[SEQ_PATH_FIELD.generatedAtTime]);
				return { trace, names: [record[SEQ_PATH_FIELD.stepText]], status, steps: record[SEQ_PATH_FIELD.steps], tookMs };
			});
	}

	/** Returns a config's evidence under `key` as the store holds it, or undefined where its latest actuality didn't end, its digests were
	 *  cleared, or none of its features ran with a trace: an actuality that ended in an error, or ran no feature, isn't evidence about the
	 *  state. Each feature `wanted` names is read from the actuality that last ran it, reading back through the actualities of `key` that ended,
	 *  newest first, until each is found or none is left. */
	async read(key: TEvidenceKey, wanted: readonly string[]): Promise<TRecordedEvidence | undefined> {
		const [latest] = await this.actualitiesOf(key, 0);
		const ended = latest?.[SEQ_PATH_FIELD.endedAtTime];
		const digest = latest?.[SEQ_PATH_FIELD.digest];
		if (latest === undefined || ended === undefined || digest === undefined) return undefined;
		const found = new Map<string, TRecordedFeature>();
		const missing = () => wanted.some((path) => !found.has(path));
		const take = async (actuality: z.infer<typeof ActualityLevelSchema>) => {
			const files = new Map<string, TRecordedFeature>();
			for (const feature of await this.tracedFeaturesOf(actuality[SEQ_PATH_FIELD.actuality])) {
				const earlier = files.get(feature.trace.path);
				files.set(feature.trace.path, earlier === undefined ? feature : ofOneFile(earlier, feature));
			}
			for (const [path, file] of files) if (!found.has(path)) found.set(path, file);
		};
		await take(latest);
		if (found.size === 0) return undefined;
		// The actualities before the latest that ended are read, a page at a time, while a feature `wanted` names isn't found.
		for (let offset = 1; missing(); offset += ACTUALITY_PAGE) {
			const page = await this.actualitiesOf(key, offset);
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
	private async mergeLatest(key: TEvidenceKey, fields: Record<string, unknown>): Promise<void> {
		const [latest] = await this.actualitiesOf(key, 0);
		if (latest === undefined) return;
		await runEngineWrite(() => this.store.merge({ "@type": SEQ_PATH_LABEL, [SEQ_PATH_FIELD.id]: latest[SEQ_PATH_FIELD.id], accessLevel: keptLevel(), ...fields }));
	}

	/** Clears the digests of the latest actuality of `key`, so it isn't evidence about the state: its dependencies changed while it ran. */
	forgetLatest(key: TEvidenceKey): Promise<void> {
		return this.mergeLatest(key, { [SEQ_PATH_FIELD.digest]: null });
	}

	/** States on the latest actuality of `key` the digest of each directory outside the repository its steppers keep, as it left them. */
	stateExternal(key: TEvidenceKey, external: TExternal): Promise<void> {
		return this.mergeLatest(key, { [SEQ_PATH_FIELD.external]: JSON.stringify(external) });
	}

	/** Reads the level records `ids` name, each by its id, with one read. */
	private async levelsNamed(ids: readonly string[]): Promise<Record<string, unknown>[]> {
		if (ids.length === 0) return [];
		return (await this.store.readRecords({ label: SEQ_PATH_LABEL, named: [...ids], bound: pageBound(ids.length), skipCount: true, accessLevel: AccessQuery.all })).vertices;
	}

	/** Removes each store read of the feature whose level record is `level`. */
	private async removeStoreReads(level: string): Promise<void> {
		const reads = await this.storeReadsOf(level);
		const removed = await runEngineWrite(() => this.store.removeMany(reads.map(({ id }) => ({ label: STORE_READ_LABEL, id }))));
		for (const one of removed) if ("refused" in one) throw new Error(storeReadKeptRefusal(level, one.refused));
	}

	/** Reads the level record of each feature that states a trace: one with a store read of what earlier features left outside the store, which every trace holds. Throws where the
	 *  store holds more than `MAX_PAGE_ROWS` of them. */
	private async tracedLevels(): Promise<Record<string, unknown>[]> {
		const reads = await readOneOver(
			this.store,
			{ label: STORE_READ_LABEL, filters: equalTo({ [STORE_READ_FIELD.key]: OUTSIDE_STORE }), accessLevel: AccessQuery.all },
			MAX_PAGE_ROWS,
		);
		if (reads.length > MAX_PAGE_ROWS) throw new Error(tracedLevelsOverRefusal(reads.length));
		return this.levelsNamed([...new Set(reads.flatMap((read) => referencedIds(read[STORE_READ_EDGE.isPartOf])))]);
	}

	/**
	 * Removes the trace of each earlier level record of each feature `latest` records, among the actualities of `key`: its store reads and
	 * what it generated. A config's evidence reads a feature's trace from the actuality that last ran
	 * it with one, so an earlier trace is never read again, whether the later feature passed or failed. An earlier record keeps its other
	 * fields, the versions of the sources it used and its assertions. A record without a trace is read as a feature that ran without one, which
	 * runs again, so the evidence of the config's other conditions doesn't state a trace the store no longer holds. The records with a trace
	 * are read by one store read each of them holds, through the store's paged read, so the removal reads the traces the store holds and
	 * not every level record. Throws where the store holds more than `MAX_PAGE_ROWS` of them.
	 */
	async removeSupersededTraces(key: TTraceKey, latest: readonly TTracedLevel[]): Promise<void> {
		if (latest.length === 0) return;
		const [paths, own] = [new Set(latest.map(({ path }) => path)), new Set(latest.map(({ id }) => id))];
		const earlier = (await this.tracedLevels()).filter((level) => !own.has(String(level[SEQ_PATH_FIELD.id])) && paths.has(String(level[SEQ_PATH_FIELD.path])));
		for (let from = 0; from < earlier.length; from += TRACED_LEVEL_PAGE) {
			const page = earlier.slice(from, from + TRACED_LEVEL_PAGE);
			const actualities = new Map(
				(await this.levelsNamed([...new Set(page.flatMap((level) => referencedIds(level[SEQ_PATH_EDGE.isPartOf])))])).map((actuality) => [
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
				const id = String(level[SEQ_PATH_FIELD.id]);
				await this.removeStoreReads(id);
				const cleared = { [SEQ_PATH_FIELD.generatedKeys]: null };
				await runEngineWrite(() => this.store.merge({ "@type": SEQ_PATH_LABEL, [SEQ_PATH_FIELD.id]: id, accessLevel: keptLevel(), ...cleared }));
			}
		}
	}

	/** Clears what the actualities of the config whose test subject is `config` hold of the features `selects` selects, so a run given --once
	 *  runs them again in any state, and the features that read what they wrote: each such feature's record no longer states that it used its
	 *  own file. Where `selects` is absent, it clears each actuality's digests, so every feature runs again. */
	async forgetConfig(config: string, selects?: (path: string) => boolean): Promise<void> {
		const all = await readUpTo(
			this.store,
			{ label: SEQ_PATH_LABEL, filters: equalTo({ [SEQ_PATH_FIELD.actualityLevel]: EVENT_TYPE.actuality }), accessLevel: AccessQuery.all },
			MAX_PAGE_ROWS,
		);
		const ofConfig = all.filter((vertex) => referencedIds(vertex[SEQ_PATH_EDGE.config]).includes(config)).map((vertex) => ActualityLevelSchema.parse(vertex));
		for (const actuality of ofConfig) {
			if (selects === undefined) {
				if (actuality[SEQ_PATH_FIELD.digest] !== undefined)
					await runEngineWrite(() =>
						this.store.merge({ "@type": SEQ_PATH_LABEL, [SEQ_PATH_FIELD.id]: actuality[SEQ_PATH_FIELD.id], accessLevel: keptLevel(), [SEQ_PATH_FIELD.digest]: null }),
					);
				continue;
			}
			const within = [{ predicate: SEQ_PATH_FIELD.actuality, operator: "startsWith" as const, value: levelsOf(actuality[SEQ_PATH_FIELD.actuality]) }];
			const features = await readUpTo(
				this.store,
				{ label: SEQ_PATH_LABEL, filters: [...within, ...equalTo({ [SEQ_PATH_FIELD.actualityLevel]: EVENT_TYPE.feature })], accessLevel: AccessQuery.all },
				MAX_PAGE_ROWS,
			);
			for (const feature of features) {
				const path = feature[SEQ_PATH_FIELD.path];
				if (typeof path !== "string" || !selects(path)) continue;
				const used = referencedIds(feature[SEQ_PATH_EDGE.used]);
				const versions = await recordsNamed(
					this.store,
					used.map((id) => ({ label: SOURCE_VERSION_LABEL, id })),
					AccessQuery.all,
				);
				const own = used.filter((id) => SourceVersionSchema.parse(versions.get(curieOf({ label: SOURCE_VERSION_LABEL, id }))).source === path);
				const id = String(feature[SEQ_PATH_FIELD.id]);
				for (const version of own)
					await runEngineWrite(() => this.store.remove({ label: SEQ_PATH_LABEL, id, edge: { rel: LinkRelations.USED.rel, to: { label: SOURCE_VERSION_LABEL, id: version } } }));
			}
		}
	}
}
