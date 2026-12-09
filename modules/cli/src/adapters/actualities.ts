/**
 * The actualities file: a group's last actuality, written beside the group's configuration and committed with the code. For
 * each class of machine and each way of running the group, it holds the lines of the records of the actuality and its
 * features, each duration in tenths of a second, and the actuality's own line holds the digest of each dependency it read. An
 * entry changes only where an outcome or a duration changes, so the file's git history holds the series of actualities and
 * their durations at each change. A git merge combines two branches' files entry by entry through `haibun-merge-actualities`,
 * which `haibun-install-hooks` registers with each checkout's hooks, so branches that ran the same group merge without a conflict.
 *
 * An actuality is evidence about the state it read. The CLI's --once option skips a group whose last actuality passed where
 * every dependency holds the digest it held then, and runs a group that failed, so a person can retry a failure. It doesn't skip a
 * run that stays after its features end, such as a launched instance or a service, since that run serves what they start.
 * InstanceStepper's startRun refuses a run in both cases, because an agent's second run over unchanged features is a loop.
 * An actuality of statements or a rehearsal doesn't verify the group against a state, and doesn't read or write the file.
 */
import nodeFS from "node:fs";
import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import * as z from "zod";
import type { TSpecl } from "@haibun/core/lib/actuality.js";
import type { TRunPolicyConfig } from "@haibun/core/run-policy/domains/run-policy.js";
import { EVENT_TYPE, NDJSON, PORT_OFFSET, RECORDED_STATUS, STAY, type TExecutorResult } from "@haibun/core/lib/domains/protocol.js";
import { ACTUALITIES_FILE, dependencyRoots, dependencyState, featureSources, repositoryTop, rootHashes } from "@haibun/core/lib/adapters/dependency-state.js";
import { sourceReachIn } from "@haibun/core/lib/adapters/source-reach.js";
import { workerPool } from "@haibun/core/lib/workers/adapters/piscina-pool.js";
import { SEQ_PATH_FIELD, StepLineSchema, stepLine } from "@haibun/core/lib/seq-path.js";
import type { TLevelRecords } from "@haibun/core/lib/actuality/pipelines/move-actuality.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { actualityDigest, DigestSchema, DigestTextSchema, FEATURE_SOURCE, sha256, type TDigest } from "@haibun/core/lib/domains/digest.js";
import { CLI_SCHEMAS, SCHEMA_KEY, SCHEMA_PACKAGES, schemaHrefFor } from "@haibun/core/lib/adapters/schema-href.js";
import { CauseSchema, UntestedSchema, type TCause, type TEvidence, type TExternal, type TFeatureTrace } from "@haibun/core/lib/actuality/domains/feature-trace.js";
import { shouldProcess } from "@haibun/core/lib/actuality/adapters/feature-files.js";
import { externalState } from "./external-state.js";

/** How a group ran, as the file stores it: every feature passed, or one didn't. */
export type TGroupEnded = typeof RECORDED_STATUS.completed | typeof RECORDED_STATUS.failed;

/** A level's record as the file holds it: its line without the instants it began and ended, its duration in tenths of a
 *  second, so two actualities whose durations round to the same tenth write the same line, and its record's digests. The
 *  line of an actuality that didn't reach its features or whose outcome was cleared doesn't hold its digests. */
const LevelLineSchema = StepLineSchema.omit({ began: true, ended: true }).extend({ tookMs: z.number(), digest: DigestSchema.optional() });
/** A feature's line, with the number of steps it ran, why it ran (its cause) and its trace (L5): each source it read with its digest, each
 *  store key it read with the feature that wrote what it read, each key it wrote, and whether each stepper whose steps acted declares that
 *  its effects stay in the store. */
const FeatureLineSchema = LevelLineSchema.extend({
	steps: z.number().int(),
	cause: CauseSchema,
	sources: z.record(z.string(), z.string()),
	used: z.record(z.string(), z.string()),
	generated: z.array(z.string()),
	recorded: z.boolean(),
	/** The line a feature stopped at and why, where it ended untested. */
	untested: UntestedSchema.optional(),
});
/** An actuality of a group: its filter, the digest of each directory its steppers keep outside the repository's tracked files as the
 *  actuality left it (by its path from the repository's top), and the lines of its own record and of each feature by its path. */
