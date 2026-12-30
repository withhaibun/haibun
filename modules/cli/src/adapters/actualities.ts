/**
 * A group's evidence and its actualities file. The repository's store of records holds the evidence: the records of each actuality and
 * its features, keyed by the class of machine and the way of running the group, with each feature's trace and the digest of each
 * dependency the actuality read. A verification reads the store read-only and carries what it holds of its conditions, so a launcher
 * hands the evidence to the process it starts with the verification.
 *
 * The actualities file is written beside the group's configuration and committed with the code. For each class of machine and each way
 * of running the group, it holds the lines of the records of the actuality and its features, each duration in tenths of a second. An
 * entry changes only where an outcome or a duration changes, so the file's git history holds the series of actualities and their
 * durations at each change. A git merge combines two branches' files entry by entry through `haibun-merge-actualities`, which
 * `haibun-install-hooks` registers with each checkout's hooks, so branches that ran the same group merge without a conflict.
 *
 * An actuality is evidence about the state it read. The CLI's --once option skips a group whose last actuality passed where
 * every dependency holds the digest it held then, and runs a group that failed, so a person can retry a failure. It doesn't skip a
 * run that stays after its features end, such as a launched instance or a service, since that run serves what they start.
 * InstanceStepper's startRun refuses a run in both cases, because an agent's second run over unchanged features is a loop.
 * An actuality of statements or a rehearsal doesn't verify the group against a state, and writes neither the store nor the file. */
import { RECORDS_STORE_FILE } from "@haibun/core/lib/records/domains/suite.js";
import nodeFS from "node:fs";
import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { TEST_SUBJECT_KIND } from "@haibun/core/lib/domains/earl.js";
import { runSubject } from "./run-subject.js";
import { isDeepStrictEqual } from "node:util";
import * as z from "zod";
import type { TSpecl } from "@haibun/core/lib/actuality.js";
import { DirFilterSchema, type TRunPolicyConfig } from "@haibun/core/run-policy/domains/run-policy.js";
import { BASE_PREFIX, EVENT_TYPE, NDJSON, PORT_OFFSET, RECORDED_STATUS, STAY, type TExecutorResult, type TRecordedStatus } from "@haibun/core/lib/domains/protocol.js";
import {
	ACTUALITIES_FILE,
	dependencyRoots,
	dependencyState,
	featureSources,
	repositoryTop,
	rootHashes,
	sameSourceKeyRefusal,
	sourcesDigest,
} from "@haibun/core/lib/adapters/dependency-state.js";
import { listedFiles } from "@haibun/core/lib/adapters/listed-files.js";
import { CONFIG_JSON } from "../domains/config-file.js";
import { sourceReachIn } from "@haibun/core/lib/adapters/source-reach.js";
import { expandedBackgrounds } from "@haibun/core/lib/actuality/adapters/expanded-backgrounds.js";
import type { TModuleOptions } from "@haibun/core/lib/world.js";
import type { TSettingText } from "@haibun/core/lib/domains/base-options.js";
import { workerPool } from "@haibun/core/lib/workers/adapters/piscina-pool.js";
import { SEQ_PATH_FIELD, StepLineSchema, stepLine } from "@haibun/core/lib/seq-path.js";
import type { TLevelRecords } from "@haibun/core/lib/actuality/pipelines/move-actuality.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { BACKGROUND_LINES, DigestSchema, DigestTextSchema, FEATURE_SOURCE, sha256 } from "@haibun/core/lib/domains/digest.js";
import { CLI_SCHEMAS, SCHEMA_KEY, SCHEMA_PACKAGES, schemaHrefFor } from "@haibun/core/lib/adapters/schema-href.js";
import { ExternalSchema, type TEvidence, type TExternal } from "@haibun/core/lib/actuality/domains/feature-trace.js";
import { shouldProcess } from "@haibun/core/lib/actuality/adapters/feature-files.js";
import { externalState } from "./external-state.js";
import { RecordedEvidenceSchema, type TRecordedEvidence } from "@haibun/core/lib/actuality/domains/recorded-evidence.js";

