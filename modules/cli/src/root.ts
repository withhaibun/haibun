/**
 * The composition root of the cli: what a run reads and writes through, what a supervisor starts its instances and runs
 * through and the hosts it calls, and the sign-ins this process holds for the sites of the instances it starts, which every call it makes to such a
 * site carries.
 */
import { SOURCES_PATH } from "@haibun/core/lib/domains/served-paths.js";
import { segmentsNamed, sourceNamed } from "@haibun/core/lib/domains/source-link.js";
import { runSubject } from "./adapters/run-subject.js";
import { endpointFetch } from "@haibun/core/lib/transport/adapters/endpoint-fetch.js";
import type { TBasicAuthUser } from "@haibun/core/lib/domains/basic-auth.js";
import { holdSignIn, releaseSignIn } from "@haibun/core/lib/transport/adapters/rpc-call.js";
import { HOST_CALL_TIMING, RpcClient } from "@haibun/core/lib/transport/adapters/rpc-client.js";
import { remoteSteps } from "@haibun/core/lib/transport/root.js";
import { getSteppers, statedTopOf } from "@haibun/core/lib/adapters/workspace-lib.js";
import { actualityClock, declarationOrigins, featureSource, hostEntries } from "@haibun/core/lib/actuality/root.js";
import { consolePrompter } from "@haibun/core/lib/prompts/root.js";
import { taskStatesPorts } from "@haibun/core/lib/records/root.js";
import { eventSink } from "@haibun/core/lib/steps/root.js";
import { watchEventLoop } from "@haibun/core/lib/adapters/event-loop-watch.js";
import { checkoutsOf, fileOfSource, isInstalledPlace, isTrackedPlace, sourcePathOfFile } from "@haibun/core/lib/adapters/source-files.js";
import * as actualities from "./adapters/actualities.js";
import { fileSystem, processes, supervisorSink } from "./adapters/processes.js";
import { permission, suiteLanes } from "./adapters/suite.js";
import { recordsStore } from "./adapters/records-store.js";
import { dockerContainers, runFile } from "./adapters/docker-containers.js";
import { CONFIG_JSON, JSON_FILE } from "./domains/config-file.js";
import { spaceFiles, wakeListeners } from "./adapters/spaces.js";
import type { TCliPorts, TContainerPorts, THosts, TSupervisorPorts } from "./ports.js";
import type { IQuadStore } from "@haibun/core/lib/steps/ports.js";
import type { TEvidencePorts } from "./pipelines/group-evidence.js";
import type { TRecordedResult } from "./pipelines/run-records.js";
import type { TWorld } from "@haibun/core/lib/world.js";
import { TEST_SUBJECT_KIND } from "@haibun/core/lib/domains/earl.js";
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
	hostPaths: hostEntries(),
	recordStatesPorts: taskStatesPorts,
	prompter: consolePrompter(),
	events: eventSink(),
	supervisorSink,
	suite: suiteLanes,
	recordsStore,
	eventLoop: watchEventLoop,
	permission,
	runSubject,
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
	isTrackedPlace,
	isInstalledPlace,
	actualities,
	steppers: getSteppers,
	processes,
	hosts,
	spaces: spaceFiles,
	wakes: wakeListeners,
	runSubject,
	recordsStore,
	resolveOrigin: declarationOrigins(),
};

/** The supervisor's ports, with the evidence of the runs a process starts read and changed in `store`, the process's own, where it records them. */
export const ownEvidencePorts = (store: IQuadStore): TSupervisorPorts & TEvidencePorts => ({ ...supervisorPorts, ownEvidence: store });

/** Returns each feature the actualities files of the checkout that holds `directory` record, with its config as the test subject and the source of its file. */
const resultsOf = async (directory: string): Promise<TRecordedResult[]> =>
	(await actualities.recordedFeatures(path.resolve(directory))).map(({ config, file, ...feature }) => {
		const sourcePath = sourcePathOfFile(file);
		return { ...feature, subject: runSubject(config, TEST_SUBJECT_KIND.config), ...(sourcePath === undefined ? {} : { sourcePath }) };
	});

/** What an import of a repository's results into `world` reads and writes through. */
export const resultsPorts = (world: TWorld) => ({ store: world.shared.getStore(), reads: taskStatesPorts(world), resultsOf });

// C-DECISION: a page names a config by its source address, `/source/<package>/<path>`, since a record of a run doesn't state a path of the host.
/** The file or directory a base names: by its path from `from`, by a package's export, which is found from `from` as Node finds a package, or by
 *  its source address below `SOURCES_PATH`, as a record of a run names its config, which names a file of the working directory's checkout or of the repository the package of `from` states, or
 *  the path of a config no package holds, from the top of that checkout or from `from`. An address that names none of these is a path of the
 *  host, which is read last, since Node's permission model refuses a look at a path this process wasn't granted. */
export function locatedBase(named: string, from: string): string {
	if (namesPackage(named)) return supervisorPorts.fs.packageLocation(named, from);
	if (!named.startsWith(SOURCES_PATH)) return path.resolve(from, named);
	const stated = named.slice(SOURCES_PATH.length);
	const source = sourceNamed(stated);
	const checkouts = checkoutsOf([]);
	const segments = segmentsNamed(stated);
	const held = source === undefined ? undefined : fileOfSource(source, new Set([...checkouts, statedTopOf(from)].filter((top) => top !== undefined)));
	const unpackaged = segments === undefined ? [] : [...checkouts, from].map((top) => path.join(top, ...segments));
	return held ?? unpackaged.find((file) => supervisorPorts.fs.existsSync(file)) ?? path.resolve(from, named);
}

/** The config `named` names from `from`, as `locatedBase` finds it: a config's own file, or the config.json of a directory. */
export function locatedConfig(named: string, from: string): string {
	const base = locatedBase(named, from);
	return base.endsWith(JSON_FILE) ? base : path.join(base, CONFIG_JSON);
}

/** The containers a feature starts, through `docker`, the clock that times their readiness, and the log of each stage. */
export const containerPorts = (logged: TContainerPorts["logged"]): TContainerPorts => ({ containers: dockerContainers(runFile), clock: actualityClock(), logged });