const ActualityEntrySchema = z.object({
	filter: z.string(),
	external: z.record(z.string(), z.string()),
	actuality: LevelLineSchema,
	features: z.record(z.string(), FeatureLineSchema),
});
type TActualityEntry = z.infer<typeof ActualityEntrySchema>;
/** The actualities of a group by the class of the machine they ran on, then by their conditions. An actuality on other
 *  hardware takes other durations, and a comparison across machines reports a difference a change didn't cause. */
const ActualityFileSchema = z.record(z.string(), z.record(z.string(), ActualityEntrySchema));
type TActualityFile = z.infer<typeof ActualityFileSchema>;
/** The JSON schema of a committed `actualities.json` file, holding an optional `$schema` beside each machine's entries. */
export const ActualityFileWithSchema = z.object({ [SCHEMA_KEY]: z.string().optional() }).catchall(z.record(z.string(), ActualityEntrySchema));

/** Returns a key for the class of this machine: its platform, its architecture, its core count and its processor model.
 *  The key describes the hardware and doesn't name the host or the user. */
export function machineKey(): string {
	const cpus = os.cpus();
	const model = itemAt(cpus, 0)
		.model.toLowerCase()
		.replace(/\((r|tm)\)/g, "")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "");
	return `${os.platform()}-${os.arch()}-${cpus.length}x-${model}`;
}

/** The conditions of an actuality of a group: the configuration path and its contents, the feature bases, the working
 *  directory, the feature filter, the options, the module options, the policy and the steppers added beyond the
 *  configuration. verificationOf reads the dependency state through the configuration, the bases and the working
 *  directory. actualityConditions derives the key from every condition except the bases, the working directory and
 *  PER_ACTUALITY_OPTIONS, with the configuration path relative to the top of its repository. */
type TActualityConditions = {
	configPath: string;
	specl: TSpecl;
	bases: readonly string[];
	cwd: string;
	filter: readonly string[];
	options: Record<string, unknown>;
	moduleOptions: Record<string, unknown>;
	policy?: TRunPolicyConfig;
	withSteppers?: readonly string[];
	/** The directories the config's steppers keep outside the repository's tracked files, by path from the working directory. */
	externalDirectories: readonly string[];
};

/** Options that vary per actuality without changing what runs or what it reports. actualityConditions leaves them out of the key.
 *  KEY names an actuality, STAY keeps the process up afterwards, ONCE has the CLI read the file first, so the record of a run
 *  without it skips a run with it, as it does a run given --once, and NDJSON writes its events on its output for a supervisor that
 *  reads them, so a supervised run and a run from a terminal read one record. */
const PER_ACTUALITY_OPTIONS = new Set(["KEY", STAY, "ONCE", PORT_OFFSET, NDJSON]);

/** Serializes a value with its object keys sorted, so equal conditions produce equal text in any key order. */
const stable = (value: unknown): string =>
	JSON.stringify(value, (_, v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));

/** Returns a key that distinguishes one way of running a group from another. The key doesn't include the bases or the
 *  working directory. They determine the dependency roots, and the content of the roots determines the state. The
 *  configuration's path is the one the caller states, so a caller states it relative to the repository's top and the
 *  key is the same in every checkout. */
export function actualityConditions(c: Omit<TActualityConditions, "externalDirectories">): string {
	const options = Object.fromEntries(Object.entries(c.options).filter(([k]) => !PER_ACTUALITY_OPTIONS.has(k)));
	const keyed = {
		configPath: c.configPath,
		specl: c.specl,
		filter: [...c.filter],
		options,
		moduleOptions: c.moduleOptions,
		policy: c.policy ?? null,
		withSteppers: c.withSteppers === undefined ? [] : [...c.withSteppers],
	};
	return sha256(stable(keyed)).slice(0, 16);
}

/** An actuality's place in the actualities file: the file, the machine, the conditions, the filter comma-joined, the digest of the
 *  present content of each dependency, the bases relative to the repository's top, comma-joined, which the actuality's line states,
 *  and each feature file's digest by its path. `digest` leaves the feature files out, so a change to one feature is a change to it alone. */
