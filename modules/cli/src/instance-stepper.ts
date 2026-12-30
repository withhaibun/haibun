/**
 * InstanceStepper supervises sibling haibun processes of two kinds. An instance serves, and a run executes features.
 * `start a haibun instance from {where} on port {port} as host {hostId}` forks the cli.js that an operator runs.
 * The child reads the config directory that a deployment uses, and the waypoint libraries `where` names after it, as a command line does.
 * The child stays after its features end, as HAIBUN_STAY states, and serves once they passed.
 * Readiness is the action.begin handshake. Federation and remote steppers use the same handshake. The child's exit and its
 * events end the wait where it stops first, with the step that failed, so a launch doesn't wait out a deadline.
 * The step's products carry the instance's url, site principal and hostId.
 * The operator assigns hostIds: the feature states the id, and the handshake verifies that the child took it.
 * endFeature terminates the children when the feature closes, and a child the supervisor forks ends with this process.
 *
 * A run is the other kind of child: the same cli.js, forked with a feature filter.
 * startRun doesn't await a run, so the caller can act while it executes.
 * startRunStating gives the child statements in place of features, as `haibun-cli --statement` does.
 * The caller is a person at a terminal or an agent that selects its next step.
 * A run with a host above 0 stays up after its features finish, so a caller can still query what it produced.
 *
 * This process reads a run's events as they arrive, on a descriptor that carries nothing else (`EVENTS_DESCRIPTOR`).
 * Each chunk moves the actuality machine whose state a caller reads: the features that ran, the step count, the
 * failures, and whether the child's actuality has ended.
 * This process also keeps the child's standard output and error, which are prose, as a bounded tail that a caller reads from a cursor.
 * That output is the only record of a run that fails before it serves. The bound keeps a long run's output from growing without limit.
 * `SseSubscriber` subscribes to a serving run that this process didn't fork.
 *
 * Runs are held in their own map. endFeature terminates runs under the same condition as instances.
 *
 * A peer space is an instance this process provisions from a template for its owners, in a directory of its own under SPACES_DIR, which is
 * its run directory and holds its data, so Node's permission model confines its writes there. Its record in this process's store states
 * its status, which the `peer-space` machine moves. The `spaces` ticker reads each serving space's handshake and stops one whose last
 * request from outside is older than IDLE_STOP_SECONDS and that serves no request then; a request in flight, a live stream a page holds
 * open among them, spares the space until it ends. While a space is stopped, this process holds its port with a listener that
 * responds 503 with `Retry-After` and starts the space once, however many requests arrive, and closes before the space's instance binds.
 */
import { OPTION_CATEGORY } from "@haibun/core/lib/domains/base-options.js";
import type { TRunSubject } from "./domains/run-subject.js";
import { remainingWait } from "@haibun/core/lib/steps/pipelines/event-wait.js";
import { shellEnvironment } from "@haibun/core/lib/actuality/domains/held-module-options.js";
import { ACTION_BEGIN, actionRefused, REMEDY, refusalError, refusalSaid, refusedResult, type THandshake, refutedResult } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import { boundRefusal, fieldRefusal, REFUSAL_CAUSE, RefusalError, type TCausedRefusal, type TFieldRefusal } from "@haibun/core/lib/domains/refusal-terms.js";
import { EXCEEDED_BOUND } from "@haibun/core/lib/domains/refusal.js";
import { hostFilesOf } from "@haibun/core/lib/steps/domains/host-files.js";
import { waitUntil } from "@haibun/core/lib/pipelines/polling.js";
import type { ChildProcess } from "node:child_process";
import os from "node:os";
import path from "path";
import * as z from "zod";
import { AStepper, type IHasCycles, type IHasOptions, type IStepperCycles, type TEndFeature } from "@haibun/core/lib/astepper.js";
import type { TWorld } from "@haibun/core/lib/world.js";
import {
	actionNotOK,
	actionOKWithProducts,
	basesFrom,
	errorDetail,
	getStepperOption,
	inheritedOptionNames,
	intAtLeastOrError,
	intOrError,
	stringOrError,
} from "@haibun/core/lib/domains/util.js";
import { namesPackage } from "@haibun/core/lib/actuality.js";
import { localOrigin } from "@haibun/core/lib/domains/local-origin.js";
import { instanceSignIns, locatedBase, locatedConfig, ownEvidencePorts, supervisorPorts } from "./root.js";
import type { TBasicAuthUser } from "@haibun/core/lib/domains/basic-auth.js";
import { readRemoteHost, remoteTools } from "@haibun/core/lib/transport/pipelines/remote-host.js";
import { requestSigner } from "@haibun/core/lib/domains/session-authority.js";
import { runRegistry } from "@haibun/core/lib/step-registry.js";
import { field } from "@haibun/core/lib/steps/domains/contract.js";
import { OK, ACTUALITY_LEVELS, EVENT_TYPE, VERDICT, WRITE_DIRECTORIES } from "@haibun/core/lib/domains/protocol.js";
import { LEVEL_STATUS } from "@haibun/core/lib/actuality/domains/level-status.js";
import { CAUSE, type TCause } from "@haibun/core/lib/actuality/domains/feature-trace.js";
import { recordTime } from "@haibun/core/lib/actuality/domains/record-time.js";
import { DEFAULT_HOST_ID } from "@haibun/core/lib/domains/host-id.js";
import { performingPrincipal } from "@haibun/core/lib/pipelines/principal.js";
import { type TRunOutcome, emptyOutcome, endedLine, firstFailure, readRunEvents } from "./pipelines/run-outcome.js";
import { seconds } from "./pipelines/run-outcome.js";
import { planOf } from "./pipelines/plan-features.js";
import {
	launchReadOf,
	OPTION_ONCE,
	OPTION_STATEMENT,
	OPTIONS_END,
	RunConfig,
	runCommandOf,
	runsOnce,
	type TRunCommand,
	type TVerified,
	VERIFICATION_HANDOFF,
} from "./pipelines/run-command.js";
import type { TRootHashes } from "@haibun/core/lib/adapters/dependency-state.js";
import { JSON_FILE } from "./domains/config-file.js";
import { ConfigReader, statedBases } from "./pipelines/specl.js";
import { actualityEnded, INITIAL_ACTUALITY, transition, type TActualityMove } from "@haibun/core/lib/actuality/machines/actuality.js";
import type { TLevelNaming } from "@haibun/core/lib/actuality/derivations/step-records.js";
import { SEQ_PATH_EDGE, SEQ_PATH_FIELD, actualityFeatureOf, formatRecordName, formatSeqPath } from "@haibun/core/lib/seq-path.js";
import type { TFeatureStep } from "@haibun/core/lib/steps/domains/stepper.js";
import { INSTANCE_LABEL, INSTANCE_LEVEL, instanceRecordDomainDefinition, instanceServes, instanceSubject } from "./domains/instance.js";
import { inCall, isOwnWork, requestInCall, runAsInstance, stepAttributedTo } from "@haibun/core/lib/domains/capability-context.js";
import { admitStart, recordedOutcome, serverOf, type TRunServer } from "./pipelines/run-conditions.js";
import { recordedFailures, verifiedFields, writeWaypointAssertions, RunRecording } from "./pipelines/run-records.js";
import {
	INSTANCE_DOMAIN,
	INSTANCE_PORT_ENV,
	InstanceStartedSchema,
	instanceDomainDefinitions,
	KEY_ENV,
	NOTE_CHANGED_STEP,
	RUN_DEPENDENCIES,
	RUN_STATE,
	RUN_STATEMENTS_DOMAIN,
	RUN_TAIL_CHARS,
	RunTail,
	SUPERVISOR_CAPABILITIES,
	TEST_RUN,
	runDomainDefinitions,
	runEnvironment,
	runStateRefusal,
} from "./domains/run.js";
import { RUN_DOMAIN } from "@haibun/core/lib/records/domains/suite.js";
import { inheritedBaseOptionNames } from "@haibun/core/lib/domains/base-options.js";
import { DOMAIN_NUMBER } from "@haibun/core/lib/domains/domains.js";
import { listOf } from "@haibun/core/lib/domains/lists.js";
import { CountedFields, counted } from "@haibun/core/lib/domains/hypermedia.js";
import { declareSteps, keepsPath } from "@haibun/core/lib/steps/domains/stepper.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";
import { TEST_SUBJECT_KIND, earlDomainDefinitions } from "@haibun/core/lib/domains/earl.js";
import type { TActionResult } from "@haibun/core/lib/domains/protocol.js";
import type { TTickerDeclaration } from "@haibun/core/lib/domains/urakata.js";
import {
	PEER_SPACE_DOMAIN,
	PEER_SPACE_LABEL,
	PEER_SPACE_RECORD_DOMAIN,
	peerSpaceDomainDefinitions,
	SPACE_FIELD,
	SPACE_STATUS,
	SPACE_TMP,
	type TPeerSpace,
	type TPeerSpaceRequest,
} from "./domains/peer-space.js";
import { peerSpaceTransition, SPACE_EVENT, type TSpaceEvent } from "./machines/peer-space.js";
import { idleSpaces, isSpaceRefusal, provisionSpace, templateUnread } from "./pipelines/peer-spaces.js";
import type { TServingSpace, TSpaceRefusal } from "./derivations/peer-spaces.js";
import type { TWakeListener } from "./ports.js";
import { FORKS_HAIBUN } from "./domains/permission.js";
import { OUTSIDE_ACTION } from "@haibun/core/lib/domains/vocabularies.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";

const READY_POLL_MS = 300;
/** How long a launched instance or run has to respond to action.begin as ready, in ms, which the BEGIN_WITHIN_MS option declares as its default. */
const BEGIN_WITHIN_MS = 60_000;
/** The option a launch that doesn't respond in time names. */
const BEGIN_WITHIN_MS_OPTION = "BEGIN_WITHIN_MS";
/** How many runs this process holds at once, which the MAX_RUNNING option declares as its default: the processors this host holds, as a suite's lanes are bounded. */
const MAX_RUNNING = os.availableParallelism();
const STDERR_TAIL_CHARS = 4_000;
/** The HAIBUN_ENV variable a launched instance reads to address its launcher: `use the store of $LAUNCHED_FROM$ …`. */
const LAUNCHED_FROM = "LAUNCHED_FROM";
/** The option naming the directory each peer space is provisioned in. */
const SPACES_DIR = "SPACES_DIR";
/** The id of the ticker that stops each idle space. */
const SPACES_TICKER_ID = "spaces";
/** How often the `spaces` ticker reads each serving space's handshake, in ms. */
const SPACES_TICK_MS = 1_000;
/** How long one tick of the `spaces` ticker runs before it is ended, in ms: a handshake and a stop of each idle space. */
const SPACES_TICK_TIMEOUT_MS = 30_000;
/** The seconds a stopped space's wake listener states in `Retry-After`, about as long as an instance takes to start. */
const WAKE_RETRY_AFTER_SECONDS = 2;
/** The issue of a step that provisions a space where SPACES_DIR isn't stated. */
const SPACES_DIR_UNSTATED = "unstated";

