import * as z from "zod";
import type { TDeclaredSources } from "../../steps/domains/step-discovery.js";
import type { TActualityId } from "../../transport/domains/rpc-wire.js";
import type { TTag } from "../../domains/ttag.js";
import type { FeatureVariables } from "../pipelines/feature-variables.js";
import type { TCause, TFeatureEffects, TFeatureTrace, TRan, TRerun } from "./feature-trace.js";
import type { Prompter } from "../../prompts/pipelines/prompter.js";
import type { IEventLogger } from "../../steps/ports.js";
import type { TStepResult, TFeatureSteps } from "../../domains/protocol.js";
import {
	CONTINUE_AFTER_ERROR,
	INHERITED_OPTIONS,
	LOGIC_STEPPER,
	NDJSON,
	OPERATOR_HOSTS,
	READ_DIRECTORIES,
	STATE_DIRECTORY,
	READS_HOSTS,
	ShownLogLevelSchema,
	WRITE_DIRECTORIES,
} from "../../domains/protocol.js";
import type { Representations } from "../../records/domains/representations.js";
import type { TRecordNamespace, TRegisteredDomain } from "../../domains/resources.js";
import type { StepRegistry } from "../../steps/pipelines/step-registry.js";
import type { TFeature } from "./actuality.js";
import type { AStepper, TActorResolver } from "../../steps/domains/stepper.js";
import type { TActualityMachine } from "../machines/actuality.js";
import type { StepLevels } from "../machines/step-levels.js";
import type { TLevelRecords } from "../pipelines/move-actuality.js";
import type { TDigest } from "../../domains/digest.js";
import type { TClock, TProver, TRecordStatesPorts } from "../ports.js";
import type { THostPaths } from "../../domains/confine-path.js";
import type { TResolveOrigin } from "../../domains/declared-at.js";
import type { TDeclaredQuorum } from "../../domains/quorum.js";

export type TWorld = {
	tag: TTag;
	shared: FeatureVariables;
	runtime: TRuntime;
	prompter: Prompter;
	options: TBaseOptions;
	moduleOptions: TModuleOptions;
	/** The clock of actuality's events and records, which actuality's composition root builds. */
	clock: TClock;
	/** Resolves where declareDomain was called to the module's source, as its package names it, which actuality's composition root builds. */
	resolveOrigin: TResolveOrigin;
	/** The host's entries, by which a path a caller states is judged, which actuality's composition root builds. */
	hostPaths: THostPaths;
	/** The ports of the read of a record's staleness and held correction to the call in force, which the records' composition root builds.
	 *  X-DECISION: the world carries them, as it carries the clock, since a variable's path reads them and a pipeline doesn't import a root. */
	recordStatesPorts: TRecordStatesPorts;
	bases: TBase;
	domains: Record<string, TRegisteredDomain>;
	eventLogger: IEventLogger;
};

export type TRuntime = {
	/** The id of the actuality that owns the records in the store. Each call to this instance after the handshake states
	 *  this id. A stepper whose store keeps its records across processes replaces this id with the id that the store holds. */
	actualityId: TActualityId;
	/** The namespace of the records' IRIs. A stepper whose store serves its records under an application's namespace replaces
	 *  it with that namespace, which the application's served context binds. */
	records: TRecordNamespace;
	/** The origins at which this instance is reached, which its web server states as it is set up. It is empty where the instance doesn't serve any. */
	servedAt: readonly string[];
	/** The levels of actuality: every lifecycle event of a level that actuality emits is a move of this machine. */
	actuality: TActualityMachine;
	/** The records of actuality's levels by their events' id. A level's end extends its start's record. */
	levels: TLevelRecords;
	/** The digest of each source the features read, by the dependency root every feature reads or the stepper whose steps a feature runs,
	 *  which the actuality's record states, where the caller read them. */
	digest?: TDigest;
	/** The digest of each feature file by the path a feature is collected at, which a feature's trace states of the file it ran, where the
	 *  caller read them. */
	featureSources?: Readonly<Record<string, string>>;
	/** Returns the features a run given --once executes, in order, each with why, once the features `ran` have run again, where its caller plans them from the
	 *  features' last traces (`featuresToRun`). Actuality executes every feature as listed where it is unset. */
	featuresToRun?: (ran: readonly TRan[]) => readonly TRerun[];
	/** Each feature's trace from the actuality the plan read, so a feature whose trace shows it doesn't read a failed feature's output still runs. */
	featureTraces?: readonly TFeatureTrace[];
	/** Why each feature the process collected runs or doesn't, by its path, which the actuality's record and the unification state. */
	featureCauses?: Readonly<Record<string, TCause>>;
	/** The actor resolvers the steppers register, by name, which a card's tallies read. Actuality sets them as it registers its domains. */
	actorResolvers?: Readonly<Record<string, TActorResolver>>;
	/** The representation of each type that the steppers declare one for. Actuality sets them as it registers its domains. */
	representations?: Representations;
	/** The source that declares each step and each domain, which the Haibun stepper holds, and which their definitions link. */
	declaredSources?: TDeclaredSources;
	/** Generic keyed store for subsystem runtime state. */
	keys: Record<string, unknown>;
	backgrounds?: TFeature[];
	scenario?: string;
	feature?: string;
	/** The path of the feature file in progress, in the base it is read from, which a statement resolved while a feature runs reads. */
	currentFeaturePath?: string;
	/** The keys of the bundle outputs each output file name names, as the verification of the config read them, by which a feature's trace
	 *  states the sources of each file its pages loaded. */
	servedBundles?: Readonly<Record<string, readonly string[]>>;
	/** The trace of the feature in progress, in which its store records what it reads and writes, and its steps' dispatch what it runs. */
	featureEffects?: TFeatureEffects;
	/** The steps a reader can still read in full: the most recent the feature has run. */
	stepResults: TStepResult[];
	/** The reduction of the feature's steps so far: the count, the first start, the last end and the failed step. It is
	 *  updated as each step runs. */
	steps: TFeatureSteps;
	/** The last index allocated under each parent path, per direction. The next path under that parent counts from it. */
	seqPaths: Map<string, number>;
	/** The levels of the steps in progress that leave a record. */
	stepLevels: StepLevels;
	/** The steppers of this actuality. The Executor sets them, and the read of a step's arguments and domain coercion read them. */
	steppers?: AStepper[];
	/** Shared step registry. Set by Executor, used for dynamic step registration. */
	stepRegistry?: StepRegistry;
	/** The prover that proves every step. The stepper that supplies the logic engine sets it. */
	prover?: TProver;
	/** The quorum the stepper whose store enforces it declares (`declareQuorum`), which the dispatch gate reads. An instance that doesn't
	 *  declare one doesn't hold an action that runs only as an invoked change request's call. */
	quorum?: TDeclaredQuorum;
	/**
	 * Monotonic counter of the paths this host allocates for calls (`allocateCallPath` and `allocateSyntheticSeqPath` in
	 * host-id.ts). A call that doesn't act under a step, such as an MCP tool call, an RPC that doesn't state `under`, a step
	 * called by name, an urakata registration or a page's action, takes [hostId, SYNTHETIC_FEATURE_NUM, adHocSeq], which sorts
	 * apart from every feature path. A call under a step takes [...under, adHocSeq].
	 */
	adHocSeq?: number;
	/** Each value a stepper holds for actuality under its own name, which `getFromRuntime` reads. */
	[name: string]: unknown;
};