/** The encoding of an actualities file and of a verification handed over. */
const TEXT_ENCODING = "utf-8";

const VerificationSchema = z.object({
	file: z.string(),
	machine: z.string(),
	conditions: z.string(),
	filter: z.string(),
	digest: DigestSchema,
	bases: z.string(),
	sources: z.record(z.string(), z.string()),
	external: z.record(z.string(), z.string()),
	/** The keys of the external directories the config doesn't clear, which its features read as an earlier run left them. */
	inputs: z.array(z.string()),
});
type TVerification = z.infer<typeof VerificationSchema>;

/** The name of a run that `v` verifies, by the digest of its conditions, the state of its dependencies and its features' sources, which a
 *  launcher names the process grants of its features by, so a run whose inputs hold as they were reads the grants found then. */
export const verifiedRunKey = (v: TVerification): string => sha256(stable({ machine: v.machine, conditions: v.conditions, digest: v.digest, sources: v.sources }));

/** Writes a verification to a file of its own in `dir`, for the process a launcher starts, and returns the file's path. */
export function handOver(v: TVerification, dir: string): string {
	const file = path.join(dir, `haibun-verification-${process.pid}-${randomUUID()}.json`);
	nodeFS.writeFileSync(file, JSON.stringify(v));
	return file;
}

/** Reads the verification a launcher handed over in `file`, and removes the file, which this process alone reads. */
export function handedOver(file: string): TVerification {
	const v = VerificationSchema.parse(JSON.parse(nodeFS.readFileSync(file, TEXT_ENCODING)));
	nodeFS.rmSync(file);
	return v;
}

/** An empty record of the roots a caller hashes, which a caller that reads many groups passes to `verificationOf`. */
export { rootHashes };

/** Returns the present state of a group's dependencies with an actuality's place in the actualities file. Returns undefined where the
 *  state can't be read. A caller then runs the group without consulting the file and doesn't record it. Every path the
 *  file records is relative to the top of the configuration's repository, so the file is the same in every checkout. A caller that passes `hashed` hashes each root once across its calls. */
export async function verificationOf(c: TActualityConditions, hashed = rootHashes()): Promise<TVerification | undefined> {
	const configDir = path.dirname(path.resolve(c.configPath));
	const top = await repositoryTop(configDir, hashed);
	const roots = dependencyRoots(c.specl, c.bases, configDir, c.cwd);
	// The sources are read in a worker while git reads the feature files, and neither holds this process's event loop.
	const [sources, reach] = await Promise.all([featureSources(c.bases, c.cwd, hashed), sourceReachIn(workerPool(), c.specl, c.bases, c.cwd)]);
	const digest = sources === undefined ? undefined : await dependencyState(roots, reach, sources.dirs, hashed);
	if (top === undefined || sources === undefined || digest === undefined) return undefined;
	const fromTop = (at: string) => path.join(".", path.relative(top, path.resolve(c.cwd, at)));
	const conditions = actualityConditions({ ...c, configPath: fromTop(c.configPath) });
	const directories = c.externalDirectories.map((dir) => ({ key: fromTop(dir), directory: path.resolve(c.cwd, dir) }));
	const cleared = (c.specl.clears === undefined ? [] : c.specl.clears).map((at) => path.resolve(c.cwd, at));
	const inputs = directories.filter(({ directory }) => !cleared.includes(directory)).map(({ key }) => key);
	const external = externalState(directories);
	const [file, machine, filter, bases] = [path.join(configDir, ACTUALITIES_FILE), machineKey(), c.filter.join(","), c.bases.map(fromTop).join(", ")];
	return { file, machine, conditions, filter, digest, bases, sources: sources.digests, external, inputs };
}

/** The file as it is read: entries by machine and conditions, each parsed on its own, so an entry written before its lines stated their
 *  traces is read as missing evidence rather than failing the file. */