/** How a group ran, as the file stores it: every feature passed, or one didn't. */
export type TGroupEnded = typeof RECORDED_STATUS.completed | typeof RECORDED_STATUS.failed;

/** A level's record as the file holds it: its line without the instants it began and ended, its duration in tenths of a
 *  second, so two actualities whose durations round to the same tenth write the same line, and its record's digests. The
 *  line of an actuality that didn't reach its features or whose outcome was cleared doesn't hold its digests. */
const LevelLineSchema = StepLineSchema.omit({ began: true, ended: true }).extend({ tookMs: z.number(), digest: DigestSchema.optional() });
/** A feature's line, with the number of steps it ran. Its trace and why it ran are evidence, which the repository's store holds. */
const FeatureLineSchema = LevelLineSchema.extend({ steps: z.number().int() });
/** An actuality of a group: the lines of its own record and of each feature by its path. */
const ActualityEntrySchema = z.object({ actuality: LevelLineSchema, features: z.record(z.string(), FeatureLineSchema) });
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
 *  directory, the feature filter, the options, the module options, the environment the configuration states, the policy and the
 *  steppers added beyond the configuration. verificationOf reads the dependency state through the configuration, the bases and the
 *  working directory. actualityConditions derives the key from every condition except the bases, the working directory, the
 *  environment, which the configuration and the module options state already, and PER_ACTUALITY_OPTIONS, with the configuration path
 *  relative to the top of its repository. */
type TActualityConditions = {
	configPath: string;
	specl: TSpecl;
	bases: readonly string[];
	cwd: string;
	filter: readonly string[];
	options: Record<string, unknown>;
	moduleOptions: TModuleOptions;
	/** Each variable the configuration's `.env` file and `env` state, at the value a run reads: the shell's where the shell states it. */
	environment: Readonly<Record<string, string>>;
	policy?: TRunPolicyConfig;
	withSteppers?: readonly string[];
	/** The directories the config's steppers keep outside the repository's tracked files, by path from the working directory. */
	externalDirectories: readonly string[];
	/** The text a digest states of a setting's value: the value with each secret it holds obscured. */
	settingText: TSettingText;
};

/** Options that vary per actuality without changing what runs or what it reports. actualityConditions leaves them out of the key.
 *  KEY names an actuality, STAY keeps the process up afterwards, ONCE has the CLI read the file first, so the record of a run
 *  without it skips a run with it, as it does a run given --once, and NDJSON writes its events on its output beside its log. */
const PER_ACTUALITY_OPTIONS = new Set(["KEY", STAY, "ONCE", PORT_OFFSET, NDJSON]);

/** Serializes a value with its object keys sorted, so equal conditions produce equal text in any key order, and each text, number and boolean it holds as
 *  `stated` returns it by its key. */
const stable = (value: unknown, stated: (name: string, scalar: unknown) => unknown = (_, scalar) => scalar): string =>
	JSON.stringify(value, (name, v: unknown) => {
		if (v === null || typeof v !== "object") return stated(name, v);
		return Array.isArray(v) ? v : Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)));
	});

// C-DECISION: a digest of a run's settings is of their text with each secret obscured, as a scenario's digest is of its lines, since a short secret is found by
// digesting each value it can hold. A run given --once doesn't read that a secret changed, so whoever changes one runs its groups without --once.
/** The digest of settings, each value as `settingText` states it. */
const settingsDigest = (settings: unknown, settingText: TSettingText): string =>
	sha256(
		stable(settings, (name, scalar) => {
			const obscured = scalar === undefined || scalar === null ? undefined : settingText(name, String(scalar));
			return obscured === undefined || obscured === String(scalar) ? scalar : obscured;
		}),
	);