/** What a launch returns: the instance it started, or the refusal that states why the instance didn't serve and names the field the person corrects. */
type TLaunched = z.output<typeof InstanceStartedSchema> | TFieldRefusal;
/** Why a start doesn't fork a child: the feature it was asked for in ended first, and only the end of that feature terminates the child. */
export const STARTED_FEATURE_ENDED = "the feature that asked for this start ended before the child was forked. Ask for it in the feature that uses it";
/** Whether a launch, or the wait for a child's handshake, was refused. */
const isRefused = (outcome: TLaunched | THandshake): outcome is TFieldRefusal => "refused" in outcome;
/** A launch's outcome as a step's result. */
const launchResult = (launched: TLaunched) => (isRefused(launched) ? refusedResult(launched) : actionOKWithProducts(launched));
/** A supervised run: the child, its output tail, the outcome accrued from its events, its exit code, and the callbacks
 *  waiting for its features to finish. `ended` is null until the child exits. `naming` names the records of the levels of
 *  the child's actuality, `stated` holds what the actuality's record states of how it started, `subject` is the config the
 *  run's EARL assertions name, `levels` the records of its levels, and `writing` the writes of those records and assertions in
 *  the order of the moves. */
export type TRun = {
	recording: RunRecording;
	child: ChildProcess;
	tail: RunTail;
	outcome: TRunOutcome;
	ended: number | null;
	waiters: Array<() => void>;
	forkedAt: number;
	standing: boolean;
};

/** A run this process starts: its name, its child's command line and starting directory, its port and host id, whether it stays up
 *  after its features end, the environment its child receives, whether a recorded outcome against its present dependencies refuses
 *  it, and, where its output's prose is printed, the label that marks each line. */
type TRunRequest = {
	run: string;
	args: string[];
	cwd: string;
	port: number;
	standing: boolean;
	hostId: number;
	env: NodeJS.ProcessEnv;
	refusesRepeat: boolean;
	label?: string;
	hashed?: TRootHashes;
};
/** A run this process started, or why it didn't start with the exit status it takes: 0 where --once finds each feature current. */
type TStarted = { held: TRun } | { ended: number; refusal: TCausedRefusal };

/** The result of a step that a space's refusal refuses, with the reason a reader reads as its product. */
const spaceRefused = ({ refused, remedy, reason }: TSpaceRefusal): TActionResult => actionRefused(refused, remedy, { products: { reason } });

/** The exit status of a run whose process ended on a signal, and not by exiting. */
const EXIT_SIGNALLED = -1;

/** Whether a run didn't start. */
const notStarted = (started: TStarted): started is Exclude<TStarted, { held: TRun }> => !("held" in started);
/** A run that didn't start for `refusal`, with the exit status of a failure. */
const notStartedFor = (refusal: TCausedRefusal): TStarted => ({ ended: 1, refusal });
/** The products of a step that started `held`, named `run`, from the directory `where`. */
const startedRunProducts = (run: string, where: string, filter: string, held: TRun) => ({
	run,
	where,
	filter,
	record: formatRecordName({ actuality: actualityFeatureOf({ key: held.recording.naming.key, featureNum: 0 }), path: [] }),
});

/** The directory a child starts in, the config.json it reads and the bases it runs. */
type TBases = { dir: string; config: string; bases: string[] };
/** A launch: the bases, port and host id of an instance, and the variables its child receives beside those runEnvironment passes, which
 *  name a space's own TMPDIR. */
type TLaunch = TBases & { port: number; hostId: number; own: NodeJS.ProcessEnv };
/** A space this process provisioned: its record, the launch of its instance, when it last began serving, in ms, the listener that
 *  holds its port while it is stopped, and its start or stop in progress. */
type TSpaceHeld = { space: TPeerSpace; launch: TLaunch; feature: AbortSignal; servingSince: number; listener: TWakeListener | null; moving: Promise<unknown> | null };

/** The fields of a start or a call of a run or an instance, which its refusals name. */
const RUN_FIELD = { where: "where", from: "from", port: "port", run: "run", statements: "statements" } as const;
/** The step that reads a run, which the refusal of a wait for a run that hasn't ended names as its remedy. */
const READ_RUN = "InstanceStepper-readRun";

/** Whether a run is running or ended. */
const runStatus = (held: TRun): string => (held.ended === null ? RUN_STATE.running : RUN_STATE.ended);

/** The domain of the instances and runs this process started. */
const DOMAIN_INSTANCES = "haibun-instances";
/** The instances and runs this process started. It supervises them until they end. */
const InstancesSchema = z.object({
	instances: z
		.array(z.object({ hostId: z.number(), origin: z.string(), label: z.string(), status: z.enum(SPACE_STATUS) }))
		.describe(
			"Each instance this process launched and still supervises: its host id, its origin, the directory from which it was launched or the space's name, and its status. An instance that isn't a space always has the status serving.",
		),
	runs: z.array(z.object({ run: z.string(), status: z.string() })).describe("Each run this process started, and whether it is running or ended."),
	...CountedFields,
});

/** Returns an instance's response to the action.begin handshake, or undefined while the instance doesn't accept the call.
 *  A starting instance refuses the connection or doesn't respond until it listens, so a caller waiting on it calls again. */
async function begins(origin: string): Promise<THandshake | undefined> {
	// A response that fails the handshake schema is rethrown. Any other failure means the instance doesn't accept calls yet.
	return await supervisorPorts.hosts.begin(origin).catch((e: unknown) => {
		if (e instanceof z.ZodError) throw e;
		return undefined;
	});
}

/** The message for an instance whose child exited before it served, with the output the child wrote where it wrote any. */
export const instanceExitedRefusal = (dir: string, ended: number | string, shown: string): string =>
	`instance at ${dir} ${typeof ended === "number" ? "exited with code" : "was ended by"} ${ended} before it was ready to serve. Correct the cause shown in its error output${shown}`;
/** The message for an instance whose step failed before it served, which names the step. */
export const instanceFailedRefusal = (dir: string, failed: string): string =>
	`instance at ${dir} failed at ${failed} before it was ready to serve. Correct that step, then start the instance again`;
/** The message for an instance whose features ended before it served, with the output the child wrote where it wrote any. */
export const instanceFeaturesEndedRefusal = (dir: string, shown: string): string =>
	`the features of the instance at ${dir} ended before it was ready to serve. Correct the cause shown in its error output${shown}`;
/** The message for a child that didn't respond to the handshake within `withinMs`, which names the option that raises the time. */
export const beginWithinRefusal = (withinMs: number): string => `didn't respond to ${ACTION_BEGIN} within ${withinMs}ms. Raise BEGIN_WITHIN_MS if its setup takes longer`;
/** The message for a run whose child wrote an event that can't be read for the reason `unread`. */
const unreadEventSaid = (unread: string): string => `an event in a child's output can't be read, so its outcome may lack a failure: ${unread}`;
/** The refusal of a start of a run whose name this process already holds. */
export const runHeldRefusal = (run: string): TCausedRefusal =>
	fieldRefusal(RUN_FIELD.run, `this process already has a run named "${run}". Read it, stop it, or choose another name`);
/** The step that lists the runs and the instances this process holds. */
export const SHOW_INSTANCES = { do: REMEDY.call, step: "InstanceStepper-showInstances" } as const;
/** The refusal of a call on a run this process didn't start. */
export const runUnheldRefusal = (run: string): TCausedRefusal => ({ refused: { cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: TEST_RUN, id: run } }, remedy: SHOW_INSTANCES });
/** The refusal of a call on a port where this process didn't launch an instance. */
export const instanceUnheldRefusal = (port: number): TCausedRefusal => ({
	refused: { cause: REFUSAL_CAUSE.invalid, field: RUN_FIELD.port, issue: `this process didn't launch an instance on port ${port}` },
	remedy: SHOW_INSTANCES,
});
/** The message for a port held by a process other than a haibun host, with what answers there. */
export const portInUseRefusal = (port: number, answering: string): string => `port ${port} is already in use: ${answering}. Stop the process on that port, or choose another port`;
/** Runs `within` with `name` in `names`, which another start of the same name reads before it first awaits, and takes it out at the end. */
async function reserving<T>(names: Set<string>, name: string, within: () => Promise<T>): Promise<T> {
	names.add(name);
	try {
		return await within();
	} finally {
		names.delete(name);
	}
}
/** The refusal of a start whose directory holds no config file. */
export const configMissingRefusal = (config: string): TCausedRefusal =>
	fieldRefusal(RUN_FIELD.where, `the config ${config} doesn't exist. Give the path of a config file, or of a directory that contains a config.json`);

/** Why a launched instance stopped before it served, or undefined while it starts: it exited, a step of its actuality failed,
 *  or its features ended without its handshake stating that it serves. `said` holds its error output. */
function stoppedBeforeServing(dir: string, child: ChildProcess, { actuality, unread }: TRunOutcome, said: RunTail): string | undefined {
	const shown = [said.since(0).output, unread === undefined ? "" : unreadEventSaid(unread)].map((text) => (text === "" ? "" : `\n${text}`)).join("");
	const ended = child.exitCode ?? child.signalCode;
	if (ended !== null) return instanceExitedRefusal(dir, ended, shown);
	const failed = firstFailure(actuality);
	if (failed !== undefined) return instanceFailedRefusal(dir, failed);
	if (actualityEnded(actuality)) return instanceFeaturesEndedRefusal(dir, shown);
	return undefined;
}

/** Why a standing run stopped before it responded to the handshake, or undefined while it starts: it exited, or its features ended. */
const runStopped = (held: TRun): string | undefined =>
	held.ended !== null ? `it exited with code ${held.ended}` : actualityEnded(held.outcome.actuality) ? "its features ended" : undefined;

/** Why a call doesn't start what `named` holds: git doesn't track it or a step may write it, so a file that a step wrote, such as a kept file or a mail's attachment, may name steppers
 *  whose code a start would run with all of the instance's authority. */
export const untrackedPlaceRefusal = (doing: string, named: string): string =>
	`${doing}: git doesn't track every file a run reads from ${named}, or a step may write there, and starting from it runs the code its config names with all of this instance's authority. Add them to its repository outside the directories that ${WRITE_DIRECTORIES} states, or state its directory there and start it from a feature of this instance`;