const ActualityFileReadSchema = z.object({ [SCHEMA_KEY]: z.string().optional() }).catchall(z.record(z.string(), z.unknown()));
/** The fields an entry and its features' lines state of their traces and causes, which an entry written before them doesn't hold. */
const TRACE_FIELDS: ReadonlySet<PropertyKey> = new Set(["sources", "used", "generated", "recorded", "cause", "external"]);
/** Whether an entry fails only where it and its features' lines don't hold those fields, as an entry written before traces. */
const statesTraceAlone = (error: z.ZodError): boolean =>
	error.issues.every((issue) => {
		const field = issue.path[issue.path.length - 1];
		return issue.code === "invalid_type" && issue.input === undefined && field !== undefined && TRACE_FIELDS.has(field);
	});
/** The files whose entries written before traces were reported in this process, so each is reported once. */
const reportedPredating = new Set<string>();

function readActualitiesRecord(file: string): { actualities: TActualityFile; schema?: string } {
	if (!nodeFS.existsSync(file) || nodeFS.statSync(file).size === 0) return { actualities: {} };
	const parsed = ActualityFileReadSchema.safeParse(JSON.parse(nodeFS.readFileSync(file, TEXT_ENCODING)));
	if (!parsed.success) throw new Error(`${file} doesn't hold actualities by machine and conditions: ${z.prettifyError(parsed.error)}. Restore it from git or remove it.`);
	const schema = typeof parsed.data.$schema === "string" ? parsed.data.$schema : undefined;
	const predating: string[] = [];
	const machines = Object.entries(parsed.data).flatMap(([machine, entries]): [string, TActualityFile[string]][] => {
		if (machine === SCHEMA_KEY || typeof entries !== "object" || entries === null) return [];
		const held = Object.entries(entries).flatMap(([conditions, entry]): [string, TActualityEntry][] => {
			const read = ActualityEntrySchema.safeParse(entry);
			if (read.success) return [[conditions, read.data]];
			if (!statesTraceAlone(read.error))
				throw new Error(`${file} doesn't hold actualities by machine and conditions: ${z.prettifyError(read.error)}. Restore it from git or remove it.`);
			predating.push(`${machine} ${conditions}`);
			return [];
		});
		return [[machine, Object.fromEntries(held)]];
	});
	if (predating.length > 0 && !reportedPredating.has(file)) {
		reportedPredating.add(file);
		console.warn(
			`${file}: ${predating.length} actualities don't state their features' traces, so they aren't evidence; the next run under each of their conditions writes it again.`,
		);
	}
	return { actualities: Object.fromEntries(machines), schema };
}

/** Reads the actualities file, or an empty record where the file doesn't exist or is empty, as git states the base of a file
 *  both sides added. Throws where it doesn't parse, since replacing it would lose the actualities of every machine it records. */
const readActualities = (file: string): TActualityFile => readActualitiesRecord(file).actualities;

/** Writes the actualities file with its machines and conditions in sorted order, so the file changes only when an entry
 *  changes. It writes the file beside itself and renames it over the file, so a run that reads it while another run of the
 *  group writes it reads the whole file, as it was before or after, and a write that stops partway leaves it as it was. */