/** Returns a key that distinguishes one way of running a group from another. The key doesn't include the bases or the
 *  working directory. They determine the dependency roots, and the content of the roots determines the state. The
 *  configuration's path is the one the caller states, so a caller states it relative to the repository's top and the
 *  key is the same in every checkout. */
export function actualityConditions(c: Omit<TActualityConditions, "externalDirectories" | "environment">): string {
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
	return settingsDigest(keyed, c.settingText).slice(0, 16);
}

/** The separator of the bases an actuality's line states. */
export const BASES_SEPARATOR = ", ";
/** The encoding of an actualities file and of a verification handed over. */
const TEXT_ENCODING = "utf-8";

/** An actuality's place in the actualities file: the file, the machine, the conditions, the filter comma-joined, the digest of the
 *  present content of each dependency, the bases relative to the repository's top, comma-joined, which the actuality's line states,
 *  and each feature file's digest by its path. `digest` leaves the feature files out, so a change to one feature is a change to it alone. */
const VerificationSchema = z.object({
	file: z.string(),
	machine: z.string(),
	conditions: z.string(),
	filter: z.string(),
	/** The directories of features a run policy allows, and the access it allows there, where one is stated. */
	dirFilters: z.array(DirFilterSchema).optional(),
	digest: DigestSchema,
	bases: z.string(),
	sources: z.record(z.string(), z.string()),
	external: ExternalSchema,
	/** The keys of the external directories the config doesn't clear, which its features read as an earlier run left them. */
	inputs: z.array(z.string()),
	/** The keys of the bundle outputs each output file name names, by which a feature's trace states the sources of each file its pages loaded. */
	served: z.record(z.string(), z.array(z.string())),
	/** The file of the store of records of the configuration's repository, by its absolute path. */
	store: z.string(),
	/** What the store held of these conditions on this machine as the verification was read, where it held evidence of them. */
	recorded: RecordedEvidenceSchema.optional(),
});
export type TVerification = z.infer<typeof VerificationSchema>;

/** The backgrounds of a config's bases, as a reader of the lines they expand to takes them: the config by its file's URL, the digest of
 *  the module options and environment they load under, the digest of their sources and of each source those import, and what a worker
 *  loads them with: the bases by their absolute paths, the module options and the environment. */
export type TBackgroundsRead = { config: string; options: string; sources: string; bases: string[]; moduleOptions: TModuleOptions; environment: Record<string, string> };

/** A verification as `verificationOf` reads it: where the bases hold a background source, its digest states every source but the lines
 *  the backgrounds expand to, and `backgrounds` states what a reader of those lines takes. */
export type TDependenciesRead = TVerification & { backgrounds?: TBackgroundsRead };

/** The variable that states PORT_OFFSET. A worker that loads backgrounds doesn't hold it, so a run that moves its ports reads the lines a
 *  run that doesn't reads. */
const PORT_OFFSET_VARIABLE = `${BASE_PREFIX}${PORT_OFFSET}`;

/** Loads the backgrounds a verification states in a worker of their own, and returns the digest of the lines they expand to. */
export const expandedBackgroundsOf = ({ bases, moduleOptions, environment }: TBackgroundsRead): Promise<string> => expandedBackgrounds({ bases, moduleOptions, environment });

/** The name of a run that `v` verifies, by the digest of its conditions, the state of its dependencies and its features' sources, which a
 *  launcher names the process grants of its features by, so a run whose inputs hold as they were reads the grants found then. */
export const verifiedRunKey = (v: TVerification): string => sha256(stable({ machine: v.machine, conditions: v.conditions, digest: v.digest, sources: v.sources }));