/** Why a caller other than the instance itself doesn't start a run of statements. */
export const STATEMENTS_OF_CALLER_REFUSAL =
	"a run executes its statements with all of this instance's authority, so only a feature of this instance states them. Call the steps themselves, which run with the caller's own";

/** Returns the place `named` names, which `locate` finds. In a directory that WRITE_DIRECTORIES states, it is started for the instance's own work alone (`isOwnWork`), since a step can have
 *  written what a run would read there. Anywhere else, git tracks what a run would read there. The refusal states `named` alone, and is the one a place that isn't found gives any other caller, so it doesn't learn whether the
 *  host has the place or a package, or where. The export of an installed package is taken as it is; one of a workspace's own package is judged as a path is. */
function admittedPlace(world: TWorld, doing: string, named: string, locate: () => string): string {
	const refusal = refusalError(fieldRefusal(RUN_FIELD.where, untrackedPlaceRefusal(doing, named)));
	let place: string;
	try {
		place = locate();
	} catch (e) {
		throw isOwnWork(inCall()) ? e : refusal;
	}
	const written = hostFilesOf(world).judgedTree(["write"], RUN_FIELD.where, place);
	if (typeof written === "string" && isOwnWork(inCall())) return path.resolve(written);
	if (typeof written === "string" || !((namesPackage(named) && supervisorPorts.isInstalledPlace(place)) || supervisorPorts.isTrackedPlace(place))) throw refusal;
	return place;
}

/** Returns the bases `where` names, comma-separated as a command line names them: the first a config the child reads, or a directory
 *  that holds the config.json it reads, by its path or its package's export, and each after it a waypoint library by its path or its
 *  package, which is found from the config's directory. Where `where` names the config alone, they are those the config states, as a command line
 *  that names a config reads them. Each is resolved, so the child reads the bases this process names. Throws with
 *  `doing` as the prefix when the config isn't there. */
function configIn(world: TWorld, doing: string, where: string): TBases {
	const [first, ...libraries] = basesFrom(where);
	// The place is admitted before it is looked for, so a refused caller doesn't learn whether the host has a file.
	const config = admittedPlace(world, doing, String(first), () => locatedConfig(String(first), process.cwd()));
	const dir = path.dirname(config);
	const { fs } = supervisorPorts;
	if (!fs.existsSync(config)) throw refusalError(configMissingRefusal(config));
	const located = (named: string, base: string, from: string) => admittedPlace(world, doing, named, () => locatedBase(base, from));
	// A refusal states the caller's own word for a base that the config names by its path, and not that path.
	const bases =
		libraries.length === 0
			? statedBases(new ConfigReader(fs).ofBases([config])).map((base) => located(namesPackage(base) ? base : String(first), base, dir))
			: [located(String(first), ".", dir), ...libraries.map((library) => located(library, library, namesPackage(library) ? dir : process.cwd()))];
	return { dir, config, bases };
}

/** Returns the bases of the space template `template` names: a config file, by its path or its package's export, which a space's config
 *  extends and which isn't run itself, and its directory, which holds the features each space runs. Throws where it isn't a config file
 *  that is there. */
function templateIn(world: TWorld, template: string): TBases {
	const config = admittedPlace(world, "provision the space", template, () => locatedBase(template, process.cwd()));
	if (!config.endsWith(JSON_FILE) || !supervisorPorts.fs.existsSync(config))
		throw new Error(`provision the space: the template ${config} isn't an existing .json config file. Give the path of the template's config file`);
	const dir = path.dirname(config);
	return { dir, config, bases: [admittedPlace(world, "provision the space", template, () => dir)] };
}

export default class InstanceStepper extends AStepper implements IHasCycles, IHasOptions {
	description = "Start and supervise sibling haibun instances (forked cli.js, readiness via action.begin, terminated at endFeature)";

	options = {
		BEGIN_WITHIN_MS: {
			base: OPTION_CATEGORY.run,
			desc: "how long, in ms, a launched instance or run has to respond to action.begin as ready. Raise it for a child whose setup features take longer",
			default: String(BEGIN_WITHIN_MS),
			parse: (input: string) => intOrError(input),
		},
		MAX_RUNNING: {
			base: OPTION_CATEGORY.run,
			desc: "the most runs this process may have running at once. Starting another fails and lists the runs still running. The limit bounds the load on the host and the ports in use",
			default: String(MAX_RUNNING),
			parse: (input: string) => intAtLeastOrError(input, 1),
		},
		// X-DECISION: SPACES_DIR has no default, unlike the design's "spaces": many configs load instance-stepper without urakata-stepper, so the
		// spaces ticker starts, and a space is provisioned, only where a config states SPACES_DIR.
		[SPACES_DIR]: {
			base: OPTION_CATEGORY.state,
			desc: "the directory, relative to this process's directory, in which `provision the space` creates a directory for each space, named after the space. The config must list it in its writes. When it is set, the spaces ticker stops each idle space, which needs urakata-stepper",
			parse: stringOrError,
			keeps: keepsPath,
		},
		IDLE_STOP_SECONDS: {
			base: OPTION_CATEGORY.run,
			desc: "how long, in seconds, a serving space may go without a request from outside before the spaces ticker stops it. A space that is still serving a request, such as a live stream, isn't idle, however long ago that request began",
			default: "900",
			parse: (input: string) => intAtLeastOrError(input, 1),
		},
	};

	/** How long a child has to respond to action.begin as ready: the BEGIN_WITHIN_MS option. Throws where the option isn't a whole
	 *  number of ms above 0. */
	private beginWithinMs(): number {
		const configured = getStepperOption(this, "BEGIN_WITHIN_MS", this.getWorld());
		const parsed = Number(configured);
		if (!Number.isInteger(parsed) || parsed < 1) throw new Error(`BEGIN_WITHIN_MS is ${String(configured)}. Set it to a whole number of ms above 0`);
		return parsed;
	}

	/** Returns the refusal of a run where this process holds or is starting MAX_RUNNING runs that haven't ended, or undefined where it starts one. */
	private runningRefusal(): TCausedRefusal | undefined {
		const started = [...this.runs.values()].filter(({ ended }) => ended === null).length + this.starting.size + 1;
		const most = Number(getStepperOption(this, "MAX_RUNNING", this.getWorld()));
		return started <= most ? undefined : boundRefusal(EXCEEDED_BOUND.runningRuns, started, most, SHOW_INSTANCES);
	}

	/** The steppers this process holds. Their declarations name the options a child doesn't inherit. */
	private steppers: AStepper[] = [];
	/** The origins of the sign-ins this process holds. endFeature releases them when it terminates the children. */
	private readonly signedInAt = new Set<string>();

	async setWorld(world: TWorld, steppers: AStepper[]): Promise<void> {
		await super.setWorld(world, steppers);
		this.steppers = steppers;
	}

	/** The instances this process launched, each with the name of its space, or null for an instance that isn't a space. */
	private children: Array<{ child: ChildProcess; label: string; launch: TLaunch; space: string | null }> = [];
	/** Aborts as the feature in progress ends, which refuses each start asked for in it that hasn't forked a child yet. */
	private feature = new AbortController();
	/** The spaces this process provisioned, by their names. */
	private spaces = new Map<string, TSpaceHeld>();
	/** Protected so a test subclass can hold a run without a child process. Code outside the class hierarchy can't access it. */
	protected runs = new Map<string, TRun>();
	/** The names of the runs that startRun is starting, which hold their names and their places among MAX_RUNNING until each forks or is refused. */
	private readonly starting = new Set<string>();
	/** The names of the spaces whose directories are being written, which no other provision takes and no request wakes. */
	private readonly provisioning = new Set<string>();
	/** The key this process gave its last run. */
	private lastKey = 0;
	/** The files of the roots the configs of a suite hash, which each config of the suite shares. */
	private readonly suiteHashes: TRootHashes = supervisorPorts.actualities.rootHashes();
	/** The suite this process supervises: its name and when it began, and whether its shared setup has been stated. */
	private suite?: { name: string; began: number; setupStated: boolean; subject: TRunSubject };

	/** Records that this process supervises the suite `name`, which begins now. */
	beginSuite(name: string): void {
		this.suite = { name, began: this.getWorld().clock.now(), setupStated: false, subject: supervisorPorts.runSubject(path.resolve(name), TEST_SUBJECT_KIND.suite) };
	}

	/** Returns the TRun this process holds under the name `run`. Throws a refusal when this process didn't start a run of that name. */
	private startedRun(run: string): TRun {
		const held = this.runs.get(run);
		if (!held) throw refusalError(runUnheldRefusal(run));
		return held;
	}

	/** Returns the instance this process launched on `port`. Throws a refusal when this process didn't launch one there. */
	private launchedInstance(port: number): { child: ChildProcess; label: string; launch: TLaunch; space: string | null } {
		const held = this.children.find((c) => c.launch.port === port);
		if (!held) throw refusalError(instanceUnheldRefusal(port));
		return held;
	}
	/** getConcerns declares the instance, space and run domains, EARL's, whose assertions state a run's results, and the `spaces` ticker.
	 *  endFeature gives up each space, terminates every child, waits for a space's start or stop, closes each space's wake listener and releases the sign-ins
	 *  when the feature closes. */

	cycles: IStepperCycles = {
		getConcerns: () => ({
			phrases: {
				startInstance: "start a haibun instance",
				startInstances: "start haibun instances together",
				provisionSpace: "provision the space",
				stopSpace: "stop the space",
				restartInstance: "restart the haibun instance on port",
				reachInstance: "reach the steps of the haibun instance",
				startRun: "start a haibun run",
				startRunStating: "start a haibun run stating",
				showInstances: "show the haibun instances",
				readRun: "read the haibun run since",
				runEnded: "the haibun run has ended since",
				stopRun: "stop the haibun run",
			},
			domains: [
				declareDomain({
					selectors: [DOMAIN_INSTANCES],
					schema: InstancesSchema,
					list: listOf(InstancesSchema, "instances"),
					description: "The instances and runs a process started",
				}),
				...instanceDomainDefinitions,
				instanceRecordDomainDefinition,
				...peerSpaceDomainDefinitions,
				...runDomainDefinitions,
				...earlDomainDefinitions,
			],
			tickers: [this.spacesTicker()],
		}),
		endFeature: async (endFeature?: TEndFeature) => {
			if (!endFeature?.shouldClose) return;
			this.feature.abort();
			const spaces = [...this.spaces.values()];
			// A space this process no longer holds doesn't start, write its record or listen on its port, whatever its child's exit ends.
			this.spaces.clear();
			await Promise.all([...this.children, ...this.runs.values()].map(({ child }) => supervisorPorts.processes.terminate(child)));
			// The caller of a start or a stop reports how it ended, so this waits for its end alone.
			await Promise.allSettled(spaces.map(({ moving }) => moving));
			await Promise.all(spaces.map((held) => this.endWake(held)));
			for (const origin of this.signedInAt) instanceSignIns.release(origin);
			this.signedInAt.clear();
			this.children = [];
			this.runs.clear();
			this.feature = new AbortController();
		},
	};

