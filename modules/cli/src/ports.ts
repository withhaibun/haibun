/**
 * The ports of the cli: the file system it reads configurations, policies and environment files through, the source of the
 * features it runs, the steppers it loads, a group's actualities file, the processes a supervisor starts, and the clock,
 * prompter and event sink of the actuality it runs, the groups of features it finds and runs, the watch of its event loop, and
 * the hosts a supervisor calls.
 */
import type { ChildProcess } from "node:child_process";
import type { getSteppers, TFileSystem } from "@haibun/core/lib/adapters/workspace-lib.js";
import type { TClock, TFeatureSource } from "@haibun/core/lib/actuality/ports.js";
import type { IPrompter } from "@haibun/core/lib/prompts/ports.js";
import type { TEventSink } from "@haibun/core/lib/steps/ports.js";
import type { TRequestSigner } from "@haibun/core/lib/domains/authority-types.js";
import type { THandshake } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import type { TRemoteSteps } from "@haibun/core/lib/transport/ports.js";
import type * as actualities from "./adapters/actualities.js";
import type { TGroup } from "./domains/groups.js";
import type { TContainerSpec } from "./domains/containers.js";
import type { watchEventLoop } from "@haibun/core/lib/adapters/event-loop-watch.js";

/** A group's actualities file: an actuality's place in it, the outcome it records, and the records it writes and clears. */
type TActualities = Pick<typeof actualities, "verificationOf" | "outcomeAgainst" | "recordActuality" | "forgetOutcome" | "forgetOutcomes">;

/** The processes a supervisor starts: a forked cli that ends with this process, its termination, and what holds a port. */
export type TProcesses = {
	forkCli(args: string[], options: { cwd: string; env: NodeJS.ProcessEnv }): ChildProcess;
	terminate(child: ChildProcess): Promise<void>;
	occupant(port: number): Promise<string | undefined>;
};

/** The file system a run reads its configurations, policies and environment files through, and where a package's export is, which
 *  a config names as the config it extends and a command line names as a base. */
export type TConfigFiles = TFileSystem & { packageLocation(name: string, from: string): string };

/** The ports a run of the cli reads and writes. */
export type TCliPorts = {
	fs: TConfigFiles;
	features: TFeatureSource;
	steppers: typeof getSteppers;
	actualities: TActualities;
	clock: TClock;
	prompter: IPrompter;
	events: TEventSink;
	groups: TGroups;
	eventLoop: typeof watchEventLoop;
};

/** The groups of features of a repository: its files, by their paths from its root, and a group's run, which returns its exit code. */
export type TGroups = { files(): string[]; run(group: TGroup, args: string[]): Promise<number> };

/** The hosts a supervisor calls: one handshake attempt with an instance, and the steps of a host, each call signed through `sign`. */
export type THosts = { begin(origin: string): Promise<THandshake>; steps(origin: string, sign: TRequestSigner): TRemoteSteps };

/** The ports that fork the instances and runs of a supervisor, read their configurations and actualities, and call their hosts. */
export type TSupervisorPorts = Pick<TCliPorts, "fs" | "actualities"> & { processes: TProcesses; hosts: THosts };

/** The containers a feature starts on the host's network: a start from an image, a command run in one, its removal, the labels of a
 *  container a name holds, and whether a GET of an address returns a success status. */
export type TContainers = {
	/** Whether the host holds `image`, so a start doesn't pull it. */
	holds(image: string): Promise<boolean>;
	pull(image: string): Promise<void>;
	start(spec: Omit<TContainerSpec, "ready">): Promise<void>;
	exec(name: string, command: string[]): Promise<{ stdout: string }>;
	remove(name: string): Promise<void>;
	/** The labels of the container `name` holds: null for one without labels, and undefined where the name doesn't hold one. */
	labelsOf(name: string): Promise<Record<string, string> | null | undefined>;
	succeeds(url: string): Promise<boolean>;
};

/** The containers a feature starts, the clock that times their readiness, and the log of each stage of a container as it happens. */
export type TContainerPorts = { containers: TContainers; clock: Pick<TClock, "now" | "wait">; logged: (message: string) => void };