/** Writes a verification to a file of its own in `dir`, for the process a launcher starts, and returns the file's path. */
export function handOver(v: TVerification, dir: string): string {
	const file = path.join(dir, `haibun-verification-${process.pid}-${randomUUID()}.json`);
	// The file holds what the handoff's schema states, so it holds neither the options nor the environment a read of backgrounds takes.
	nodeFS.writeFileSync(file, JSON.stringify(VerificationSchema.parse(v)));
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
 *  file records is relative to the top of the configuration's repository, so the file is the same in every checkout. A caller that passes `hashed` hashes each root once across its calls.
 *  Where the bases hold a background source, the digest leaves out the sources the backgrounds alone reach, and the result states the
 *  backgrounds, for a caller to hold the digest of the lines they expand to under `BACKGROUND_LINES`. Throws where a source has that key. */
export async function verificationOf(c: TActualityConditions, hashed = rootHashes()): Promise<TDependenciesRead | undefined> {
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
	const [file, machine, filter, bases] = [path.join(configDir, ACTUALITIES_FILE), machineKey(), c.filter.join(","), c.bases.map(fromTop).join(BASES_SEPARATOR)];
	const served = Object.fromEntries([...reach.served].map(([name, keys]) => [name, [...keys]]));
	const store = path.join(top, RECORDS_STORE_FILE);
	const verification = { file, machine, conditions, filter, dirFilters: c.policy?.dirFilters, digest, bases, sources: sources.digests, external, inputs, served, store };
	if (reach.backgrounds.size === 0) return verification;
	if (digest[BACKGROUND_LINES] !== undefined) throw new Error(sameSourceKeyRefusal(BACKGROUND_LINES));
	const environment = Object.fromEntries(Object.entries(c.environment).filter(([name]) => name !== PORT_OFFSET_VARIABLE));
	const backgrounds: TBackgroundsRead = {
		config: runSubject(path.resolve(c.cwd, c.configPath), TEST_SUBJECT_KIND.config).id,
		options: settingsDigest({ moduleOptions: c.moduleOptions, environment }, c.settingText),
		sources: sourcesDigest(reach.backgrounds, top),
		bases: c.bases.map((base) => path.resolve(c.cwd, base)),
		moduleOptions: c.moduleOptions,
		environment,
	};
	return { ...verification, backgrounds };
}

/** Returns the file of the store of records of the repository that holds `dir`, by its absolute path, or undefined where no git checkout
 *  holds `dir`. */
export async function recordsStoreAt(dir: string, hashed = rootHashes()): Promise<string | undefined> {
	const top = await repositoryTop(dir, hashed);
	return top === undefined ? undefined : path.join(top, RECORDS_STORE_FILE);
}

/** The statement that an actualities file doesn't parse, which the message names the file and its schema problems after. */
export const ACTUALITIES_FILE_INVALID = "isn't a valid actualities file, which lists actualities by machine and conditions";
/** The remedy closing the message for an actualities file that doesn't parse. */
export const ACTUALITIES_FILE_REMEDY = "Restore it from git or remove it.";

function readActualitiesRecord(file: string): { actualities: TActualityFile; schema?: string } {
	if (!nodeFS.existsSync(file) || nodeFS.statSync(file).size === 0) return { actualities: {} };
	const parsed = ActualityFileWithSchema.safeParse(JSON.parse(nodeFS.readFileSync(file, TEXT_ENCODING)));
	if (!parsed.success) throw new Error(`${file} ${ACTUALITIES_FILE_INVALID}: ${z.prettifyError(parsed.error)}. ${ACTUALITIES_FILE_REMEDY}`);
	const { [SCHEMA_KEY]: schema, ...actualities } = parsed.data;
	return { actualities, schema };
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

/** The statement that no git checkout holds the directory whose results a read names. */
export const noCheckoutRefusal = (directory: string): string => `${directory} isn't inside a git checkout, so it has no recorded results to read. Name a directory of a checkout.`;

/** A feature as a repository's actualities files record it: the config.json of its group, its path and name, its file, and how it ended in each
 *  actuality that ran it as its file is now. */
export type TRecordedFeature = { readonly config: string; readonly path: string; readonly name: string; readonly file: string; readonly ended: readonly TRecordedStatus[] };

// C-DECISION: an entry states its bases and not which config of its group ran, so each feature is of the group's own config, its config.json.
/** Returns each feature that the actualities files of the checkout holding `directory` record and that the checkout still holds. An actuality that
 *  ran a feature whose file was different states nothing of the feature as it is now. */
export async function recordedFeatures(directory: string): Promise<TRecordedFeature[]> {
	const hashed = rootHashes();
	const top = await repositoryTop(directory, hashed);
	if (top === undefined) throw new Error(noCheckoutRefusal(directory));
	const recorded = new Map<string, TRecordedFeature>();
	for (const at of listedFiles(top, [`:(glob)**/${ACTUALITIES_FILE}`])) {
		const file = path.join(top, at);
		const config = path.join(path.dirname(file), CONFIG_JSON);
		for (const { actuality, features } of Object.values(readActualities(file)).flatMap(Object.values<TActualityEntry>)) {
			const sources = await featureSources(actuality.text.split(BASES_SEPARATOR), top, hashed);
			for (const [feature, { text, status, digest }] of Object.entries(features)) {
				const present = sources?.digests[feature];
				const dir = sources?.dirs.find((features) => nodeFS.existsSync(path.join(path.dirname(features), feature)));
				if (present === undefined || dir === undefined) continue;
				const key = `${config} ${feature}`;
				const ended = [...(recorded.get(key)?.ended ?? []), ...(digest?.[FEATURE_SOURCE] === present ? [status] : [])];
				recorded.set(key, { config, path: feature, name: text, file: path.join(path.dirname(dir), feature), ended });
			}
		}
	}
	return [...recorded.values()];
}

/** The digest of each external directory the group's last actuality under these conditions on this machine left, as its launcher stated
 *  them in the store, or undefined where the store holds no such actuality or its launcher stated none. */
export const externalLeftAgainst = (v: TVerification): TExternal | undefined => v.recorded?.external;

/** Returns whether a feature's path is one the filter `filter`, its words separated by commas, selects. */
export const selectorOf =
	(filter: string) =>
	(at: string): boolean =>
		shouldProcess(at, EVENT_TYPE.feature, filter.split(","));

/** The features `v`'s filter and run policy select of the feature files that hold now, by path. */
export const selectedOf = (v: TVerification): string[] => Object.keys(v.sources).filter((at) => shouldProcess(at, EVENT_TYPE.feature, v.filter.split(","), v.dirFilters));

/** The entries of `record` under `keys`. */
const pick = (record: Readonly<Record<string, string>>, keys: readonly string[]): Record<string, string> =>
	Object.fromEntries(keys.flatMap((key) => (record[key] === undefined ? [] : [[key, record[key]]])));

/** Returns the group's last actuality under these conditions on this machine as evidence for a plan, as the store held it when `v` was
 *  read, or undefined where it held none. */
export const evidenceAgainst = (v: TVerification): TEvidence | undefined => (v.recorded === undefined ? undefined : evidenceFrom(v, v.recorded));

/** Returns a config's evidence for a plan from what its actualities recorded under `v`'s conditions on this machine: the features they
 *  ran, then each feature file it didn't that the filter selects; each feature's trace; what holds now, the store's contents unread; the
 *  outcome the last actuality recorded; and whether a feature was left untested. A feature whose file is gone stays listed, its source
 *  changed, so the features after it run again. */
export function evidenceFrom(v: TVerification, recorded: Pick<TRecordedEvidence, "features" | "outcome" | "age" | "external">): TEvidence {
	const ran = recorded.features.map(({ trace }) => trace.path);
	return {
		listed: [...ran, ...selectedOf(v).filter((at) => !ran.includes(at))],
		traces: recorded.features.map(({ trace }) => trace),
		present: { sources: v.sources, fingerprints: v.digest },
		outcome: recorded.outcome,
		untested: recorded.features.some(({ status }) => status === RECORDED_STATUS.untested),
		age: recorded.age,
		external: { recorded: pick(recorded.external ?? {}, v.inputs), present: pick(v.external, v.inputs) },
	};
}

/** Returns each feature of that last actuality as the store held it: its path, its status, its step count and its duration in
 *  milliseconds, so a run that skips the group can state the results that justify the skip. */
export const lastResultsAgainst = (v: TVerification): { path: string; names: readonly string[]; status: string; steps: number; tookMs: number }[] =>
	(v.recorded?.features ?? []).map(({ trace, names, status, steps, tookMs }) => ({ path: trace.path, names, status, steps, tookMs }));

/** Returns a level record's line as the file holds it, with `obscure` applied to any error text. Throws for a level that didn't end,
 *  since an actuality's levels have all ended when it records itself. */
function levelLine(record: Record<string, unknown>, obscure: (text: string) => string) {
	const { began: _began, ended: _ended, tookMs, ...line } = stepLine(record);
	if (tookMs === undefined)
		throw new Error(
			`the level ${String(record[SEQ_PATH_FIELD.id])} has no duration because it hasn't ended, and an actuality can be recorded only after all its levels have ended`,
		);
	const error = line.error === undefined ? undefined : obscure(line.error);
	return { ...line, ...(error === undefined ? {} : { error }), tookMs: Math.round(tookMs / 100) * 100, digest: DigestTextSchema.optional().parse(record[SEQ_PATH_FIELD.digest]) };
}

/** Returns an actuality's entry: the lines of its own record and of each feature's record by its path, with the feature's step count from
 *  its result and its own file's digest. Its own line states its bases relative to the repository's top in place of the bases its caller
 *  named. */
function entryOf(v: TVerification, result: TExecutorResult, levels: TLevelRecords, obscure: (text: string) => string): TActualityEntry {
	const records = [...levels.values()];
	const [own, ...others] = records.filter((record) => record[SEQ_PATH_FIELD.actualityLevel] === "actuality");
	if (own === undefined || others.length > 0)
		throw new Error(`an actuality must have exactly one record of its own among its level records, and ${others.length + (own ? 1 : 0)} were found`);
	const features = records.flatMap((record) => {
		if (record[SEQ_PATH_FIELD.actualityLevel] !== EVENT_TYPE.feature) return [];
		const ran = result.featureResults.find((feature) => feature.path === record[SEQ_PATH_FIELD.path]);
		if (ran === undefined)
			throw new Error(
				`the feature record ${String(record[SEQ_PATH_FIELD.id])} is for the path ${String(record[SEQ_PATH_FIELD.path])}, and the results have no feature with that path`,
			);
		const line = levelLine(record, obscure);
		const source = v.sources[ran.path];
		return [[ran.path, { ...line, digest: source === undefined ? line.digest : { ...line.digest, [FEATURE_SOURCE]: source }, steps: ran.steps.count }]];
	});
	return { actuality: { ...levelLine(own, obscure), text: v.bases }, features: Object.fromEntries(features) };
}

/** Writes an actuality under its conditions on this machine, in place of the entry it held. Each feature in `left`, which its plan left
 *  unrun, keeps the line its last actuality wrote, in the order that entry held. `obscure` scrubs error text before writing. */
export function recordActuality(v: TVerification, result: TExecutorResult, levels: TLevelRecords, left: readonly string[], obscure: (text: string) => string): void {
	const actualities = readActualities(v.file);
	const entry = entryOf(v, result, levels, obscure);
	const last = actualities[v.machine]?.[v.conditions]?.features;
	const features = last === undefined ? entry.features : withLeft(last, entry.features, left);
	writeActualities(
		v.file,
		{ ...actualities, [v.machine]: { ...actualities[v.machine], [v.conditions]: { ...entry, features } } },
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
 *  The merged dependencies differ from the state each branch read, so the line states none. */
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