	steps = declareSteps(
		{
			startInstance: {
				descriptionMedia: MEDIA_TYPE.markdown,
				processGrants: FORKS_HAIBUN,
				gwta: `start a haibun instance from {where: ${RUN_DOMAIN.place}} on port {port: ${DOMAIN_NUMBER}} as host {hostId: ${DOMAIN_NUMBER}}`,
				description:
					"Starts an instance that serves, in a child of this process: it forks the CLI from a config `where` names, on the given port as the given host id, and waits until the instance responds to the action.begin handshake as serving. The products carry the instance's url, its site principal and its host id; the step fails when the config doesn't exist, the child exits, a step of the child's actuality fails, its features end before the instance serves, or the instance reports a different host id.",
				capability: SUPERVISOR_CAPABILITIES.launch,
				contract: { products: INSTANCE_DOMAIN.started, changes: [] },
				action: async ({ where, port, hostId }, step) =>
					launchResult(await this.launchedBy(step, { ...configIn(this.getWorld(), "start instance", where), port, hostId, own: {} })),
			},
			startInstances: {
				descriptionMedia: MEDIA_TYPE.markdown,
				processGrants: FORKS_HAIBUN,
				gwta: `start haibun instances {launches: ${INSTANCE_DOMAIN.launches}} together`,
				description:
					"Starts each instance the list names as `start a haibun instance` starts one, all at once, so their starts take as long as the slowest. It waits until every instance serves. The products carry each instance's url, site principal and host id; when the step fails, it lists each instance that didn't start serving, and each instance that did stays up until the feature closes.",
				capability: SUPERVISOR_CAPABILITIES.launch,
				contract: { products: INSTANCE_DOMAIN.startedTogether, changes: [] },
				action: async ({ launches }, step) => {
					const asked = launches.map(({ where, port, hostId }) => ({ ...configIn(this.getWorld(), "start instances", where), port, hostId, own: {} }));
					// Each start is admitted before the first one starts, so a refusal of one leaves none of them running.
					for (const launch of asked) this.admitted(launch);
					const launched = await Promise.all(asked.map((launch) => this.launchedBy(step, launch)));
					const refused = launched.filter(isRefused);
					const [first] = refused;
					if (first !== undefined) return actionNotOK(refused.map((one) => one.refused.issue).join("; "), { remedy: first.remedy });
					const instances = launched.filter((one) => !isRefused(one));
					return actionOKWithProducts({ instances, ...counted(instances.length) });
				},
			},
			provisionSpace: {
				descriptionMedia: MEDIA_TYPE.markdown,
				processGrants: FORKS_HAIBUN,
				gwta: `provision the space {space: ${PEER_SPACE_DOMAIN.request}} from {template: ${RUN_DOMAIN.place}}`,
				capability: SUPERVISOR_CAPABILITIES.launch,
				description:
					"Provisions a space for its owners from a template, a config file that spaces extend and that isn't run itself, such as space.base.json, beside the features each space runs, and starts it: it writes the space's directory under SPACES_DIR by its name, with a config that extends the template's and states the space's owners, origins, port and quorum, and starts an instance there, which writes its data in that directory alone. The products carry the space's instance as `start a haibun instance` returns it, and this process's store records the space with the status serving. The step is refused when SPACES_DIR isn't set, when the template isn't a config file, can't be read or its steppers can't be loaded, when the space's quorum is larger than its number of distinct owners, when the quorum is above one and the template's steppers don't declare QUORUM, or when this process already has the space and it isn't stopped. The space stops after it has served no request for IDLE_STOP_SECONDS, and a request to its port starts it again.",
				contract: { products: INSTANCE_DOMAIN.started, changes: [] },
				action: ({ space, template }) => this.provisioned(space, template),
			},
			stopSpace: {
				gwta: `stop the space {space: ${PEER_SPACE_DOMAIN.name}}`,
				capability: SUPERVISOR_CAPABILITIES.stop,
				description:
					"Stops a space this process provisioned, whether it serves or is idle. It ends the space's instance and doesn't listen on its port afterwards, so a request from an open page doesn't start the space again. The space starts again only when it is provisioned again, for example with owners an operator adds once they have enrolled their passkeys. The space's record shows that it stopped. Refused when this process didn't provision the space, or when the space is starting or already stopped this way.",
				contract: { actionType: OUTSIDE_ACTION.update, changes: [field(PEER_SPACE_RECORD_DOMAIN, "status"), field(PEER_SPACE_RECORD_DOMAIN, "generatedAtTime")] },
				action: ({ space }) => this.stopped(space),
			},
			restartInstance: {
				processGrants: FORKS_HAIBUN,
				gwta: `restart the haibun instance on port {port: number}`,
				capability: SUPERVISOR_CAPABILITIES.launch,
				description:
					"Stop an instance this process launched, and launch it again with the same bases, config, port and host id. The step waits until the instance serves. An instance serves its source as it was when the instance started, so a change to that source takes effect after a restart. The process that restarts an instance is never the instance it restarts.",
				contract: { products: INSTANCE_DOMAIN.started, changes: [] },
				action: async ({ port }, step) => {
					const held = this.launchedInstance(port);
					if (held.space !== null)
						return refusedResult(
							fieldRefusal(
								RUN_FIELD.port,
								`port ${port} belongs to the space ${held.space}, which can't be restarted this way. The spaces ticker stops a space when it is idle, and a request to its port starts it again`,
							),
						);
					const feature = this.feature.signal;
					this.admitted(held.launch);
					await supervisorPorts.processes.terminate(held.child);
					this.children = this.children.filter((c) => c !== held);
					return launchResult(await this.launchedBy(step, held.launch, feature));
				},
			},
			reachInstance: {
				descriptionMedia: MEDIA_TYPE.markdown,
				gwta: `reach the steps of the haibun instance on port {port: number}`,
				readsQualifiers: ["signingAs"],
				description:
					"Register the steps of an instance this process launched, under the instance's host id. A caller then calls one as `on host {id}, <step>`, and it is dispatched and gated as a local step is. The instance lists only the steps that this process's capabilities at the instance allow. Reading the steps requires a read capability, and the instance delegates that capability to its launcher's key. The steps stay registered across a restart, since a restart keeps the instance's port and host id.",
				contract: { actionType: OUTSIDE_ACTION.send, changes: [] },
				action: async ({ port }) => {
					this.launchedInstance(port);
					await this.registerHost(localOrigin(port));
					return OK;
				},
			},
			startRun: {
				descriptionMedia: MEDIA_TYPE.markdown,
				processGrants: FORKS_HAIBUN,
				gwta: `start a haibun run of {where: ${RUN_DOMAIN.place}} matching {filter: ${RUN_DOMAIN.featureFilter}} from {from: ${RUN_DOMAIN.place}} on port {port: ${DOMAIN_NUMBER}} as run {run: ${RUN_DOMAIN.name}} host {hostId: ${DOMAIN_NUMBER}}`,
				capability: SUPERVISOR_CAPABILITIES.run,
				description:
					"Run features from a directory in a child of this process. The filter selects the features. The step doesn't await the child, so the caller can watch it while it executes (see `read the haibun run`). The child starts in the `from` directory, because a config's relative stepper paths and a base's served files resolve against the directory in which a run starts. That directory is usually the base itself. For a base whose runs start in its parent directory, it is that parent. The child's web server takes the given port, so two runs can execute at once without both taking a default port. Port zero leaves a run on the ports its features declare. With host zero, a run ends when its features finish. With a host above zero, a run stays up and takes that host id, and this process registers its steps. A caller then calls one of those steps as `on host {id}, <step>`, without a second calling mechanism. A run that stays up needs a port of its own, since a caller can't reach a run that doesn't have an address.",
				contract: { products: RUN_DOMAIN.started, changes: [] },
				action: async ({ where, filter, from, port, run, hostId }) => {
					const standing = hostId > 0;
					if (standing && port <= 0)
						return refusedResult(fieldRefusal(RUN_FIELD.port, "a run with a host id above 0 stays up, so it needs a port above 0. Pass a port, or use host 0"));
					const { dir, config, bases } = configIn(this.getWorld(), "start run", where);
					const runHost = standing ? hostId : DEFAULT_HOST_ID;
					// A run's starting directory determines how its relative paths resolve, so the caller passes it, or the config whose directory it
					// is. An empty `from` uses this process's directory, which one that names it is admitted as.
					const own = process.cwd();
					const cwd = path.resolve(from) !== own ? admittedPlace(this.getWorld(), "start run", from, () => path.dirname(locatedConfig(from, own))) : own;
					// A port above zero makes a run addressable. A standing run also gets STAY, so its endpoint stays up after its features finish.
					// Port 0 leaves a run on the ports its features declare. A feature that asserts a default port needs port 0. A run that isn't
					// standing ends when its features end.
					const env = runEnvironment(shellEnvironment(), port, standing, runHost, this.inheritedOptions());
					// The started process reads its features' last traces. It runs each feature whose reads changed, and each feature that read its output.
					// The filter is a caller's text, so it follows the end of the options and isn't read as one.
					const args = ["-c", config, OPTION_ONCE, OPTIONS_END, bases.join(","), filter];
					const started = await this.startRun({ run, args, cwd, port, standing, hostId: runHost, env, refusesRepeat: true });
					if (notStarted(started)) return refusedResult(started.refusal);
					const { held } = started;
					const products = actionOKWithProducts(startedRunProducts(run, dir, filter, held));
					if (!standing) return products;
					// Callers call a standing run's steps. A standing run whose steps don't register fails at start rather than at a
					// later call. The child is terminated so it doesn't hold a port that a caller can't reach.
					const unregistered = await this.registerRunHost(held, port);
					if (unregistered === undefined) return products;
					const said = held.tail.since(0).output.slice(-STDERR_TAIL_CHARS);
					await supervisorPorts.processes.terminate(held.child);
					this.runs.delete(run);
					return refusedResult(
						fieldRefusal(
							unregistered.refused.field,
							`"${run}" didn't complete the handshake as host ${hostId} on port ${port}: ${unregistered.refused.issue}. This process stopped it. Correct the cause shown in its output${said ? `\n${said}` : ""}`,
						),
					);
				},
			},
			startRunStating: {
				processGrants: FORKS_HAIBUN,
				gwta: `start a haibun run stating {statements: ${RUN_STATEMENTS_DOMAIN}} over {where: ${RUN_DOMAIN.place}} as run {run: ${RUN_DOMAIN.name}}`,
				capability: SUPERVISOR_CAPABILITIES.run,
				description:
					"Runs statements in a child of this process, without a feature file, as haibun-cli runs each --statement. The child reads the config and the backgrounds of the named directory, starts in that directory, executes the statements in order and ends. Its features don't run. A caller reads its output and waits for its end by the name given. The statements can do whatever the child may do, so a feature of this instance alone states them, and any other call is refused.",
				contract: { products: RUN_DOMAIN.started, changes: [] },
				action: async ({ statements, where, run }) => {
					if (!isOwnWork(inCall())) return refusedResult(fieldRefusal(RUN_FIELD.statements, STATEMENTS_OF_CALLER_REFUSAL));
					const { dir, config, bases } = configIn(this.getWorld(), "start run", where);
					const env = runEnvironment(shellEnvironment(), 0, false, DEFAULT_HOST_ID, this.inheritedOptions());
					const args = ["-c", config, ...statements.map((statement) => `${OPTION_STATEMENT}=${statement}`), OPTIONS_END, bases.join(",")];
					const started = await this.startRun({ run, args, cwd: dir, port: 0, standing: false, hostId: DEFAULT_HOST_ID, env, refusesRepeat: false });
					return notStarted(started) ? refusedResult(started.refusal) : actionOKWithProducts(startedRunProducts(run, dir, "", started.held));
				},
			},
			showInstances: {
				capability: SUPERVISOR_CAPABILITIES.read,
				gwta: "show the haibun instances",
				description:
					"Lists the instances this process launched, including its spaces, and the runs it started. Each instance entry gives its host id, its origin, its label (the space's name for a space) and its status, which is the space's status for a space and serving otherwise. Each run entry gives its status: running or ended.",
				contract: { actionType: OUTSIDE_ACTION.read, products: DOMAIN_INSTANCES },
				action: () =>
					Promise.resolve(
						actionOKWithProducts({
							instances: [
								...this.children
									.filter(({ space }) => space === null)
									.map(({ label, launch }) => ({ hostId: launch.hostId, origin: localOrigin(launch.port), label, status: SPACE_STATUS.serving })),
								...[...this.spaces.values()].map(({ space }) => ({ hostId: space.hostId, origin: localOrigin(space.port), label: space.name, status: space.status })),
							],
							runs: [...this.runs].map(([run, held]) => ({ run, status: runStatus(held) })),
							...counted(this.children.filter(({ space }) => space === null).length + this.spaces.size),
						}),
					),
			},
			readRun: {
				gwta: `read the haibun run {run: ${RUN_DOMAIN.name}} since {cursor: number}`,
				capability: SUPERVISOR_CAPABILITIES.read,
				// The caller receives the output in the products. The retained event records the output's length rather than
				// writing the text again.
				retainProducts: (products: Record<string, unknown>) => ({ ...products, output: `${typeof products.output === "string" ? products.output.length : 0} chars` }),
				description:
					"A run's process output since a cursor, whether it is still running, and the counts and first failure accrued from its events. The process output is the only record of a run that fails before it serves. A serving run's events carry seqPaths and outcomes. The returned cursor is where the next read starts, so a read doesn't return the same output twice.",
				contract: { actionType: OUTSIDE_ACTION.check, products: RUN_DOMAIN.read, changes: [] },
				action: ({ run, cursor }) => this.readRun(run, cursor),
			},
			runEnded: {
				gwta: `the haibun run {run: ${RUN_DOMAIN.name}} has ended since {cursor: number}`,
				descriptionMedia: MEDIA_TYPE.markdown,
				waitsForEvent: true,
				capability: SUPERVISOR_CAPABILITIES.read,
				description:
					"Passes once a run has exited, or, for a run that stays up, once it reports that its features finished, and returns readRun's products since the cursor. A run that doesn't stay up ends with its process, so its exit code is read once it passes. It waits for that event up to the time limit of the `until` around it, and returns as soon as one arrives, so `until` calls it once. When the limit passes first, it fails with a message that the haibun run hasn't finished. The caller can then read that run, wait again, or stop it with `stop the haibun run`.",
				refutedByRead: true,
				contract: { actionType: OUTSIDE_ACTION.check, products: RUN_DOMAIN.read, changes: [] },
				action: ({ run, cursor }) => this.runEnded(run, remainingWait(this.getWorld()), cursor),
			},
			stopRun: {
				gwta: `stop the haibun run {run: ${RUN_DOMAIN.name}}`,
				capability: SUPERVISOR_CAPABILITIES.stop,
				description:
					"Ends a run this process started, whether or not it has finished. A run that stays up keeps its port until it is stopped. Each of its levels that hadn't ended is recorded as stopped.",
				contract: { actionType: OUTSIDE_ACTION.update, products: RUN_DOMAIN.stopped, changes: [] },
				action: async ({ run }) => {
					const held = this.startedRun(run);
					await supervisorPorts.processes.terminate(held.child);
					// The child has ended, so another run may take its name whether or not the records of its levels can be written.
					this.runs.delete(run);
					await this.stopLevels(held);
					await held.recording.written;
					return actionOKWithProducts({ run });
				},
			},
		},
		OUTSIDE_ACTION.create,
	);

