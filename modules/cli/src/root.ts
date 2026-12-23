/**
 * The composition root of the cli: what a run reads and writes through, what a supervisor starts its instances and runs
 * through and the hosts it calls, and the sign-ins this process holds for the sites of the instances it starts, which every call it makes to such a
 * site carries.
 */
import { endpointFetch } from "@haibun/core/lib/transport/adapters/endpoint-fetch.js";
import type { TBasicAuthUser } from "@haibun/core/lib/domains/basic-auth.js";
import { holdSignIn, releaseSignIn } from "@haibun/core/lib/transport/adapters/rpc-call.js";
import { HOST_CALL_TIMING, RpcClient } from "@haibun/core/lib/transport/adapters/rpc-client.js";
import { remoteSteps } from "@haibun/core/lib/transport/root.js";
import { getSteppers } from "@haibun/core/lib/adapters/workspace-lib.js";
import { actualityClock, declarationOrigins, featureSource } from "@haibun/core/lib/actuality/root.js";
import { consolePrompter } from "@haibun/core/lib/prompts/root.js";
import { staleRecordsPorts } from "@haibun/core/lib/records/root.js";
import { eventSink } from "@haibun/core/lib/steps/root.js";
import { watchEventLoop } from "@haibun/core/lib/adapters/event-loop-watch.js";
import { isInstalledPlace, repositoryPathOf, untrackedAt } from "@haibun/core/lib/adapters/source-files.js";
import * as actualities from "./adapters/actualities.js";
import { fileSystem, processes } from "./adapters/processes.js";
import { permission, suiteLanes } from "./adapters/suite.js";
import { recordsStore } from "./adapters/records-store.js";
import { dockerContainers, runFile } from "./adapters/docker-containers.js";
import { spaceFiles, wakeListeners } from "./adapters/spaces.js";
import type { TCliPorts, TContainerPorts, THosts, TSupervisorPorts } from "./ports.js";
import type { IQuadStore } from "@haibun/core/lib/steps/ports.js";
import type { TEvidencePorts } from "./pipelines/group-evidence.js";
import path from "node:path";
import { namesPackage } from "@haibun/core/lib/actuality.js";

/** The timeout of one handshake attempt. A starting child doesn't respond before it listens. It responds quickly once it listens, so a short attempt suffices. */
const BEGIN_TIMEOUT_MS = 1_500;

/** The sign-in each call to an instance's origin carries, held until the instance stops. */
export const instanceSignIns = { hold: (origin: string, user: TBasicAuthUser): void => holdSignIn(origin, user), release: (origin: string): void => releaseSignIn(origin) };

/** What a run of the cli reads and writes through: this process's file system, features, steppers, clock, console, events, a
 *  run of each config of a suite and the store of its records, and the event loop. */
export const cliPorts = (): TCliPorts => ({
	fs: fileSystem,
	features: featureSource(),
	steppers: getSteppers,
	actualities,
	clock: actualityClock(),
	resolveOrigin: declarationOrigins(),
	recordStatesPorts: staleRecordsPorts,
	prompter: consolePrompter(),
	events: eventSink(),
	suite: suiteLanes,
	recordsStore,
	eventLoop: watchEventLoop,
	permission,
	repositoryPath: repositoryPathOf,
});

/** One handshake attempt with an instance, and the steps of a host. */
const hosts: THosts = {
	begin: (origin) =>
		new RpcClient({
			baseUrl: origin,
			timing: { ...HOST_CALL_TIMING, timeoutMs: BEGIN_TIMEOUT_MS, maxAttempts: 1 },
			fetchImpl: endpointFetch(origin, "the port of an instance the supervisor launched"),
		}).handshake(),
	steps: remoteSteps,
};

/** The ports that fork a supervisor's instances and runs, read their configurations and actualities, call their hosts, load a template's
 *  steppers, write its spaces' files and hold its stopped spaces' ports. */
export const supervisorPorts: TSupervisorPorts = {
	fs: fileSystem,
	untrackedAt,
	isInstalledPlace,
	actualities,
	steppers: getSteppers,
	processes,
	hosts,
	spaces: spaceFiles,
	wakes: wakeListeners,
	repositoryPath: repositoryPathOf,
	recordsStore,
	resolveOrigin: declarationOrigins(),
};

/** The supervisor's ports, with the evidence of the runs a process starts read and changed in `store`, the process's own, where it records them. */
export const ownEvidencePorts = (store: IQuadStore): TSupervisorPorts & TEvidencePorts => ({ ...supervisorPorts, ownEvidence: store });

/** The directory a base names, by its path from `from` or by a package's export, which is found from `from` as Node finds a package. */
export const locatedBase = (named: string, from: string): string => (namesPackage(named) ? supervisorPorts.fs.packageLocation(named, from) : path.resolve(from, named));

/** The containers a feature starts, through `docker`, the clock that times their readiness, and the log of each stage. */
export const containerPorts = (logged: TContainerPorts["logged"]): TContainerPorts => ({ containers: dockerContainers(runFile), clock: actualityClock(), logged });