/** Returns the steppers that execute actuality's steps. The Executor sets them before a step runs. */
export function runSteppers(world: TWorld): AStepper[] {
	if (!world.runtime.steppers) throw new Error("world.runtime.steppers is unset. The Executor sets it when it starts executing features, so call runSteppers after that.");
	return world.runtime.steppers;
}

/** Returns each environment variable actuality declares with its value: an empty list where it declares zero variables. */
export const runEnvEntries = (world: TWorld): [string, string][] => (world.options.envVariables === undefined ? [] : Object.entries(world.options.envVariables));

/** Actuality's base options from the environment. The schema is strict, so it rejects an option the cli declares and this
 *  schema doesn't, rather than dropping it. */
export const BaseOptionsSchema = z.strictObject({
	DEST: z.string(),
	KEY: z.string().optional(),
	LOG_LEVEL: ShownLogLevelSchema,
	STAY: z.string().optional(),
	STEP_DELAY: z.number().optional(),
	/** How far each port actuality's steppers open is moved, so two runs of one config on one host open different ports. */
	PORT_OFFSET: z.number().int().nonnegative().optional(),
	/** Run a group only when one of its dependencies changed since it last passed. */
	ONCE: z.boolean().optional(),
	[CONTINUE_AFTER_ERROR]: z.boolean().optional(),
	/** Report actuality's events as NDJSON on stdout. */
	[NDJSON]: z.boolean().optional(),
	HOST_ID: z.number().optional(),
	/** The DID of this instance, from HAIBUN_SITE_KEY. `resolveSitePrincipal` reads it. */
	SITE_KEY: z.string().optional(),
	/** The module options a supervisor's environment passed to this run. */
	[INHERITED_OPTIONS]: z.array(z.string()).optional(),
	/** The directories whose files a step may read, and may write, by a path its caller states. Unset, a step opens no such file. */
	/** The root folder of what the instance keeps. Unset, each option of a folder of state takes its own default. */
	[STATE_DIRECTORY]: z.string().optional(),
	[READ_DIRECTORIES]: z.array(z.string()).optional(),
	[WRITE_DIRECTORIES]: z.array(z.string()).optional(),
	/** The hosts a run reaches beside those its config names. */
	[READS_HOSTS]: z.array(z.string()).optional(),
	/** The hosts the deployment's operator runs. Unset, the deployment states none. */
	[OPERATOR_HOSTS]: z.array(z.string()).optional(),
	/** The storage stepper that holds a run's files. Unset, the one loaded storage stepper. */
	STORAGE: z.string().optional(),
	/** A policy of runs, as "place dir:access[,dir:access]". */
	RUN_POLICY: z.string().optional(),
	/** The directory where a recording's container mounts the project, from which a run writes the paths it reports. */
	HOST_PROJECT_DIR: z.string().optional(),
	envVariables: z.record(z.string(), z.string()).optional(),
});
export type TBaseOptions = z.infer<typeof BaseOptionsSchema>;

export type TEnvVariables = NonNullable<TBaseOptions["envVariables"]>;

export type TModuleOptions = { [name: string]: string };

export type TProtoOptions = { options: TBaseOptions; moduleOptions: TModuleOptions };

export type TBase = string[];

/** Returns the prover that a stepper of the configuration supplies. Throws where a stepper doesn't supply one, since every line is proved by
 *  the logic engine. */
export function proverOf(world: TWorld): TProver {
	const prover = world.runtime.prover;
	if (prover === undefined) throw new Error(`no loaded stepper supplies the logic engine, which proves every step. List ${LOGIC_STEPPER} in the configuration's steppers.`);
	return prover;
}