	/** Runs a config of a suite to its end: the command line `args` from `cwd`, with the shell's environment `shell`, as a run of this
	 *  process named and its output marked with `label`. Returns its exit code, or 0 where --once finds each of its features
	 *  current, so its process doesn't start. The records of its levels are in this process's store once it returns. */
	async runToEnd(args: readonly string[], cwd: string, label: string, shell: NodeJS.ProcessEnv): Promise<number> {
		let started: TStarted;
		try {
			// U-DECISION: a suite's config reads the shell environment a person started the suite from, as it did when the suite spawned
			// it, and not only the operating system's variables that runEnvironment passes a run a feature starts.
			// A suite's run has no caller, so this instance starts it as its own act.
			started = await runAsInstance(() =>
				this.startRun({ run: label, args: [...args], cwd, port: 0, standing: false, hostId: DEFAULT_HOST_ID, env: shell, refusesRepeat: false, label, hashed: this.suiteHashes }),
			);
		} catch (e) {
			console.error(`${label} ${errorDetail(e)}`);
			return 1;
		}
		if (notStarted(started)) {
			if (started.ended !== 0) console.error(`${label} ${refusalSaid(started.refusal.refused, started.refusal.remedy)}`);
			return started.ended;
		}
		const { held } = started;
		// The child's streams close after it exits, so its last output is read, and the records of its last moves written, once they close.
		if (!supervisorPorts.processes.hasEnded(held.child)) await new Promise((resolve) => held.child.once("close", resolve));
		this.runs.delete(label);
		const unread = held.outcome.unread === undefined ? undefined : unreadEventSaid(held.outcome.unread);
		const incomplete = await held.recording.written.then(
			() => unread,
			(e: unknown) => `this process couldn't write the records of its run: ${errorDetail(e)}`,
		);
		if (incomplete !== undefined) {
			console.error(`${label} ${SYMBOLS.failed.glyph} ${incomplete}`);
			return 1;
		}
		const ended = held.ended === null ? EXIT_SIGNALLED : held.ended;
		// A run's log is its monitor's, which a run that writes its events may leave out, so its outcome is stated from its events.
		console.info(
			endedLine(label, held.outcome.actuality, ended, { tookMs: this.getWorld().clock.now() - held.forkedAt, waitedMs: held.forkedAt - (this.suite?.began ?? held.forkedAt) }),
		);
		return ended;
	}

	/** Starts a run, or returns why it doesn't start. It takes the name and a place among MAX_RUNNING before it first awaits, so two starts
	 *  at once don't both take one name or the last place. */
	private async startRun(asked: TRunRequest): Promise<TStarted> {
		const refusal = this.runs.has(asked.run) || this.starting.has(asked.run) ? runHeldRefusal(asked.run) : this.runningRefusal();
		if (refusal !== undefined) return notStartedFor(refusal);
		return await reserving(this.starting, asked.run, () => this.forkedRun(asked));
	}

	/** Returns the refusal of a start on `port` where a process already responds there, which describes that process. A child given its port fails at
	 *  boot, and the other process would be taken for the child. Port 0 leaves a run on the ports its features declare. */
	private async occupiedRefusal(port: number): Promise<TFieldRefusal | undefined> {
		const answering = port > 0 ? await supervisorPorts.processes.occupant(port) : undefined;
		return answering === undefined ? undefined : fieldRefusal(RUN_FIELD.port, portInUseRefusal(port, answering));
	}

