/**
 * The ports of the cli: the file system it reads configurations, policies and environment files through, the source of the
 * features it runs, the steppers it loads, a group's evidence and actualities file, the processes a supervisor starts, and the clock,
 * prompter and event sink of the actuality it runs, the run of each config of a suite and the store of its records, the watch of
 * its event loop, and the hosts a supervisor calls.
 */
import type { TRunSubject } from "./domains/run-subject.js";
import type { TTestSubjectKind } from "@haibun/core/lib/domains/earl.js";
import type { THostPaths } from "@haibun/core/lib/domains/confine-path.js";
import type { TResolveOrigin } from "@haibun/core/lib/domains/declared-at.js";
import type { TGrants, TPermittedOutput } from "./domains/permission.js";
import type { TProcessGrant } from "@haibun/core/lib/steps/domains/stepper.js";
import type { ChildProcess } from "node:child_process";
import type nodeFS from "node:fs";
import type { Readable } from "node:stream";
import type { getSteppers, TFileSystem } from "@haibun/core/lib/adapters/workspace-lib.js";
import type { TClock, TFeatureSource, TRecordStatesPorts } from "@haibun/core/lib/actuality/ports.js";
import type { TSpecl, TStepperEntry } from "@haibun/core/lib/actuality/domains/actuality.js";
import type { IPrompter } from "@haibun/core/lib/prompts/ports.js";
import type { IQuadLayer, TEventSink } from "@haibun/core/lib/steps/ports.js";
import type { TRequestSigner } from "@haibun/core/lib/domains/authority-types.js";
import type { THandshake } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import type { TRemoteSteps } from "@haibun/core/lib/transport/ports.js";
import type * as actualities from "./adapters/actualities.js";
import type { TContainerSpec } from "./domains/containers.js";
import type { TDeclaredPort } from "./domains/listening-ports.js";
import type { watchEventLoop } from "@haibun/core/lib/adapters/event-loop-watch.js";

/** A group's evidence and its actualities file: the verification of its dependencies, the evidence its repository's store holds of its last
 *  actuality, the durations the file records, and the evidence each run changes and clears. */
type TActualities = Pick<
	typeof actualities,
	| "verificationOf"
	| "expandedBackgroundsOf"
	| "recordsStoreAt"
	| "rootHashes"
	| "handOver"
	| "handedOver"
	| "verifiedRunKey"
	| "evidenceAgainst"
	| "lastResultsAgainst"
	| "recordActuality"
	| "externalLeftAgainst"
	| "selectedOf"
	| "selectorOf"
>;

/** A forked cli, with the stream its events arrive on, each a line of JSON. Its standard output and error are prose. */
export type TSupervisedChild = ChildProcess & { events: Readable };

/** The processes a supervisor starts: a forked cli that ends with this process, the lines of its output this process prints as they
 *  arrive, each marked with `label`, its termination, whether it has ended, by an exit or a signal, and what holds a port. */
export type TProcesses = {
	forkCli(args: string[], options: { cwd: string; env: NodeJS.ProcessEnv }): TSupervisedChild;
	print(child: ChildProcess, label: string): void;
	terminate(child: ChildProcess): Promise<void>;
	hasEnded(child: ChildProcess): boolean;
	occupant(port: number): Promise<string | undefined>;
};

/** The file system a run reads its configurations, policies and environment files through, makes the directories its
 *  steps may write and removes what a config clears through, and where a package's export is, which a config names as the config it extends and a command line names as a base. */
export type TConfigFiles = TFileSystem & Pick<typeof nodeFS, "mkdirSync" | "rmSync"> & { packageLocation(name: string, from: string): string };

/** The ports a run of the cli reads and writes. */
export type TCliPorts = {
	fs: TConfigFiles;
	features: TFeatureSource;
	steppers: typeof getSteppers;
	actualities: TActualities;
	clock: TClock;
	resolveOrigin: TResolveOrigin;
	hostPaths: THostPaths;
	/** The ports of the read of a record's staleness and held correction to the call in force, which the records' composition root builds. */
	recordStatesPorts: TRecordStatesPorts;
	prompter: IPrompter;
	events: TEventSink;
	/** The sink of a supervised run's events, which its supervisor reads. */
	supervisorSink: TEventSink;
	suite: TSuite;
	recordsStore: TRecordsStore;
	eventLoop: typeof watchEventLoop;
	permission: TPermission;
	/** The test subject of a run of the config or suite file at an absolute path. */
	runSubject(file: string, kind: TTestSubjectKind): TRunSubject;
};