function writeActualities(file: string, actualities: TActualityFile, schema: string | undefined): void {
	const sorted = <T>(record: Record<string, T>) => Object.fromEntries(Object.entries(record).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
	// The file is parsed as it is written, as it is when it is read, so it holds only what its schema states.
	const written = ActualityFileSchema.parse(actualities);
	const machines = Object.fromEntries(Object.entries(written).map(([machine, entries]) => [machine, sorted(entries)]));
	const payload = schema === undefined ? sorted(machines) : { [SCHEMA_KEY]: schema, ...sorted(machines) };
	const beside = `${file}.${process.pid}`;
	nodeFS.writeFileSync(beside, `${JSON.stringify(payload, null, "\t")}\n`);
	nodeFS.renameSync(beside, file);
}

/** Returns the last actuality of the group under these conditions on this machine, with the digests it read, or undefined where the
 *  file doesn't hold that actuality or its digests were cleared. */
function lastEntry(v: TVerification): (TActualityEntry & { read: TDigest }) | undefined {
	const entry = readActualities(v.file)[v.machine]?.[v.conditions];
	const read = entry?.actuality.digest;
	return entry === undefined || read === undefined ? undefined : { ...entry, read };
}

/** The digest of each external directory the group's last actuality under these conditions on this machine left, or undefined where the
 *  file holds no such actuality. */
export const externalLeftAgainst = (v: TVerification): TExternal | undefined => readActualities(v.file)[v.machine]?.[v.conditions]?.external;

/** Each feature's trace in an actuality's entry: the sources it read, what it read of the store, what it wrote there, and whether those
 *  are whole. A trace that isn't whole may have read what each feature listed before it wrote. */
const tracesOf = ({ features }: TActualityEntry): TFeatureTrace[] =>
	Object.entries(features).map(([at, { status, digest, sources, used, generated, recorded, untested }]) => ({
		path: at,
		passed: status === RECORDED_STATUS.completed,
		source: digest?.[FEATURE_SOURCE],
		sources,
		used,
		generated,
		recorded,
		untested,
	}));

/** The entries of `record` under `keys`. */
const pick = (record: Readonly<Record<string, string>>, keys: readonly string[]): Record<string, string> =>
	Object.fromEntries(keys.flatMap((key) => (record[key] === undefined ? [] : [[key, record[key]]])));

/** Returns the group's last actuality under these conditions on this machine as evidence for a plan, or undefined where the file doesn't
 *  hold that actuality: the features it ran, then each feature file it didn't that the filter selects; each feature's trace; what holds
 *  now, the store's contents unread; the outcome it recorded; and whether it left a feature untested. A feature whose file is gone stays
 *  listed, its source changed, so the features after it run again. */
export function evidenceAgainst(v: TVerification): TEvidence | undefined {
	const last = lastEntry(v);
	if (last === undefined) return undefined;
	const ran = Object.keys(last.features);
	const filter = v.filter === "" ? undefined : v.filter.split(",");
	const listed = [...ran, ...Object.keys(v.sources).filter((at) => !ran.includes(at) && shouldProcess(at, EVENT_TYPE.feature, filter))];
	const untested = Object.values(last.features).some(({ status }) => status === RECORDED_STATUS.untested);
	return {
		listed,
		traces: tracesOf(last),
		present: { sources: v.sources, fingerprints: v.digest, held: new Set() },
		outcome: last.actuality.status,
		untested,
		// X-DECISION: the age of an actuality is the time its group's file was last written, which the group's own runs alone write.
		age: nodeFS.statSync(v.file).mtimeMs,
		external: { recorded: pick(last.external, v.inputs), present: pick(v.external, v.inputs) },
	};
}

/** Returns each feature of that last actuality as the file holds it: its path, its status, its step count and its duration in
 *  milliseconds, so a run that skips the group can state the results that justify the skip. */
export function lastResultsAgainst(v: TVerification): { path: string; status: string; steps: number; tookMs: number }[] {
	const last = lastEntry(v);
	if (last === undefined) return [];
	return Object.entries(last.features).map(([featurePath, { status, steps, tookMs }]) => ({ path: featurePath, status, steps, tookMs }));
}

/** The lines of an actuality's entry that a supervisor's records of the same actuality state too: the actuality's outcome and digest, and the
 *  outcome of each feature by its path. */
export type TRecordedLines = { actuality: { status: string; digest: TDigest | undefined }; features: Record<string, string> };

/** Returns the last actuality of the group under these conditions on this machine as its lines state it, or undefined where the file doesn't
 *  hold that actuality, its digests were cleared, or it read other dependencies than `v` states, so an actuality that didn't record itself
 *  isn't read as the file's outcome. */
export function lastLinesAgainst(v: TVerification): TRecordedLines | undefined {
	const last = lastEntry(v);
	if (last === undefined || !isDeepStrictEqual(last.read, actualityDigest(v.digest))) return undefined;
	return { actuality: { status: last.actuality.status, digest: last.read }, features: Object.fromEntries(Object.entries(last.features).map(([at, { status }]) => [at, status])) };
}

/** Returns a level record's line as the file holds it, with `obscure` applied to any error text. Throws for a level that didn't end,
 *  since an actuality's levels have all ended when it records itself. */
function levelLine(record: Record<string, unknown>, obscure: (text: string) => string) {
	const { began: _began, ended: _ended, tookMs, ...line } = stepLine(record);
	if (tookMs === undefined) throw new Error(`the level ${String(record[SEQ_PATH_FIELD.id])} didn't end, and an actuality records itself once its levels have ended`);
	const error = line.error === undefined ? undefined : obscure(line.error);
	return { ...line, ...(error === undefined ? {} : { error }), tookMs: Math.round(tookMs / 100) * 100, digest: DigestTextSchema.optional().parse(record[SEQ_PATH_FIELD.digest]) };
}

/** Why each feature a run collected ran or didn't, by its path. */
type TCauses = Readonly<Record<string, TCause>>;

/** Returns an actuality's entry: the lines of its own record and of each feature's record by its path, with the feature's
 *  step count from its result. Its own line states its bases relative to the repository's top in place of the bases its
 *  caller named. */
function entryOf(v: TVerification, result: TExecutorResult, levels: TLevelRecords, causes: TCauses, obscure: (text: string) => string): TActualityEntry {
	const records = [...levels.values()];
	const [own, ...others] = records.filter((record) => record[SEQ_PATH_FIELD.actualityLevel] === "actuality");
	if (own === undefined || others.length > 0) throw new Error(`an actuality records one record of its own, and its levels hold ${others.length + (own ? 1 : 0)}`);
	const features = records.flatMap((record) => {
		if (record[SEQ_PATH_FIELD.actualityLevel] !== EVENT_TYPE.feature) return [];
		const ran = result.featureResults.find((feature) => feature.path === record[SEQ_PATH_FIELD.path]);
		if (ran === undefined) throw new Error(`the feature record ${String(record[SEQ_PATH_FIELD.id])} names ${String(record[SEQ_PATH_FIELD.path])}, which the results don't hold`);
		if (ran.trace === undefined) throw new Error(`the feature ${ran.path} ran without the digest of its dependencies, so it holds no trace for its actuality to record`);
		const cause = causes[ran.path];
		if (cause === undefined) throw new Error(`the feature ${ran.path} ran without a cause, so its actuality records no reason for it; plan each collected feature before it runs`);
		const line = levelLine(record, obscure);
		const source = v.sources[ran.path];
		return [
			[
				ran.path,
				{
					...line,
					digest: source === undefined ? line.digest : { ...line.digest, [FEATURE_SOURCE]: source },
					steps: ran.steps.count,
					cause,
					...ran.trace,
					...(ran.untested === undefined ? {} : { untested: ran.untested }),
				},
			],
		];
	});
	return { filter: v.filter, external: v.external, actuality: { ...levelLine(own, obscure), text: v.bases }, features: Object.fromEntries(features) };
}

/** Writes an actuality under its conditions on this machine, in place of the entry it held. Each feature ran for the cause in `causes`,
 *  and each feature in `left`, which its plan left unrun, keeps the line its last actuality wrote, in the order that entry held.
 *  `obscure` scrubs error text before writing. */
export function recordActuality(
	v: TVerification,
	result: TExecutorResult,
	levels: TLevelRecords,
	left: readonly string[],
	causes: TCauses,
	obscure: (text: string) => string,
): void {
	const actualities = readActualities(v.file);
	const entry = entryOf(v, result, levels, causes, obscure);
	const last = actualities[v.machine]?.[v.conditions]?.features;
	const features = last === undefined ? entry.features : withLeft(last, entry.features, left);
	writeActualities(
		v.file,
		{ ...actualities, [v.machine]: { ...actualities[v.machine], [v.conditions]: { ...entry, features } } },
		schemaHrefFor(v.file, SCHEMA_PACKAGES.cli, CLI_SCHEMAS.actualities),
	);
}

/** Writes the digest of each directory the steppers keep outside the repository, as `v` reads them once an actuality ended, to the
 *  entry the actuality recorded under its conditions. The directories change while features run, so an entry states them as the actuality left them. */
export function recordExternal(v: TVerification): void {
	const actualities = readActualities(v.file);
	const entry = actualities[v.machine]?.[v.conditions];
	if (entry === undefined) return;
	writeActualities(
		v.file,
		{ ...actualities, [v.machine]: { ...actualities[v.machine], [v.conditions]: { ...entry, external: v.external } } },
		schemaHrefFor(v.file, SCHEMA_PACKAGES.cli, CLI_SCHEMAS.actualities),
	);
}

/** The lines of the features an actuality ran, with the last line of each feature in `left`, in the order `last` held them and then the
 *  order they ran. */
function withLeft(last: TActualityEntry["features"], ran: TActualityEntry["features"], left: readonly string[]): TActualityEntry["features"] {
	const kept = { ...Object.fromEntries(Object.entries(last).filter(([at]) => left.includes(at))), ...ran };
	return Object.fromEntries([...new Set([...Object.keys(last), ...Object.keys(ran)])].flatMap((at) => (kept[at] === undefined ? [] : [[at, kept[at]]])));
}

/** Returns the three-way merge of an actualities file, entry by entry under each machine and conditions. An entry that one branch
 *  changed from the base takes that branch's line, and an entry that both branches changed alike takes that line. Where both
 *  branches changed an entry differently, the merge takes the current branch's line without its digests and keeps its durations.
 *  The merged dependencies differ from the state each branch read, so the next --once runs the group. */
export function mergeActualities(base: TActualityFile, current: TActualityFile, other: TActualityFile): TActualityFile {
	const machines = [...new Set([...Object.keys(current), ...Object.keys(other)])];
	return Object.fromEntries(
		machines.map((machine) => {
			const merged = Object.keys({ ...current[machine], ...other[machine] }).flatMap((conditions): [string, TActualityEntry][] => {
				const [held, kept, taken] = [base[machine]?.[conditions], current[machine]?.[conditions], other[machine]?.[conditions]];
				if (isDeepStrictEqual(kept, taken) || isDeepStrictEqual(held, taken)) return kept === undefined ? [] : [[conditions, kept]];
				if (isDeepStrictEqual(held, kept) || kept === undefined) return taken === undefined ? [] : [[conditions, taken]];
				const { digest: _digest, ...line } = kept.actuality;
				return [[conditions, { ...kept, actuality: line }]];
			});
			return [machine, Object.fromEntries(merged)];
		}),
	);
}

/** Merges the three actualities files git passes a merge driver: the base, the current branch's and the other branch's. Writes the
 *  merge over the current branch's file, which git reads as the result, preserving the `$schema` the merged files already state
 *  because git passes temporary paths rather than the file's real path in the repository. */
export function mergeActualityFiles(base: string, current: string, other: string): void {
	const [held, kept, taken] = [readActualitiesRecord(base), readActualitiesRecord(current), readActualitiesRecord(other)];
	const schema = kept.schema ?? taken.schema ?? held.schema;
	writeActualities(current, mergeActualities(held.actualities, kept.actualities, taken.actualities), schema);
}

/** Changes each actuality as `forget` states, so what it clears isn't evidence about a state, and keeps its durations. */
function forgetWhere(file: string, forget: (machine: string, conditions: string, entry: TActualityEntry) => void): void {
	const actualities = readActualities(file);
	for (const [machine, entries] of Object.entries(actualities)) for (const [conditions, entry] of Object.entries(entries)) forget(machine, conditions, entry);
	if (Object.keys(actualities).length > 0) writeActualities(file, actualities, schemaHrefFor(file, SCHEMA_PACKAGES.cli, CLI_SCHEMAS.actualities));
}

/** Clears the digests of an actuality under these conditions on this machine. An actuality that didn't reach its features
 *  isn't evidence about the state. */
export const forgetOutcome = (v: TVerification): void =>
	forgetWhere(v.file, (machine, conditions, entry) => {
		if (machine === v.machine && conditions === v.conditions) delete entry.actuality.digest;
	});

/** Clears what a group's actualities hold of the features `filter` selects, so they run again in any state. Without a filter, it clears
 *  each actuality's digests, so every feature runs again. With a filter, it clears the source digest of each feature the filter selects in
 *  every actuality, so a run given --once runs those features again, and the features that read what they wrote. */
export function forgetOutcomes(configDir: string, filter?: string): void {
	forgetWhere(path.join(configDir, ACTUALITIES_FILE), (_machine, _conditions, entry) => {
		if (filter === undefined) delete entry.actuality.digest;
		else
			for (const [at, line] of Object.entries(entry.features))
				if (shouldProcess(at, EVENT_TYPE.feature, filter.split(",")) && line.digest !== undefined) delete line.digest[FEATURE_SOURCE];
	});
}