	/** Forks the CLI with the command line `args` from `cwd`, and doesn't await the child. This process supervises the child, and readRun
	 *  reads its output. It doesn't fork where --once finds each feature current, or, where `refusesRepeat` holds, where the features have
	 *  a recorded outcome against their present dependencies, and returns why with the exit status the run takes. */
	private async forkedRun({ run, args, cwd, port, standing, hostId, env: given, refusesRepeat, label, hashed }: TRunRequest): Promise<TStarted> {
		const feature = this.feature.signal;
		if (!supervisorPorts.fs.existsSync(cwd)) return notStartedFor(fieldRefusal(RUN_FIELD.from, `the starting directory ${cwd} doesn't exist`));
		const command = runCommandOf(args, cwd, supervisorPorts.fs);
		const config = new ConfigReader(supervisorPorts.fs).fileFrom(command.configBases);
		const server = serverOf(command.config, given);
		admitStart(`a run of ${config} in ${cwd}`, server);
		const occupied = await this.occupiedRefusal(port);
		if (occupied !== undefined) return notStartedFor(occupied);
		// A run's key names the child's actuality and each of its actuality features, so this process writes the records of
		// the actuality's levels under the names the child's own records take. A key is the time a run started, later than
		// every key this process gave before.
		this.lastKey = Math.max(this.getWorld().clock.now(), this.lastKey + 1);
		const naming = { key: String(this.lastKey), hostId };
		const env = { ...given, [KEY_ENV]: naming.key };
		// This process reads what the child's launcher reads before its features run, from the environment the child receives, so it
		// determines as that launcher would whether a run given --once starts, and a run that wouldn't start doesn't fork a process.
		const refusal = await this.repeatRefusal(run, command, env, config, refusesRepeat, naming, hashed, label);
		if ("refusal" in refusal) return refusal.refusal;
		if (feature.aborted) return notStartedFor(fieldRefusal(RUN_FIELD.port, STARTED_FEATURE_ENDED));
		if (port > 0) this.holdSignInAt(port, server.user);
		// A standing run can outlive its feature, but not this process.
		// The child's launcher takes the verification this process read, so it doesn't read the dependencies again.
		const handoff = refusal.handed === undefined ? env : { ...env, [VERIFICATION_HANDOFF]: supervisorPorts.actualities.handOver(refusal.handed, os.tmpdir()) };
		const child = supervisorPorts.processes.forkCli(args, { cwd, env: handoff });
		const ask = inCall()?.ask;
		const subject = supervisorPorts.runSubject(config, TEST_SUBJECT_KIND.config);
		const stated = {
			...(ask === undefined ? {} : { [SEQ_PATH_EDGE.askedIn]: ask }),
			...(standing ? { [SEQ_PATH_FIELD.ranOn]: localOrigin(port) } : {}),
			...(refusal.handed === undefined ? {} : verifiedFields(refusal.handed, subject)),
		};
		const held: TRun = {
			child,
			tail: new RunTail(RUN_TAIL_CHARS),
			outcome: emptyOutcome(naming.key),
			ended: null,
			waiters: [],
			forkedAt: this.getWorld().clock.now(),
			standing,
			recording: this.newRecording(naming, stated, subject),
		};
		held.recording.writeSubject(this.suite?.subject);
		child.events.on("data", (data) => this.take(held, String(data)));
		for (const output of [child.stdout, child.stderr]) output?.on("data", (data) => held.tail.append(String(data)));
		// A person reads a supervised run's log as it arrives while this process reads its events.
		if (label !== undefined) supervisorPorts.processes.print(child, label);
		child.once("exit", (code) => {
			held.ended = typeof code === "number" ? code : EXIT_SIGNALLED;
		});
		this.runs.set(run, held);
		return { held };
	}

	/** Returns why a run of `command` with `env` doesn't start, with the exit status it takes, or the verification it starts with: --once finds
	 *  each feature current, or, where `refusesRepeat` holds, the features have a recorded outcome against their present dependencies. The child's
	 *  launcher takes that verification in place of reading it again. Where an option or its run policy doesn't read, the child
	 *  starts without a verification, and the child's launcher states the error and returns 1, which the caller reads. */
	private async repeatRefusal(
		run: string,
		command: TRunCommand,
		env: NodeJS.ProcessEnv,
		config: string,
		refusesRepeat: boolean,
		naming: TLevelNaming,
		hashed?: TRootHashes,
		label?: string,
	): Promise<{ refusal: TStarted } | { handed: TVerified }> {
		let read: Awaited<ReturnType<typeof launchReadOf>>;
		try {
			// A rehearsal's process holds no records of its own, so its plan reads the evidence its repository's store holds, and writes none.
			const evidence = command.parsed.dryRun ? supervisorPorts : ownEvidencePorts(this.getWorld().shared.getStore());
			read = await launchReadOf(command, env, evidence, { hashed });
		} catch {
			// The child's launcher reads the same options, states the error and returns 1, which the caller reads as the child's exit and output.
			return { handed: undefined };
		}
		const { verification, held } = read;
		if (label !== undefined) this.saidPlanned(label, command, read);
		// A test run's dependencies hold as they were, which a note that they changed moves, so the refusal states both and calls that note.
		const refusal = runStateRefusal(run, RUN_DEPENDENCIES.unchanged, RUN_DEPENDENCIES.changed, NOTE_CHANGED_STEP);
		if (held !== undefined && verification !== undefined) await this.writeSkipped(config, naming, verification);
		if (held !== undefined) return { refusal: { ended: held, refusal } };
		// The child records each outcome with the conditions it ran under, so a run whose features have one would repeat it.
		if (!refusesRepeat || recordedOutcome(supervisorPorts, verification) === undefined) return { handed: command.parsed.dryRun ? read.planning : verification };
		if (verification !== undefined) await this.writeSkipped(config, naming, verification);
		return { refusal: notStartedFor(refusal) };
	}

	/** Prints how many of a suite's config's features its plan runs again and how many hold as they were, as soon as the plan is read, for a run given --once. */
	private saidPlanned(label: string, command: TRunCommand, { start, planning }: Awaited<ReturnType<typeof launchReadOf>>): void {
		const evidence = planning === undefined || !runsOnce(command.parsed, start.stated.options) ? undefined : supervisorPorts.actualities.evidenceAgainst(planning);
		if (evidence === undefined) return;
		const stale = planOf(evidence).length;
		if (this.suite !== undefined && !this.suite.setupStated) {
			this.suite.setupStated = true;
			const { roots, listings } = this.suiteHashes;
			console.info(
				`${this.suite.name}: loaded the steppers and hashed ${roots.size} roots in ${listings.size} repositories in ${seconds(this.getWorld().clock.now() - this.suite.began)}`,
			);
		}
		console.info(`${label} planned: ${stale} stale, ${evidence.listed.length - stale} current`);
	}

	/** Writes the record of a config that --once skipped, as of a run that ended without a feature running: the config as the test subject, a
	 *  level for the actuality and for each feature its last actuality ran, each ended untested, and the assertion of each feature, whose
	 *  result states the cause `unchanged` with the instant of the actuality the decision compared against. */
	// X-DECISION: a feature skipped as unchanged ends untested, EARL's outcome of a test that wasn't carried out.
	private async writeSkipped(config: string, naming: TLevelNaming, verification: NonNullable<Awaited<ReturnType<typeof launchReadOf>>["verification"]>): Promise<void> {
		const evidence = supervisorPorts.actualities.evidenceAgainst(verification);
		if (evidence === undefined) throw new Error(`${config} was skipped as unchanged, but its repository's store holds no earlier actuality to compare against`);
		const subject = supervisorPorts.runSubject(config, TEST_SUBJECT_KIND.config);
		const recording = this.newRecording(naming, {}, subject);
		recording.writeSubject(this.suite?.subject);
		const ids = supervisorPorts.actualities
			.lastResultsAgainst(verification)
			.flatMap(({ path: featurePath, names }) => names.map((featureName) => ({ featurePath, featureName })))
			.map((feature, i) => ({ id: `feature ${i + 1}`, ...feature }));
		const ended = { status: LEVEL_STATUS.untested };
		const cause: TCause = { kind: CAUSE.unchanged, age: evidence.age };
		const moves: TActualityMove[] = [
			{ type: EVENT_TYPE.actuality, stage: "start", id: "actuality", in: verification.bases },
			...ids.flatMap(({ id, featurePath, featureName }): TActualityMove[] => [
				{ type: EVENT_TYPE.feature, stage: "start", id, featurePath, featureName },
				{ type: EVENT_TYPE.feature, stage: "end", id, ...ended, cause },
			]),
			{ type: EVENT_TYPE.actuality, stage: "end", id: "actuality", ...ended },
		];
		let actuality = INITIAL_ACTUALITY;
		for (const move of moves) {
			actuality = transition(actuality, move);
			recording.writeLevel({ move, after: actuality, timestamp: this.getWorld().clock.now() });
		}
		await recording.written;
	}

	/** Reads a chunk of a run's events: it moves its machine, writes the records of the levels the chunk moved and the assertions of the
	 *  waypoints its lines reached, and wakes its waiters where the chunk ended its actuality, whether or not it keeps serving. */
	protected take(held: TRun, text: string): void {
		const wasFinished = actualityEnded(held.outcome.actuality);
		held.recording.writeRead(readRunEvents(held.outcome, text));
		if (!wasFinished && actualityEnded(held.outcome.actuality)) for (const wake of held.waiters.splice(0)) wake();
	}

	/** The principal that performs a run: the one its caller proved, else the agent its call is attributed to, such as the test runner, else the one that
	 *  performs the call (`performingPrincipal`), which is this instance for its own call, as a suite's, and for an outside caller that proved no key. */
	private readonly performer = (): string => inCall()?.principal ?? stepAttributedTo() ?? performingPrincipal(this.getWorld());

	/** The recording of a run `naming` names, into the world's store at this process's clock, performed by the caller of the step in progress.
	 *  A read of a run awaits its writes, so a write that fails fails the read with its cause. */
	private newRecording(naming: TLevelNaming, stated: Record<string, unknown>, subject: TRunSubject): RunRecording {
		return new RunRecording(
			() => this.getWorld().shared.getStore(),
			() => recordTime(this.getWorld()),
			naming,
			this.performer(),
			stated,
			subject,
		);
	}

	/** Ends as stopped each level of a run's actuality that hasn't ended, innermost first, so the records of a stopped
	 *  run's actuality state that it stopped. It reads the levels once the records of a run's moves are written. */
	private async stopLevels(held: TRun): Promise<void> {
		await held.recording.written;
		const timestamp = this.getWorld().clock.now();
		for (const { id, level } of held.recording.runningLevels()) {
			const move: TActualityMove = { type: z.enum(ACTUALITY_LEVELS).parse(level), stage: "end", id, status: LEVEL_STATUS.stopped };
			held.outcome.actuality = transition(held.outcome.actuality, move);
			held.recording.writeLevel({ move, after: held.outcome.actuality, timestamp });
		}
	}

	/**
	 * Registers a standing run's steps in this process under its host id, once it completes the handshake. Returns why the
	 * steps weren't registered where the child exits, or its features end, before it responds.
	 *
	 * A standing run is another host. readRemoteHost reads the host id through the same handshake and fetches the host's
	 * step descriptors, and their proxy tools are injected into this registry under `{hostId}:{method}`. A caller then calls one of
	 * its steps as `on host {hostId}, <step>`, and it is dispatched and gated as a local step is. A run that doesn't serve
	 * doesn't register steps, since it doesn't respond to a call.
	 */
	private async registerRunHost(held: TRun, port: number): Promise<TFieldRefusal | undefined> {
		const url = localOrigin(port);
		const begun = await this.awaitBegin(url, false, () => runStopped(held));
		if (isRefused(begun)) return begun;
		// The steps are registered for this whole process, so the instance reads them as its own act, whichever agent the start is attributed to. Each later call of one is its caller's.
		await runAsInstance(() => this.registerHost(url));
		return undefined;
	}