/** A run's permissions under Node's permission model (review C1): whether this process holds them, the code a run reads and the scratch it
 *  writes, by the environment that names them, and a command line's process from `cwd` under `grants`, which returns its exit status. */
export type TPermission = {
	held(): boolean;
	/** The flags of the permissions this process holds, as its command line states them. */
	stated(): string[];
	codeRoots(env: NodeJS.ProcessEnv): string[];
	scratch(env: NodeJS.ProcessEnv): string[];
	run(args: readonly string[], grants: TGrants, cwd: string, env: NodeJS.ProcessEnv, output: TPermittedOutput): Promise<number>;
	/** Holds the gate that reads every connection this process opens to `hosts` and this machine's loopback alone. */
	holdReadsHosts(hosts: readonly string[]): void;
	/** Writes to `file` the process grants a run's features need, or why they weren't read, as the process a launcher starts first reports them. */
	reportGrants(file: string, report: TGrantsReport): void;

	/** What `file` reports, or undefined where it doesn't exist. */
	reportedGrants(file: string): TGrantsReport | undefined;
};

/** What the process a launcher starts first reports: the process grants a run's features need, or why that process didn't read them. */
export type TGrantsReport = { grants: TProcessGrant[] } | { failure: string };

/** A supervised run of one config of a suite, by the arguments of its command line, from a directory, with each line of its output
 *  marked with its label, which returns its exit code. */
export type TSuiteRun = (args: readonly string[], cwd: string, label: string) => Promise<number>;

/** The lanes of a suite's configs: how many run at once on this host, how many run at once in a rehearsal, which opens no browser, and how
 *  many processors the host holds for the instances its configs run; and each option that the steppers a config lists declare as a port, with
 *  the port a stepper listens on where the option is unset. */
export type TSuite = { concurrency: number; rehearsalConcurrency: number; instanceCapacity: number; portOptions(steppers: readonly TStepperEntry[]): Promise<TDeclaredPort[]> };

/** Opens a repository's store of records at the file `file`, which outlives each run. */
export type TRecordsStore = (file: string) => IQuadLayer;

/** The hosts a supervisor calls: one handshake attempt with an instance, and the steps of a host, each call signed through `sign`. */
export type THosts = { begin(origin: string): Promise<THandshake>; steps(origin: string, sign: TRequestSigner): TRemoteSteps };

/** The files of a peer space a supervisor writes: its config in its directory, and the directory its instance's TMPDIR names. */
export type TSpaceFiles = { write(dir: string, config: TSpecl): void };

/** A listener on a stopped space's port, which the supervisor closes before the space's instance binds the port. */
export type TWakeListener = { close(): Promise<void> };
/** The listeners that hold a stopped space's port: each responds to a request with 503 and `Retry-After` as `retryAfterSeconds`, with
 *  the page that says the space is starting where the request asks for a page, and calls `wake`. */
export type TWakes = { hold(port: number, retryAfterSeconds: number, wake: () => void): Promise<TWakeListener> };

/** The ports that fork the instances and runs of a supervisor, read their configurations and actualities, call their hosts, load a
 *  template's steppers, write its spaces' files and hold its stopped spaces' ports. */
export type TSupervisorPorts = Pick<TCliPorts, "fs" | "actualities" | "steppers" | "runSubject" | "recordsStore" | "resolveOrigin"> & {
	/** Whether git tracks every file a run starting from a place reads there (`isTrackedPlace`). */
	isTrackedPlace: (place: string) => boolean;
	/** Whether a place is in a package a package manager installed (`isInstalledPlace`). */
	isInstalledPlace: (place: string) => boolean;
	processes: TProcesses;
	hosts: THosts;
	spaces: TSpaceFiles;
	wakes: TWakes;
};

/** The containers a feature starts on the host's network: a start from an image, pulled where the host doesn't hold it, a command run in one, its removal, the labels of a
 *  container a name holds, and whether a GET of an address returns a success status. */
export type TContainers = {
	start(spec: Omit<TContainerSpec, "ready">): Promise<void>;
	exec(name: string, command: string[]): Promise<{ stdout: string }>;
	remove(name: string): Promise<void>;
	/** The labels of the container `name` holds: null for one without labels, and undefined where the name doesn't hold one. */
	labelsOf(name: string): Promise<Record<string, string> | null | undefined>;
	succeeds(url: string): Promise<boolean>;
	/** The version the engine's server states, which throws where the engine doesn't respond. */
	engineVersion(): Promise<string>;
};

/** The containers a feature starts, the clock that times their readiness, and the log of each stage of a container as it happens. */
export type TContainerPorts = { containers: TContainers; clock: Pick<TClock, "now" | "wait">; logged: (message: string) => void };