	/** Holds the sign-in of `user` for the origin of `port`, and records the origin for endFeature to release.
	 *  Returns without holding a sign-in when `user` is undefined. */
	private holdSignInAt(port: number, user: TBasicAuthUser | undefined): void {
		if (!user) return;
		const url = localOrigin(port);
		instanceSignIns.hold(url, user);
		this.signedInAt.add(url);
	}

	/** Registers the steps of the host at `url` in this process, under the host id from its handshake. */
	private async registerHost(url: string): Promise<void> {
		const world = this.getWorld();
		const rpc = supervisorPorts.hosts.steps(url, requestSigner(world.runtime, requestInCall));
		runRegistry(world).inject(remoteTools(rpc, url, await readRemoteHost(rpc, url)));
	}

	/** Waits until a child responds to the action.begin handshake, and returns its response. Every remote surface begins with
	 *  that handshake. Where `serving` is true, a response is ready only once it states that the child serves. `stopped` reads
	 *  the child's exit and its events, and returns why it stopped before it responded. The wait returns that reason where an
	 *  attempt made after the child stopped doesn't respond as ready. */
	private async awaitBegin(url: string, serving: boolean, stopped: () => string | undefined): Promise<THandshake | TFieldRefusal> {
		const { clock } = this.getWorld();
		const withinMs = this.beginWithinMs();
		const outcome = await waitUntil<THandshake | TFieldRefusal>(clock, withinMs, READY_POLL_MS, async () => {
			const reason = stopped();
			const begun = await begins(url);
			if (begun !== undefined && (begun.serving || !serving)) return begun;
			return reason === undefined ? undefined : fieldRefusal(RUN_FIELD.where, reason);
		});
		return outcome ?? fieldRefusal(BEGIN_WITHIN_MS_OPTION, `${url} ${beginWithinRefusal(withinMs)}`);
	}

	/** Returns a run's read once it exits, or, for a standing run, once it reports that its features finished, or fails after `limit` milliseconds.
	 *  The child's exit event and that report wake the wait, so this step doesn't poll. */
	private async runEnded(run: string, limit: number, cursor: number) {
		const held = this.startedRun(run);
		const ended = (): boolean => held.ended !== null || (held.standing && actualityEnded(held.outcome.actuality));
		if (!ended()) {
			await new Promise<void>((resolve) => {
				const done = () => {
					cancel();
					held.child.off("exit", done);
					held.waiters = held.waiters.filter((w) => w !== done);
					resolve();
				};
				const cancel = this.getWorld().clock.after(limit, done, true);
				held.child.once("exit", done);
				// A standing run doesn't exit, so its report that its features finished wakes this wait.
				if (held.standing) held.waiters.push(done);
			});
		}
		if (!ended()) return refutedResult(runStateRefusal(run, RUN_STATE.running, RUN_STATE.ended, READ_RUN));
		return this.readRun(run, cursor);
	}

	/** Returns a run's output since `cursor`, its status, and the outcome accrued from its events, once the records of its
	 *  levels are written. The read of a run with an event that couldn't be read fails, since that event may state a failure the outcome lacks. */
	private async readRun(run: string, cursor: number) {
		const held = this.startedRun(run);
		await held.recording.written;
		const { actuality, images, report, unread } = held.outcome;
		const products = {
			run,
			images,
			status: runStatus(held),
			exitCode: held.ended,
			...held.tail.since(cursor),
			features: actuality.features.length,
			actuality: actuality.status,
			steps: actuality.steps,
			failures: recordedFailures(held.recording.naming, actuality),
			...counted(actuality.failures.length),
			...(report === undefined ? {} : { report }),
		};
		return unread === undefined ? actionOKWithProducts(products) : { ...actionNotOK(unreadEventSaid(unread)), products };
	}

	/** Returns the environment names of the options a child receives: the base options and this process's steppers' options that declare
	 *  themselves inherited. */
	private inheritedOptions(): string[] {
		return [...inheritedBaseOptionNames(), ...inheritedOptionNames(this.steppers)];
	}

	/** Launches an instance and records its launch. startInstance and restartInstance both call it, so a restarted instance is launched as it was first launched. */
	private async launchedBy(step: TFeatureStep, launch: TLaunch, feature = this.feature.signal): Promise<TLaunched> {
		const launched = await this.launch(launch, null, feature);
		// A launch refused before it forks a child has no handshake to record: the process on its port is another one.
		if (this.children.some((child) => child.launch === launch)) await this.recordLaunch(step, launch, launched);
		return launched;
	}

	/** Writes what the handshake of a launch states: the verdict of the waypoint `instanceServes` names, as the EARL assertion that the line
	 *  `step` made, and, for an instance that serves, its record. The verdict is refuted where the launch was refused. */
	private async recordLaunch(step: TFeatureStep, { dir, port, hostId }: TLaunch, launched: TLaunched): Promise<void> {
		const world = this.getWorld();
		const store = world.shared.getStore();
		const origin = localOrigin(port);
		const at = recordTime(world);
		const reached = {
			seqPath: formatSeqPath(step.seqPath),
			outcome: instanceServes(origin),
			...(isRefused(launched) ? { verdict: VERDICT.refuted, error: launched.refused.issue } : { verdict: VERDICT.proved }),
			lines: [],
		};
		await runAsInstance(async () => {
			await writeWaypointAssertions(store, instanceSubject(origin), world.tag, [reached], at);
			if (!isRefused(launched))
				await store.merge({ "@type": INSTANCE_LABEL, origin, hostId, site: launched.site, directory: dir, accessLevel: INSTANCE_LEVEL, generatedAtTime: at });
		});
	}

	/** Returns the environment of the instance `launch` starts and its web server, read as the instance reads it, once the call in force admits the start. */
	// C-DECISION: a step admits a start before its first effect, and `launch` admits it again, since a space also starts for a request to its port.
	private admitted({ dir, config, port, hostId, own }: TLaunch): { env: NodeJS.ProcessEnv; server: TRunServer } {
		// The child inherits this process's environment with its own port, so it can't read the launcher's port from it.
		// This process passes the launcher's origin as LAUNCHED_FROM in HAIBUN_ENV. A launched instance reads it as
		// $LAUNCHED_FROM$ to mount the launcher's store and report to the launcher without naming a port in its source. The
		// launcher's port is its module option, whether its group's config or its environment states it.
		const launcherPort = this.getWorld().moduleOptions[INSTANCE_PORT_ENV];
		// The instance receives the launcher's origin alone of this process's variables, so it doesn't read what this process's env states.
		const passed = launcherPort ? { HAIBUN_ENV: `${LAUNCHED_FROM}=${localOrigin(Number(launcherPort))}` } : {};
		// An instance serves, so it stays after its features end, as a standing run does.
		const env = { ...runEnvironment(shellEnvironment(), port, true, hostId, this.inheritedOptions()), ...passed, ...own };
		// The child reads the config its command line names, which a space's config names beside its template's directory.
		const server = serverOf(new RunConfig(supervisorPorts.fs, new ConfigReader(supervisorPorts.fs).ofBases([config]), dir), env);
		admitStart(`an instance of ${config} in ${dir}`, server);
		return { env, server };
	}

	/** Forks an instance and waits until it serves, or doesn't fork it where `feature`, the one its start was asked for in, has ended. The instance is
	 *  that of the space `space` where it names one. */
	private async launch(launch: TLaunch, space: string | null, feature: AbortSignal): Promise<TLaunched> {
		const { dir, config, bases, port, hostId } = launch;
		const { env, server } = this.admitted(launch);
		const occupied = await this.occupiedRefusal(port);
		if (occupied !== undefined) return occupied;
		if (feature.aborted) return fieldRefusal(RUN_FIELD.port, STARTED_FEATURE_ENDED);
		// The child's cwd is its base, since a base's config paths are relative to that base. A launched instance whose
		// stepper paths resolved against the launcher's directory couldn't load its own steppers. The child ends with this
		// process: a staying session that ends by signal terminates its children.
		const child = supervisorPorts.processes.forkCli(["-c", config, OPTIONS_END, bases.join(",")], { cwd: dir, env });
		supervisorPorts.processes.print(child, `[instance:${hostId}]`);
		const stderrTail = new RunTail(STDERR_TAIL_CHARS);
		child.stderr?.on("data", (data) => stderrTail.append(String(data)));
		// The child's actuality holds the step that fails before it serves.
		const outcome = emptyOutcome();
		child.events.on("data", (data) => void readRunEvents(outcome, String(data)));
		this.children.push({ child, label: `${dir} host ${hostId}`, launch, space });

		this.holdSignInAt(port, server.user);
		const url = localOrigin(port);
		// Ready means serving: the instance's feature has executed every step that sets it up. Its port responds before then, and
		// a caller that treated that response as ready would race the steps the feature executes after listening.
		const begun = await this.awaitBegin(url, true, () => stoppedBeforeServing(dir, child, outcome, stderrTail));
		if (isRefused(begun)) return begun;
		// The handshake verifies that the child took the assigned host id. An unchecked wrong hostId would break seqPath and site uniqueness.
		if (begun.hostId !== hostId)
			return fieldRefusal(
				RUN_FIELD.port,
				`instance at ${url} reports hostId ${begun.hostId} instead of the assigned ${hostId}. Another process may be using that port. Stop that process, or choose another port`,
			);
		return { url, site: begun.site, hostId };
	}

	/** Provisions the space `request` states from the template `template` names, and starts it. Refuses where SPACES_DIR isn't stated,
	 *  this process holds the space and it isn't stopped, the template isn't there or doesn't read, or its steppers can't state the
	 *  space's quorum. */
	private async provisioned(request: TPeerSpaceRequest, template: string): Promise<TActionResult> {
		const spacesDir = getStepperOption(this, SPACES_DIR, this.getWorld());
		if (spacesDir === undefined) return refusedResult(fieldRefusal(SPACES_DIR, SPACES_DIR_UNSTATED));
		const feature = this.feature.signal;
		const held = this.spaces.get(request.name);
		const state = this.provisioning.has(request.name) ? SPACE_STATUS.provisioned : held?.space.status;
		if (state !== undefined && state !== SPACE_STATUS.stopped)
			return actionRefused(
				{ cause: REFUSAL_CAUSE.lifecycle, record: { persistedAs: PEER_SPACE_LABEL, id: request.name }, state, requires: [SPACE_STATUS.stopped] },
				{ do: REMEDY.edit, field: SPACE_FIELD.space },
			);
		let bases: TBases;
		try {
			bases = templateIn(this.getWorld(), template);
		} catch (e) {
			if (e instanceof RefusalError) throw e;
			return spaceRefused(templateUnread(errorDetail(e)));
		}
		// The space's config extends its template's, and its environment states its port, so its web server is read before its directory is written.
		this.admitted({ ...bases, port: request.port, hostId: request.hostId, own: {} });
		const provisioned = await reserving(this.provisioning, request.name, async () => {
			const written = await provisionSpace(supervisorPorts, request, bases, path.resolve(spacesDir), recordTime(this.getWorld()));
			if (isSpaceRefusal(written)) return written;
			if (held !== undefined) await this.endWake(held);
			const { space, dir, config } = written;
			const launch = { dir, config, bases: written.bases, port: space.port, hostId: space.hostId, own: { TMPDIR: path.join(dir, SPACE_TMP) } };
			const provisionedSpace: TSpaceHeld = { space, launch, feature, servingSince: 0, listener: null, moving: null };
			if (!feature.aborted) this.spaces.set(space.name, provisionedSpace);
			return provisionedSpace;
		});
		if (isSpaceRefusal(provisioned)) return spaceRefused(provisioned);
		if (feature.aborted) return refusedResult(fieldRefusal(RUN_FIELD.port, STARTED_FEATURE_ENDED));
		await this.writeSpace(provisioned);
		return launchResult(await this.startSpace(provisioned));
	}

	/** Stops the space named `name` that this process provisioned: ends its instance where it serves, and doesn't listen on its port
	 *  afterwards. A space that is idle, or that the ticker is stopping for that, is stopped too, once its instance has ended. Refuses a space
	 *  this process doesn't hold, and one that neither serves nor waits for a request. */
	private async stopped(name: string): Promise<TActionResult> {
		const held = this.spaces.get(name);
		const remedy = { do: REMEDY.edit, field: SPACE_FIELD.space } as const;
		if (held === undefined) return actionRefused({ cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: PEER_SPACE_LABEL, id: name } }, remedy);
		if (held.space.status === SPACE_STATUS.stopping) await held.moving;
		if (await this.endWake(held)) return OK;
		if (held.space.status !== SPACE_STATUS.serving)
			return actionRefused(
				{ cause: REFUSAL_CAUSE.lifecycle, record: { persistedAs: PEER_SPACE_LABEL, id: name }, state: held.space.status, requires: [SPACE_STATUS.serving] },
				remedy,
			);
		await this.stopSpace(held, false);
		return OK;
	}

	/** Moves `held` by `event` and returns whether its status changed. The move is synchronous, so a second start of a starting space,
	 *  such as a second request's wake, doesn't move it. */
	private moveSpace(held: TSpaceHeld, event: TSpaceEvent["type"]): boolean {
		const status = peerSpaceTransition(held.space.status, { type: event });
		if (status === held.space.status) return false;
		held.space = { ...held.space, status };
		return true;
	}

	/** Writes the record of `held` in this process's store, as the instance's own act, at the time of the write. */
	private async writeSpace(held: TSpaceHeld): Promise<void> {
		held.space = { ...held.space, generatedAtTime: recordTime(this.getWorld()) };
		const record = { "@type": PEER_SPACE_LABEL, ...held.space };
		await runAsInstance(() => this.getWorld().shared.getStore().merge(record));
	}

	/** Whether this process holds `held`, which it does until the feature that provisioned the space ends, or the space is provisioned again. */
	private holdsSpace(held: TSpaceHeld): boolean {
		return this.spaces.get(held.space.name) === held;
	}

	/** Makes a start or a stop of `held`, which the end of its feature waits for. */
	private async whileMoving<T>(held: TSpaceHeld, move: () => Promise<T>): Promise<T> {
		const moving = move();
		held.moving = moving;
		try {
			return await moving;
		} finally {
			held.moving = null;
		}
	}

	/** Starts the instance of a provisioned or stopped space, or returns why it doesn't start: it is starting or serving already, or its instance
	 *  doesn't serve. */
	private async startSpace(held: TSpaceHeld): Promise<TLaunched> {
		if (!this.moveSpace(held, SPACE_EVENT.start))
			return fieldRefusal(SPACE_FIELD.space, `the space ${held.space.name} is ${held.space.status}, and a space can be started only when it is stopped`);
		return await this.whileMoving(held, () => this.launchSpace(held));
	}

	/** Launches the instance of a starting space from its directory, once its wake listener has closed, so the instance binds the port. A space whose
	 *  instance doesn't serve is stopped, and its port held for a wake. */
	private async launchSpace(held: TSpaceHeld): Promise<TLaunched> {
		await this.writeSpace(held);
		await this.endWake(held);
		const launched = await this.launch(held.launch, held.space.name, held.feature);
		if (!this.holdsSpace(held)) return launched;
		if (isRefused(launched)) {
			await this.endSpaceChild(held);
			this.moveSpace(held, SPACE_EVENT.exited);
			await this.writeSpace(held);
			await this.holdWake(held);
			return launched;
		}
		this.moveSpace(held, SPACE_EVENT.served);
		held.servingSince = this.getWorld().clock.now();
		await this.writeSpace(held);
		this.children.find(({ space }) => space === held.space.name)?.child.once("exit", () => void this.spaceExited(held));
		return launched;
	}

	/** Starts a stopped space on a request to its port. Every request while the space starts finds it starting, so one start serves them all.
	 *  A request that reaches the port as a stop closes its listener doesn't start the space. */
	private wake(held: TSpaceHeld): void {
		if (held.space.status !== SPACE_STATUS.stopped || held.listener === null || this.provisioning.has(held.space.name)) return;
		void this.startSpace(held).then(
			(launched) => isRefused(launched) && this.getWorld().eventLogger.warn(`the space ${held.space.name} didn't start on a request to its port: ${launched.refused.issue}`),
			(e: unknown) => this.getWorld().eventLogger.warn(`the space ${held.space.name} didn't start on a request to its port: ${errorDetail(e)}`),
		);
	}

	/** Stops a serving space: it terminates the space's instance, and holds its port for a wake when `wake` is true. */
	private async stopSpace(held: TSpaceHeld, wake: boolean): Promise<void> {
		if (this.moveSpace(held, SPACE_EVENT.stop)) await this.whileMoving(held, () => this.endSpace(held, wake));
	}

	/** Ends the instance of a stopping space, states the space stopped, and holds its port for a wake when `wake` is true. */
	private async endSpace(held: TSpaceHeld, wake: boolean): Promise<void> {
		await this.writeSpace(held);
		await this.endSpaceChild(held);
		if (!this.holdsSpace(held)) return;
		this.moveSpace(held, SPACE_EVENT.exited);
		await this.writeSpace(held);
		if (wake) await this.holdWake(held);
	}

	/** Stops a serving space whose instance exited, and holds its port for a wake. A stop of the space ends its instance itself. */
	private async spaceExited(held: TSpaceHeld): Promise<void> {
		if (held.space.status !== SPACE_STATUS.serving || !this.holdsSpace(held)) return;
		this.children = this.children.filter(({ space }) => space !== held.space.name);
		this.moveSpace(held, SPACE_EVENT.exited);
		await this.writeSpace(held);
		await this.holdWake(held);
	}

	/** Terminates the instance of a space, and stops supervising it. */
	private async endSpaceChild(held: TSpaceHeld): Promise<void> {
		const child = this.children.find(({ space }) => space === held.space.name);
		if (child === undefined) return;
		this.children = this.children.filter((c) => c !== child);
		await supervisorPorts.processes.terminate(child.child);
	}

	/** Closes a stopped space's wake listener, so a request to its port doesn't start it, and returns whether it had one. */
	private async endWake(held: TSpaceHeld): Promise<boolean> {
		const { listener } = held;
		if (listener === null) return false;
		held.listener = null;
		await listener.close();
		return true;
	}

	/** Holds a stopped space's port with a listener that responds 503 with `Retry-After` and wakes the space. A port another process holds
	 *  isn't held, and a request to it doesn't wake the space. */
	private async holdWake(held: TSpaceHeld): Promise<void> {
		if (!this.holdsSpace(held)) return;
		try {
			held.listener = await supervisorPorts.wakes.hold(held.space.port, WAKE_RETRY_AFTER_SECONDS, () => this.wake(held));
		} catch (e) {
			this.getWorld().eventLogger.warn(
				`the stopped space ${held.space.name} couldn't listen on its port ${held.space.port}, so a request to that port won't start it: ${errorDetail(e)}`,
			);
		}
	}

	/** The `spaces` ticker, which starts where SPACES_DIR is stated: each tick reads each serving space's handshake and stops each idle one. */
	private spacesTicker(): TTickerDeclaration {
		return {
			id: SPACES_TICKER_ID,
			description: "Checks the peer spaces: reads when each serving space last served a request, from its handshake, and stops each space that has been idle too long",
			targetCollection: [PEER_SPACE_LABEL],
			startsIn: () => getStepperOption(this, SPACES_DIR, this.getWorld()) !== undefined,
			run: () => ({
				intervalMs: SPACES_TICK_MS,
				keepAlive: true,
				needs: [SUPERVISOR_CAPABILITIES.read, SUPERVISOR_CAPABILITIES.stop],
				tickTimeoutMs: SPACES_TICK_TIMEOUT_MS,
				tick: () => this.tickSpaces(),
			}),
		};
	}

	/** Reads each serving space's handshake, writes a changed last request to its record, and stops each space that has served no request
	 *  for IDLE_STOP_SECONDS and serves none now. */
	async tickSpaces(): Promise<void> {
		const serving = [...this.spaces.values()].filter(({ space }) => space.status === SPACE_STATUS.serving);
		// What each space's handshake stated of it this tick, which is what the idle rule reads, rather than the record a space that
		// stopped responding to the handshake still holds.
		const read = new Map<string, TServingSpace>();
		for (const held of serving) {
			const begun = await begins(localOrigin(held.space.port));
			if (begun !== undefined && begun.lastRequestAt !== null && begun.lastRequestAt !== held.space.lastRequestAt) {
				held.space = { ...held.space, lastRequestAt: begun.lastRequestAt };
				await this.writeSpace(held);
			}
			// A space whose handshake gives no reply states no request in flight, so time alone marks it idle, as before the count.
			read.set(held.space.name, { lastRequestAt: held.space.lastRequestAt, servingSince: held.servingSince, requestsInFlight: begun?.requestsInFlight ?? 0 });
		}
		const idleSeconds = Number(getStepperOption(this, "IDLE_STOP_SECONDS", this.getWorld()));
		const idle = idleSpaces(read, this.getWorld().clock.now(), idleSeconds);
		for (const name of idle) {
			const held = this.spaces.get(name);
			if (held !== undefined) await this.stopSpace(held, true);
		}
	}
}
