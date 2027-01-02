/**
 * A run of the cli: it parses the command line and the environment, reads the configuration its bases name, and runs their
 * features or statements, each through the ports the program's entry point builds.
 */
import { TEST_SUBJECT_KIND } from "@haibun/core/lib/domains/earl.js";
import { randomUUID } from "node:crypto";
import { exitCaller, grantsOf, NET_GRANT_NOTE, PERMITTED_OUTPUT, type TGrantSources } from "../domains/permission.js";
import { baseReadOf, type TProcessGrant, type TStepperOption } from "@haibun/core/lib/steps/domains/stepper.js";
import path from "node:path";
import { holdEnvironment, holdShellEnvironment } from "@haibun/core/lib/actuality/domains/held-module-options.js";
import { newActualityId } from "@haibun/core/lib/rpc-wire.js";
import { UNSERVED_RECORDS } from "@haibun/core/lib/domains/resources.js";
import type { TSpecl, TFeaturesBackgrounds } from "@haibun/core/lib/actuality.js";
import type { TBase, TBaseOptions, TProtoOptions, TWorld } from "@haibun/core/lib/world.js";
import { BASE_PREFIX, INHERITED_OPTIONS, NDJSON, PORT_OFFSET, READ_DIRECTORIES, STATE_DIRECTORY, STAY, TExecutorResult } from "@haibun/core/lib/domains/protocol.js";
import { causesOf, movedLines, orderOf, planOf, plannedLine } from "./plan-features.js";
import { CAUSE, type TCause, type TPlaced } from "@haibun/core/lib/actuality/domains/feature-trace.js";
import { staysAfterActuality } from "@haibun/core/lib/actuality/derivations/actuality-end.js";
import { actualityEnded, actualityMachine } from "@haibun/core/lib/actuality/machines/actuality.js";
import { StepLevels } from "@haibun/core/lib/actuality/machines/step-levels.js";
import type { AStepper } from "@haibun/core/lib/astepper.js";
import type InstanceStepper from "../instance-stepper.js";
import { activeSitePrincipal, HAIBUN_SITE_KEY_ENV, resolveHostId, resolveSitePrincipal } from "@haibun/core/lib/domains/host-id.js";
import { holdModuleOptions, holdPortOffset } from "@haibun/core/lib/held-module-options.js";
import { listedSteppers } from "@haibun/core/lib/steps/pipelines/discover-steps.js";
import { getDefaultOptions, optionsByName, verifyRequiredOptions, verifyExtraOptions, errorDetail, createSteppers } from "@haibun/core/lib/domains/util.js";
import {
	BaseOptions,
	CATEGORY_STATES,
	OPTION_CATEGORY,
	baseOptionsByName,
	categoryOf,
	declaredBaseOptions,
	processBaseEnvToOptionsAndErrors,
} from "@haibun/core/lib/domains/base-options.js";
import { stateFoldersOf } from "../domains/external-directories.js";
import { declaredPorts, offsetPorts, opensAPort } from "../domains/listening-ports.js";
import { actualityTag } from "@haibun/core/lib/domains/ttag.js";
import { Runner } from "@haibun/core/lib/pipelines/runner.js";
import { addStepperConcerns } from "@haibun/core/phases/Executor.js";
import { FeatureVariables, secretsOf } from "@haibun/core/lib/feature-variables.js";
import { settingSecrets } from "@haibun/core/lib/steps/derivations/setting-secrets.js";
import { outcomeWithout } from "../derivations/dotenv-addresses.js";
import { Prompter } from "@haibun/core/lib/prompts/pipelines/prompter.js";
import { getCoreDomains } from "@haibun/core/lib/pipelines/core-domains.js";
import { EventLogger } from "@haibun/core/lib/EventLogger.js";
import { OPTION_RUN_POLICY, OPTION_DRY_RUN, type TRunPolicyConfig } from "@haibun/core/run-policy/domains/run-policy.js";
import { PhaseRunner, PhaseBailError } from "@haibun/core/lib/PhaseRunner.js";
import { withName } from "@haibun/core/lib/domains/features.js";
import { checkoutNeeded } from "@haibun/core/lib/domains/refusal-terms.js";
import { refusalError } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import { confinePath } from "@haibun/core/lib/domains/confine-path.js";
import type { TFileUse } from "@haibun/core/lib/steps/domains/host-files.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { ConfigReader } from "./specl.js";
import { EVENTS_CHANNEL, resolvedSiteKey, SUPERVISOR_STEPPER, unreadInherited } from "../domains/run.js";
import { LOOP_BLOCK_WARN_MS, type TLoopWatch } from "@haibun/core/lib/domains/event-loop.js";
import type { TCliPorts, TConfigFiles } from "../ports.js";
import type { IQuadLayer, IQuadStore } from "@haibun/core/lib/steps/ports.js";
import { recordTime } from "@haibun/core/lib/actuality/domains/record-time.js";
import { RunRecording, verifiedFields } from "./run-records.js";
import { forgetOutcome, recordExternal, verifiedDependencies, verifiedWithEvidence } from "./group-evidence.js";
import { CLI, columns, terms, type THelpEntry } from "../domains/help.js";
import { OPTION_LIST, rehearses } from "../domains/suite.js";
import { runSuite, suiteOf, type TSuiteRead } from "./suite.js";
import {
	commandOf,
	RunConfig,
	heldStatus,
	launchReadOf,
	onceOf,
	OPTION_CONFIG,
	OPTION_CWD,
	OPTION_ENV_EXAMPLE,
	OPTION_HELP,
	OPTION_ONCE,
	OPTION_SHOW_STEPPERS,
	OPTION_STATEMENT,
	OPTION_WITH_STEPPERS,
	runCommandOf,
	runsOnce,
	runStartOf,
	type TLaunchShare,
	VERIFICATION_HANDOFF,
	GRANTS_REPORT,
	writesRecords,
	type TRunCommand,
	type TRunStart,
	type TVerificationInput,
	type TVerified,
} from "./run-command.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";

/** What a run states where a dependency changed while its features ran, so its outcome isn't evidence about them. */
const DEPENDENCIES_CHANGED = "the group's dependencies changed while it ran, so its outcome isn't evidence for a later --once run";
/** The message for a run under Node's permission model that is started outside its own directory, where it must start. */
export const startFromOwnDirRefusal = (runDir: string): string =>
	`a run under Node's permission model must be started from its own directory, ${runDir}. Start it there, or run without --permission.`;
/** The message for a config that clears a path outside its directory. */
export const clearsOutsideRefusal = (cleared: string, dir: string): string => `the config clears ${cleared}, which is outside its directory. Use a path inside ${dir}.`;
/** The message for a run that states a directory to read outside its own, which isn't there. */
export const absentDirectoryRefusal = (dir: string): string => `${READ_DIRECTORIES} states ${dir}, which isn't there. Make the directory, or leave it out of ${READ_DIRECTORIES}.`;
/** What a launch states of the directories it made. */
export const madeDirectoriesNotice = (made: readonly string[]): string =>
	`Made ${made.join(", ")}, empty, since the config states ${made.length === 1 ? "it" : "them"} and nothing was there.`;
/** The subject of the message for a run whose features weren't started because the process that reads their permissions failed. */
export const PERMISSIONS_NEEDED_BY = "the process that works out which permissions they need";
/** The cause a process that reads a run's permissions states where it didn't read them. */
export const GRANTS_UNREAD = "didn't read them";

/** Runs the command line `args`. Its first word names a suite, whose configs run at once where their ports differ by more than the derived span; a config, which runs from its
 *  own directory with the bases, filter and clears it states; or, after `--config`, the bases a run reads with that config. */
export async function runCli(args: string[], given: NodeJS.ProcessEnv, ports: TCliPorts): Promise<number> {
	const started = process.cwd();
	// A launcher hands this process alone its verification, the file for its report of grants and its supervisor's descriptor, so an instance this process launches doesn't read them.
	const { [VERIFICATION_HANDOFF]: handoff, [GRANTS_REPORT]: report, [EVENTS_CHANNEL]: channel, ...shell } = given;
	const supervised = channel !== undefined;
	holdShellEnvironment(shell);
	const line = commandOf(args, started, ports.fs);
	const { parsed, direct, runDir, configBases } = line;
	if (direct !== undefined) {
		let suite: TSuiteRead | undefined;
		try {
			suite = suiteOf(direct, ports.fs);
		} catch (e) {
			console.error(`\n${SYMBOLS.failed.glyph} ${errorDetail(e)}`);
			return 1;
		}
		if (suite !== undefined) return await supervisedSuite(String(parsed.params[0]), direct, suite, args, started, shell, ports);
	}
	const specl = await speclOf(configBases, ports);
	if (typeof specl === "number") return specl;
	const command: TRunCommand = { ...line, config: new RunConfig(ports.fs, specl, runDir) };
	let hosts: string[];
	try {
		hosts = command.config.readsHosts(shell);
	} catch (e) {
		console.error(`\n${SYMBOLS.failed.glyph} ${errorDetail(e)}`);
		return 1;
	}
	// The hosts the config and the environment name are the network its features reach, so the one gate that holds every connection of this process, and of the
	// process it starts under its permissions, refuses every other host, which a Node that can't scope its flag would otherwise hold.
	ports.permission.holdReadsHosts(hosts);
	// Whether a config's steppers open a port is whether it serves, and a run that serves binds one, which the model refuses a process that
	// holds no network. The launcher reads it from the same declarations PORT_OFFSET moves, so a config's grant and its server state one
	// thing about its port.
	const steppers = await ports.steppers([...specl.steppers, ...parsed.withSteppers]);
	const serves = opensAPort(steppers);
	// A run holds the permissions its config grants it under Node's permission model: this process, which holds every permission, starts
	// the same command line under them, and returns its status (review C1).
	// X-DECISION: a rehearsal starts its permitted process too, since collecting features imports .feature.ts files, which run under the permissions the config grants.
	if (!ports.permission.held()) {
		// A supervisor that started this process handed over the verification it read, so this launcher doesn't read the dependencies again.
		const share = { handed: handoff === undefined ? undefined : ports.actualities.handedOver(handoff) };
		const launch = await launchedAfterInformants(command, shell, ports, share);
		if ("status" in launch) return launch.status;
		const reader = new ConfigReader(ports.fs);
		let directories: Record<TFileUse, string[]> & { state: string[] };
		try {
			directories = statedDirectories(launch.stated, optionsByName(createSteppers(steppers)), runDir, reader, ports.fs, parsed.dryRun);
		} catch (e) {
			console.error(`\n${SYMBOLS.failed.glyph} ${errorDetail(e)}`);
			return 1;
		}
		const sources = {
			configDir: runDir,
			clears: specl.clears === undefined ? [] : specl.clears,
			writes: [...reader.locate(specl.writes === undefined ? [] : specl.writes, runDir), ...directories.state],
			directories,
			hosts,
			serves,
			codeRoots: ports.permission.codeRoots(shell),
			scratch: ports.permission.scratch(shell),
			stores: launch.verification !== undefined && writesRecords(parsed, direct, supervised) ? [path.dirname(launch.verification.store)] : [],
		};
		const permitted = fromRunDir(args, parsed, direct, runDir);
		const declared = await processGrantsOf(command, permitted, sources, launch, shell, ports);
		if (declared === undefined) return 1;
		const status = await ports.permission.run(permitted, grantsOf({ ...sources, declared }), runDir, launch.env, supervised ? PERMITTED_OUTPUT.supervised : PERMITTED_OUTPUT.all);
		if (launch.verification !== undefined) {
			const after = await heldThroughout(launch.verification, launch.verificationInput, ports);
			if (after === undefined) {
				await forgetOutcome(ports, launch.verification);
				console.warn(DEPENDENCIES_CHANGED);
			} else await recordExternal(ports, after);
		}
		return status;
	}
	if (process.cwd() !== runDir) {
		console.error(`\n${SYMBOLS.failed.glyph} ${startFromOwnDirRefusal(runDir)}`);
		return 1;
	}
	if (report !== undefined) return await reportedGrants(command, shell, ports, report);
	if (parsed.showHelp) return await usageStatus(specl, ports.steppers);
	if (parsed.showSteppers) return await showSteppers(specl, ports.steppers);
	if (parsed.envExample) {
		console.info(await envExample(specl, ports.steppers));
		return 0;
	}

	let world: TWorld | undefined;
	let protoOptions: TProtoOptions | undefined;
	let verification: Awaited<ReturnType<TCliPorts["actualities"]["verificationOf"]>>;
	let loop: TLoopWatch | undefined;
	let records: IQuadLayer | undefined;
	let recording: RunRecording | undefined;

	try {
		if (direct !== undefined && specl.clears !== undefined) clear(specl.clears, ports.fs, parsed.dryRun);
		const pr = new PhaseRunner();
		// A direct run reads its bases and filter from its config, and a filter the command line states replaces the config's.
		const start = await pr.tryPhase("processBaseEnvToOptionsAndErrors", () => runStartOf(command, shell, ports, false));
		const { bases, featureFilter, env, policyConfig } = start;
		protoOptions = await heldOptions(command, start, ports);

		// The record file, the conditions key and the present digest of each dependency of a run of features, which the actuality's record
		// states: the launcher's where it handed them over, since reading them takes git. It is undefined for a run of statements, a
		// rehearsal, which plans against what it reads or was handed and records nothing, or a run whose dependencies can't be read.
		// X-DECISION: this process reads no dependency itself, since the read takes git and a worker, which it holds only where its features
		// need them: its launcher hands over the verification it read, or the plan of a rehearsal, and reads the dependencies again once
		// its features end.
		const handed = handoff === undefined ? undefined : ports.actualities.handedOver(handoff);
		// A direct run records its actuality in its repository's store as a supervisor records its child's, from the events its actuality
		// emits, beside the actuality's own store, so the actuality's own records don't outlive it. The recorder writes through a store of its
		// own, which no feature's trace observes, since no feature wrote what it records. A supervised child, which writes its events to its
		// supervisor, leaves its records to it.
		world = getCliWorld(protoOptions, bases, ports, undefined, supervised);
		if (handed !== undefined && writesRecords(parsed, direct, supervised)) {
			records = ports.recordsStore(handed.store);
			recording = directRecording(world, world.shared.openRecordingStore(records), handed, configBases, ports);
		}
		pr.world = world;

		// A process states the permissions it holds, so its log shows what it may read, write, reach and start (review C6), and what the
		// hosts stated for it did to the network it was granted.
		world.eventLogger.info(`this process holds Node's permissions ${ports.permission.stated().join(" ")}; ${NET_GRANT_NOTE(hosts, serves)}`);
		const warnedWorld = world;
		loop = ports.eventLoop((heldMs, work) =>
			warnedWorld.eventLogger.warn(
				`the event loop was blocked for ${heldMs} ms, longer than the ${LOOP_BLOCK_WARN_MS} ms limit, ${work.length === 0 ? "outside every phase, cycle, step and statement" : `while ${work.join("; ")} ran`}. The process couldn't respond during that time because synchronous code was running.`,
			),
		);
		verification = parsed.dryRun ? undefined : handed;
		if (verification) {
			world.runtime.digest = verification.digest;
			world.runtime.featureSources = verification.sources;
			world.runtime.servedBundles = verification.served;
		}
		// The plan of a run given --once: each feature whose source and whose reads hold as they were runs again only where a feature that
		// runs again needs it, so a group whose features all hold exits as passed without running. A feature that failed runs again, so a
		// person can retry a failure whose cause is outside the sources without changing anything.
		const once = onceOf(parsed, start, handed, ports);
		const { evidence, regardless } = once;
		if (regardless) console.info(`${OPTION_ONCE}: ${regardless}, so it runs`);
		const held = heldStatus(once, bases, ports);
		if (held !== undefined) return held;

		const featuresBackgrounds = await pr.tryPhase("Collector", () => collect(ports, bases, featureFilter, parsed.statements, policyConfig));
		// The plan reads the features in the order the collector lists them, since an actuality whose reads are unrecorded relies on that order.
		const collected = [...new Set(featuresBackgrounds.features.map(({ path: at }) => at))];
		const reruns = evidence === undefined ? undefined : planOf(evidence, collected);
		if (evidence !== undefined) {
			world.runtime.featuresToRun = (ran) => planOf(evidence, collected, ran);
			world.runtime.featureTraces = evidence.traces;
			if (!parsed.dryRun) for (const line of movedLines(collected, orderOf(evidence, collected))) world.eventLogger.info(line);
		}
		const causes = causesOf(collected, reruns, evidence);
		world.runtime.featureCauses = causes;

		if (parsed.dryRun) return dryRun(featuresBackgrounds, evidence === undefined ? undefined : { causes, order: orderOf(evidence, collected) }, policyConfig, featureFilter);

		const { moduleOptions, options, shared } = world;
		const inherited = unreadInherited(world.options[INHERITED_OPTIONS], specl.moduleOptions, env, moduleOptions);
		const csteppers = await pr.tryPhase("Steppers", async () => {
			const s = await ports.steppers([...specl.steppers, ...parsed.withSteppers]);
			verifyRequiredOptions(s, { options, moduleOptions });
			verifyExtraOptions(moduleOptions, s, inherited);
			const declared = { ...baseOptionsByName(), ...optionsByName(createSteppers(s)) };
			for (const settings of [env, options.envVariables ?? {}]) shared.stateSecrets(settingSecrets(declared, settings));
			return s;
		});

		const runner = new Runner(world);
		const result = await runner.runFeaturesAndBackgrounds(csteppers, featuresBackgrounds);
		// The actuality's records are in the repository's store before this process reports, so a write the store refused fails this process.
		await recording?.written;
		// An actuality without a feature result holds no traced feature in the store, so it isn't evidence about the dependency state.
		// Otherwise the file holds each feature's duration, and the commit holds the file, so its history holds the durations at each commit.
		if (verification && result.featureResults.length > 0) {
			// The launcher that handed the verification over reads the dependencies again once this process ends, and removes the record where one changed.
			const secrets = world.shared.secretTexts();
			const left = Object.entries(world.runtime.featureCauses).flatMap(([at, { kind }]) => (kind === CAUSE.unchanged ? [at] : []));
			ports.actualities.recordActuality(verification, result, world.runtime.levels, left, (text) => outcomeWithout(secrets, start.addresses, text));
		}

		return await reported(result, world, protoOptions, ports, loop);
	} catch (error) {
		// A PhaseBailError carries a result to report. Any other error ends the process with exit code 1.
		if (error instanceof PhaseBailError) {
			if (!world || !protoOptions) {
				console.error(`\n${SYMBOLS.failed.glyph} ${error.message}`);
				const failure = error.result.failure;
				if (failure !== undefined && Object.keys(failure.error.details).length > 0) console.error("Additional details:", failure.error.details);
				return 1;
			}
			return await reported(error.result, world, protoOptions, ports, loop);
		}

		const message = PhaseRunner.formatError(error);

		console.error(`\n${SYMBOLS.failed.glyph} ${message}`);
		return 1;
	} finally {
		// The records of an actuality that ended in an error are written before the store closes, and a write the store refused fails this process.
		try {
			await recording?.written;
		} finally {
			records?.close?.();
		}
	}
}

/** Records a direct run's actuality into its repository's store `store` from the events the actuality emits, as a supervisor records its
 *  child's: the actuality's record states this instance as its performer and the verification `v` it ran against, and its assertions name the config `configBases` reads. The
 *  records of its levels are named by the actuality's id, which names one actuality in every store, as a supervisor names each run it starts. */
function directRecording(world: TWorld, store: IQuadStore, v: NonNullable<TVerified>, configBases: TBase, ports: TCliPorts): RunRecording {
	const file = path.resolve(new ConfigReader(ports.fs).fileFrom(configBases));
	const subject = ports.runSubject(file, TEST_SUBJECT_KIND.config);
	const naming = { key: world.runtime.actualityId, hostId: world.tag.hostId };
	const recording = new RunRecording(
		() => store,
		() => recordTime(world),
		naming,
		activeSitePrincipal(world),
		verifiedFields(v, subject),
		subject,
	);
	recording.recordEvents(world.eventLogger);
	return recording;
}

/** Returns the file of the store of records of the repository that holds the suite's file `file`. Refuses a suite that no git checkout holds, or a host without git. */
async function suiteStoreOf(file: string, ports: TCliPorts): Promise<string> {
	const store = await ports.actualities.recordsStoreAt(path.dirname(path.resolve(file)));
	if (store === undefined) throw refusalError(checkoutNeeded("suite", file));
	return store;
}

/** Whether a stepper supervises the runs of a suite's configs. */
const supervisesSuites = (stepper: AStepper | undefined): stepper is InstanceStepper => stepper !== undefined && "runToEnd" in stepper;

/** Runs each config of the suite `suite` names as `runSuite` does, each a run that the supervisor stepper, loaded as a config loads a
 *  stepper, starts in this process with the shell's environment `shell`. The supervisor's world holds its records in the store of the
 *  repository that holds the suite's file `file`, so the records of each config's run are in that store once the suite ends, and the store is
 *  closed. A rehearsal opens no store. */
async function supervisedSuite(
	named: string,
	file: string,
	suite: TSuiteRead,
	args: readonly string[],
	started: string,
	shell: NodeJS.ProcessEnv,
	ports: TCliPorts,
): Promise<number> {
	const [supervisor] = createSteppers(await ports.steppers([SUPERVISOR_STEPPER]));
	if (!supervisesSuites(supervisor)) throw new Error(`${SUPERVISOR_STEPPER} doesn't supervise a suite's runs; restore its build`);
	// X-DECISION: a rehearsal writes no record, so its supervisor holds its records in memory. Its plan given --once reads the evidence the suite's store holds.
	const records = rehearses(args) ? undefined : ports.recordsStore(await suiteStoreOf(file, ports));
	try {
		// U-DECISION: the supervisor's world takes the default options, since the shell's options are the options of the runs it starts.
		const world = getCliWorld(processBaseEnvToOptionsAndErrors({}, getDefaultOptions()), [], ports, records);
		await supervisor.setWorld(world, [supervisor]);
		supervisor.beginSuite(named);
		// The supervisor's store reads the types its records hold, which its concerns declare.
		addStepperConcerns(world, [supervisor]);
		return await runSuite(named, suite.configs, args, started, shell, ports, (runArgs, cwd, label) => supervisor.runToEnd(runArgs, cwd, label, shell));
	} finally {
		records?.close?.();
	}
}

/** Removes each path a config's direct run clears, by its path from the config's directory, where a direct run starts. A rehearsal checks
 *  each path and removes none. Throws for a path outside that directory. */
function clear(clears: readonly string[], fs: TConfigFiles, rehearsal: boolean): void {
	const dir = process.cwd();
	for (const cleared of clears) {
		const at = path.resolve(dir, cleared);
		if (path.isAbsolute(cleared) || path.relative(dir, at).startsWith("..")) throw new Error(clearsOutsideRefusal(cleared, dir));
		if (!rehearsal) fs.rmSync(at, { recursive: true, force: true });
	}
}

/** The options that a launcher reads from its config and its environment: none where it prints what a config holds and runs nothing. */
type TStated = Pick<TProtoOptions, "moduleOptions"> & { options: Partial<TBaseOptions> };

/** Returns the directories whose files a config's steps may read and may write, and the folders of state its process writes, which are the root folder and each that an option of `declared` names elsewhere, by their paths from the directory it runs in. Node grants a directory only where it is there as the
 *  process starts, so each is there first: one in the config's own directory, or that steps may write, is made, which a rehearsal leaves out, and any other that isn't there throws. */
// C-DECISION: a command needs nothing prepared, so what a config keeps beside itself is made where a checkout doesn't hold it. A directory elsewhere that steps may only read belongs to
// something else, so where it isn't there its path is a mistake, and an empty directory in its place would hide that.
function statedDirectories(
	{ options, moduleOptions }: TStated,
	declared: Readonly<Record<string, TStepperOption>>,
	runDir: string,
	reader: ConfigReader,
	fs: TConfigFiles,
	rehearsal: boolean,
): Record<TFileUse, string[]> & { state: string[] } {
	const located = (stated: readonly string[] = []): string[] => reader.locate(stated, runDir).map((dir) => path.resolve(runDir, dir));
	// A folder of state is the process's to write and no step's, so it is `state` and not in `write`. The process already writes each that is in its own directory.
	const root = options[STATE_DIRECTORY];
	const elsewhereKept = stateFoldersOf(moduleOptions, declared).filter((dir) => confinePath(runDir, dir) === null);
	const directories = {
		read: located(options.READ_DIRECTORIES),
		write: located(options.WRITE_DIRECTORIES),
		state: [...(root === undefined ? [] : [root]), ...elsewhereKept].map((dir) => path.resolve(runDir, dir)),
	};
	const absent = [...new Set([...directories.read, ...directories.write, ...directories.state])].filter((dir) => !fs.existsSync(dir));
	const elsewhere = absent.find((dir) => ![runDir, ...directories.write, ...directories.state].some((own) => confinePath(own, dir) !== null));
	if (elsewhere !== undefined) throw new Error(absentDirectoryRefusal(elsewhere));
	if (rehearsal || absent.length === 0) return directories;
	for (const dir of absent) fs.mkdirSync(dir, { recursive: true });
	console.info(madeDirectoriesNotice(absent));
	return directories;
}

/** Runs each config `r` is informed by, in full, where a run of `r` given --once reads a directory its steppers keep outside the repository
 *  that holds other than the state that config left, so `r` reads what that config leaves. Returns the exit status of the first of them
 *  that fails, 0 where each that ran passed, and undefined where none ran. A run that holds as it was, or that isn't given --once, runs none. */
async function informantsRun(r: TRunCommand, shell: NodeJS.ProcessEnv, ports: TCliPorts, share: TLaunchShare): Promise<number | undefined> {
	if (r.config.specl.informedBy === undefined || r.parsed.showHelp || r.parsed.showSteppers || r.parsed.envExample) return undefined;
	const read = await launchRead(r, shell, ports, share);
	if ("status" in read) return read.status;
	const { verification, held, start } = read;
	if (held !== undefined || verification === undefined || !runsOnce(r.parsed, start.stated.options)) return undefined;
	let ran: number | undefined;
	for (const informant of r.config.specl.informedBy) {
		const at = path.resolve(r.runDir, informant);
		const informing = runCommandOf([at], r.runDir, ports.fs);
		const { verificationInput } = await runStartOf(informing, shell, ports);
		const informingVerification = verificationInput === undefined ? undefined : await verifiedWithEvidence(ports, false, verificationInput);
		const left = informingVerification === undefined ? undefined : ports.actualities.externalLeftAgainst(informingVerification);
		if (verification.inputs.every((key) => left?.[key] === verification.external[key])) continue;
		console.info(`${OPTION_ONCE}: ${informant} didn't leave the directory ${verification.inputs.join(", ")} as ${path.basename(r.runDir)} reads it, so it runs first`);
		ran = await runCli([at], shell, ports);
		if (ran !== 0) return ran;
	}
	return ran;
}

/** Lists the steppers a config loads, and returns the exit status 0. */
async function showSteppers(specl: TSpecl, steppers: TCliPorts["steppers"]): Promise<number> {
	console.info("Steppers:", JSON.stringify(listedSteppers(createSteppers(await steppers(specl.steppers))), null, 2));
	console.info(
		"Write each step as the text after its name. Quote a literal for a {placeholder}, or name a variable that a set step or the environment defines.\nStart a prose line with a capital letter and end it with one of [.!?:;]. ",
	);
	return 0;
}

/** Returns the verification read once a run ended where each dependency of it holds the digest `before` read, so the outcome it recorded is
 *  evidence about them, and undefined where one changed. A directory the steppers keep outside the repository changes as features run, so
 *  the verification states it as the actuality left it. */
async function heldThroughout(before: NonNullable<TVerified>, input: TVerificationInput, ports: TCliPorts): Promise<TVerified> {
	const after = await verifiedDependencies(ports, false, input);
	const held =
		after !== undefined &&
		Object.keys(before.digest).length === Object.keys(after.digest).length &&
		Object.entries(before.digest).every(([key, value]) => after.digest[key] === value);
	return held ? after : undefined;
}

/** Runs the configs `r` is informed by, and then reads what the launcher of `r` reads: the status of an informant that fails, in place of a launch.
 *  Where one ran, it left the directories `r` reads other than a process above read them, so the dependencies are read again. */
async function launchedAfterInformants(r: TRunCommand, shell: NodeJS.ProcessEnv, ports: TCliPorts, share: TLaunchShare): Promise<TLaunch> {
	const informed = await informantsRun(r, shell, ports, share);
	return informed === undefined || informed === 0 ? await launched(r, shell, ports, informed === undefined ? share : {}) : { status: informed };
}

/** Returns what the launcher of `r` reads, or, where an option, its run policy or the dependencies don't read, the exit status 1 once it reports why. */
async function launchRead(r: TRunCommand, shell: NodeJS.ProcessEnv, ports: TCliPorts, share: TLaunchShare) {
	try {
		return await launchReadOf(r, shell, ports, share);
	} catch (error) {
		console.error(`\n${SYMBOLS.failed.glyph} the options, run policy and dependencies of the config in ${r.runDir} couldn't be read: ${PhaseRunner.formatError(error)}`);
		return { status: 1 };
	}
}

/** The launcher's part of a run under its permissions: it reads the dependencies, which takes git and so a child process, and the
 *  permitted process reads them from the file the handoff variable names. It returns the exit status where --once finds each feature
 *  current or where its read fails, so that process doesn't start, and otherwise the environment it starts with, the base
 *  options its configuration states and the verification handed over. */
type TLaunch =
	| { status: number }
	| { env: NodeJS.ProcessEnv; stated: TStated; verification?: undefined }
	| { env: NodeJS.ProcessEnv; stated: TStated; verification: NonNullable<TVerified>; verificationInput: TVerificationInput };
async function launched(r: TRunCommand, shell: NodeJS.ProcessEnv, ports: TCliPorts, share: TLaunchShare): Promise<TLaunch> {
	if (r.parsed.showHelp || r.parsed.showSteppers || r.parsed.envExample) return { env: shell, stated: { options: {}, moduleOptions: {} } };
	const read = await launchRead(r, shell, ports, share);
	if ("status" in read) return read;
	const {
		held,
		verification,
		planning,
		start: { verificationInput, stated },
	} = read;
	if (held !== undefined) return { status: held };
	// A rehearsal's process plans against the verification it is handed, and its launcher records nothing after it ends.
	if (r.parsed.dryRun)
		return planning === undefined
			? { env: shell, stated }
			: { env: { ...shell, [VERIFICATION_HANDOFF]: ports.actualities.handOver(planning, itemAt(ports.permission.scratch(shell), 0)) }, stated };
	if (verification === undefined || verificationInput === undefined) return { env: shell, stated };
	const handoff = ports.actualities.handOver(verification, itemAt(ports.permission.scratch(shell), 0));
	return { env: { ...shell, [VERIFICATION_HANDOFF]: handoff }, stated, verification, verificationInput };
}

/** Holds the options of a run's start for its steppers and features to read, with its ports moved by its offset and its site key resolved,
 *  and returns them. */
async function heldOptions({ config: { specl }, parsed }: TRunCommand, { stated, env }: TRunStart, ports: TCliPorts): Promise<TProtoOptions> {
	const offset = stated.options[PORT_OFFSET];
	// A feature reads its ports from the held module options, so the offset moves them before they are held.
	const protoOptions =
		offset === undefined
			? stated
			: { ...stated, moduleOptions: offsetPorts(stated.moduleOptions, declaredPorts(await ports.steppers([...specl.steppers, ...parsed.withSteppers])), offset) };
	holdModuleOptions(protoOptions.moduleOptions);
	if (offset !== undefined) holdPortOffset(offset);
	// The site key may name its port relative to the web server's, which only the merged options state, and the site principal is read
	// from the environment.
	const siteKey = env[HAIBUN_SITE_KEY_ENV];
	if (siteKey !== undefined) env[HAIBUN_SITE_KEY_ENV] = resolvedSiteKey(siteKey, protoOptions.moduleOptions);
	holdEnvironment(env);
	return protoOptions;
}

/** The prefix of the name of a file that reports the process grants of a run's features. */
const GRANTS_FILE = "haibun-grants";

/** Returns the process grants a run of `r` needs, which the launcher grants the permitted process `permitted` names. A run that runs no
 *  feature needs none. A run of features needs those its permitted process, started first with none, reports from its features' steps,
 *  or, where its verification names a report of a run whose inputs held as they are, that report's. It returns undefined, stating why,
 *  where that process fails, and its features then don't start (fail closed). */
// X-DECISION: a report of a run's grants is kept in the scratch directory under the digest of its conditions, dependencies and
// feature sources, which its verification states, so a run whose inputs hold as they were doesn't start the process that reads them again.
async function processGrantsOf(
	r: TRunCommand,
	permitted: readonly string[],
	sources: Omit<TGrantSources, "declared">,
	{ verification }: Exclude<TLaunch, { status: number }>,
	shell: NodeJS.ProcessEnv,
	ports: TCliPorts,
): Promise<TProcessGrant[] | undefined> {
	if (r.parsed.dryRun || r.parsed.showHelp || r.parsed.showSteppers || r.parsed.envExample) return [];
	const scratch = itemAt(sources.scratch, 0);
	const kept = verification === undefined ? undefined : path.join(scratch, `${GRANTS_FILE}-${ports.actualities.verifiedRunKey(verification)}.json`);
	const held = kept === undefined ? undefined : ports.permission.reportedGrants(kept);
	if (held !== undefined && "grants" in held) return held.grants;
	const report = kept === undefined ? path.join(scratch, `${GRANTS_FILE}-${process.pid}-${randomUUID()}.json`) : kept;
	const status = await ports.permission.run(permitted, grantsOf({ ...sources, declared: [] }), r.runDir, { ...shell, [GRANTS_REPORT]: report }, PERMITTED_OUTPUT.errors);
	const reported = ports.permission.reportedGrants(report);
	const grants = status === 0 && reported !== undefined && "grants" in reported ? reported.grants : undefined;
	if (kept === undefined || grants === undefined) ports.fs.rmSync(report, { force: true });
	if (grants !== undefined) return grants;
	const cause = reported !== undefined && "failure" in reported ? reported.failure : `ended with status ${status} and gave no reason`;
	console.error(`\n${SYMBOLS.failed.glyph} the features of ${r.runDir} weren't started: ${PERMISSIONS_NEEDED_BY} ${cause}`);
	return undefined;
}

/** The permitted process a launcher starts first: it resolves the features a run's filter selects, without running a step, writes the
 *  process grants their steps need to `report`, or why it didn't read them, and returns its exit status. A process that ends before it
 *  reports, such as one a library ends, reports where it ended. */
async function reportedGrants(r: TRunCommand, shell: NodeJS.ProcessEnv, ports: TCliPorts, report: string): Promise<number> {
	const ended = (status: number) => {
		const caller = exitCaller(new Error().stack);
		ports.permission.reportGrants(report, { failure: `ended with status ${status} before it reported them${caller === undefined ? "" : `, ${caller}`}` });
	};
	process.once("exit", ended);
	try {
		const start = await runStartOf(r, shell, ports, false);
		const world = getCliWorld(await heldOptions(r, start, ports), start.bases, ports, undefined);
		const featuresBackgrounds = await collect(ports, start.bases, start.featureFilter, r.parsed.statements, start.policyConfig);
		const csteppers = await ports.steppers([...r.config.specl.steppers, ...r.parsed.withSteppers]);
		ports.permission.reportGrants(report, { grants: await new Runner(world).processGrants(csteppers, featuresBackgrounds) });
		return 0;
	} catch (error) {
		ports.permission.reportGrants(report, { failure: `${GRANTS_UNREAD}: ${PhaseRunner.formatError(error)}` });
		return 1;
	} finally {
		process.off("exit", ended);
	}
}

/** Lists the features a run collected, each with whether it runs, why, and why it stands where it does, in that order, where `plan` states the plan of a run given --once, and returns the exit status 0. */
function dryRun(
	featuresBackgrounds: TFeaturesBackgrounds,
	plan: { causes: Readonly<Record<string, TCause>>; order: readonly TPlaced[] } | undefined,
	policyConfig?: TRunPolicyConfig,
	featureFilter?: string[],
): number {
	const parts: string[] = [];
	if (policyConfig) parts.push(`place="${policyConfig.place}" policy=${policyConfig.dirFilters.map((f) => `${f.dir}:${f.access}`).join(",")}`);
	if (featureFilter?.length) parts.push(`filter=${featureFilter.join(",")}`);
	console.info(`\nDry-run: ${parts.length ? parts.join(" ") : "all features"}\n`);
	const { features } = featuresBackgrounds;
	const lines = plan === undefined ? features.map(({ path: at }) => `  ${SYMBOLS.feature.glyph} ${at}`) : plan.order.map((placed) => plannedLine(placed, plan.causes));
	for (const line of lines) console.info(line);
	console.info(`\n${features.length} features\n`);
	return 0;
}

/** Reports a run's outcome, and returns its exit status: 0 where it passed, else 1. */
async function reported(executorResult: TExecutorResult, world: TWorld, protoOptions: TProtoOptions, ports: TCliPorts, loop: TLoopWatch | undefined): Promise<number> {
	const showSummary = world.eventLogger.suppressConsole;
	const { featureResults, failure: phaseFailure } = executorResult;
	// A phase that failed before a feature ran doesn't have features to count or their work on the event loop to state.
	const ranFeatures = phaseFailure === undefined || featureResults.length > 0;
	if (loop !== undefined && ranFeatures) {
		const { maxMs, p99Ms, blocked } = loop.summary();
		world.eventLogger.info(`the event loop's delay: ${maxMs} ms at most, ${p99Ms} ms at the 99th percentile, and ${blocked} stretches past ${LOOP_BLOCK_WARN_MS} ms`);
	}

	const failed = featureResults.filter(({ ok, untested }) => !ok && untested === undefined).length;
	const untested = featureResults.filter((result) => result.untested !== undefined);
	const pending = featureResults.flatMap((result) => result.pending).length;
	const counted = `${featureResults.length - failed - untested.length} features passed, ${untested.length} are untested, ${failed} failed, and ${pending} scenarios are pending.`;
	// An untested feature names the line it stopped at and why, so a person reads which service didn't respond.
	for (const { path: at, untested: stopped } of untested) if (stopped !== undefined) console.warn(`${at} is untested, stopped at \`${stopped.line}\`: ${stopped.why}`);
	if (executorResult.ok) {
		if (showSummary) {
			console.info(`\n${SYMBOLS.passed.glyph} ${pending === 0 && untested.length === 0 ? `All ${featureResults.length} features passed.` : counted}`);
		}
	} else {
		if (ranFeatures) console.error(`\n${counted}`);
		const { failure } = executorResult;
		// A failed feature states its failure in its result, so only a phase's failure is stated here.
		if (failure !== undefined) console.error(`\n${SYMBOLS.failed.glyph} ${failure.stage} Error: ${failure.error.message}`);

		if (failure?.error.details) {
			const { ...otherDetails } = failure.error.details;
			if (Object.keys(otherDetails).length > 0) {
				console.error("\nAdditional details:", otherDetails);
			}
		}
	}

	// Actuality stays to keep what its features started. Where a phase that sets the features up fails, the features don't start,
	// so the process exits and a launcher that waits on it reads its exit.
	if (actualityEnded(executorResult.actuality) && staysAfterActuality(protoOptions.options[STAY], executorResult.ok)) await ports.clock.wait(1e9);
	return executorResult.ok ? 0 : 1;
}

/** Returns the world of a process of the cli, whose events are written to its supervisor where it is `supervised`, else to the console. */
function getCliWorld(protoOptions: TProtoOptions, bases: TBase, ports: TCliPorts, records: IQuadLayer | undefined, supervised = false): TWorld {
	const world: Partial<TWorld> = {
		tag: actualityTag(resolveHostId(), protoOptions.options.KEY),
		runtime: {
			actualityId: newActualityId(),
			records: UNSERVED_RECORDS,
			servedAt: [],
			actuality: actualityMachine(),
			levels: new Map(),
			stepResults: [],
			steps: { count: 0 },
			seqPaths: new Map(),
			stepLevels: new StepLevels(),
			keys: { principal: resolveSitePrincipal() },
		},
		prompter: new Prompter(ports.prompter),
		...protoOptions,
		clock: ports.clock,
		resolveOrigin: ports.resolveOrigin,
		hostPaths: ports.hostPaths,
		recordStatesPorts: ports.recordStatesPorts,
		bases,
	};
	world.eventLogger = new EventLogger(secretsOf(world), supervised ? ports.supervisorSink : ports.events, supervised || protoOptions.options[NDJSON] === true);
	const shared = new FeatureVariables(world as TWorld, records);
	world.shared = shared;
	const fullWorld = world as TWorld;
	fullWorld.domains = getCoreDomains(fullWorld);
	return fullWorld;
}

/** Returns the config of `bases`, or, where it doesn't read or the command doesn't name a base, the exit status of the usage it prints. */
async function speclOf(bases: TBase, ports: TCliPorts): Promise<TSpecl | number> {
	let specl: TSpecl;
	try {
		specl = new ConfigReader(ports.fs).ofBases(bases);
	} catch (e: unknown) {
		const refusal = bases.length < 1 ? "the command doesn't name a base" : `${errorDetail(e)}; the bases are ${bases.join(", ")} in ${process.cwd()}`;
		return await usageStatus(getDefaultOptions(), ports.steppers, refusal);
	}
	if (bases.length < 1) return await usageStatus(specl, ports.steppers, "the command doesn't name a base");
	return specl;
}

/** Prints the usage, with `message` where a command is refused, and returns the exit status: 1 for a refusal, else 0. */
export async function usageStatus(specl: TSpecl, steppers: TCliPorts["steppers"], message?: string): Promise<number> {
	const output = await usage(specl, steppers, message);
	console[message ? "error" : "info"](output);
	return message ? 1 : 0;
}

/** What each option of a run takes and does, which its help states. */
const RUN_OPTIONS_HELP: readonly THelpEntry[] = [
	{
		name: `${OPTION_CONFIG} config.json`,
		does: "the config to use. Without it, a run uses the config.json of its first base, or of the working directory when that base has none",
	},
	{ name: "--cwd directory", does: "the working directory of a run" },
	{ name: OPTION_HELP, does: "prints this help, with the variables the config's steppers read" },
	{ name: OPTION_SHOW_STEPPERS, does: "prints each step of the steppers the config lists" },
	{ name: OPTION_ENV_EXAMPLE, does: "prints the variables that set the config's options as an env file, each with its description" },
	{ name: `${OPTION_WITH_STEPPERS} stepper[,stepper]`, does: "loads these steppers in addition to those the config lists" },
	{ name: `${OPTION_RUN_POLICY} place dir:access[,dir:access]`, does: "a run policy, which selects the features by their directories" },
	{ name: `${OPTION_STATEMENT} "a statement"`, does: "a line that runs after the filtered features, or alone; repeatable" },
	{ name: OPTION_DRY_RUN, does: "lists the features a run policy and a filter select, without running them" },
	{
		name: OPTION_ONCE,
		does: "runs each feature whose source or inputs changed since its last run, with the features it depends on, and skips a group in which nothing changed since it passed",
	},
	{ name: OPTION_LIST, does: "instead of running, prints the configs a suite lists as a JSON array, or lists a config's features with why each would run or that it is unchanged" },
];

/** The words that name a config, a suite, and the features a run executes. */
const CONFIG_WORD = "directory|config.json";
const SUITE_WORD = "suite.json";
const FILTER_WORD = "[filter[,filter]]";

/** What each word of a run names. */
const RUN_WORDS_HELP: readonly THelpEntry[] = [
	{ name: CONFIG_WORD, does: "a config, which runs from its directory with the bases, filter and clears set in it" },
	{
		name: SUITE_WORD,
		does: 'a JSON file whose "configs" lists configs. Each runs with the filter and options given. Configs in the same directory run in the listed order and stop at the first that fails',
	},
	{ name: "base[,base]", does: "each is a directory that contains features or backgrounds, or a package's export, such as @haibun/shu/waypoints" },
	{ name: FILTER_WORD, does: "regular expressions of feature paths; ^(?!.*name) leaves out each feature whose path contains name" },
];

/** The variables that set the options of a run of `specl`, as an env file a deployment copies: by category, each base option an operator sets, with the options of the config's
 *  steppers that read it under it, and then the options of the category that read no base option. Each variable has what it holds as the comment above it, and no value,
 *  since a deployment states each value it sets. An internal option, which the command line or a supervisor sets, is left out. */
export async function envExample(specl: TSpecl, loaded: TCliPorts["steppers"]): Promise<string> {
	const entry = (name: string, desc: string, base?: string) => [
		...desc.split("\n").map((line) => `# ${line}`),
		...(base === undefined ? [] : [`# ${readsBaseNotice(base)}`]),
		`# ${name}=`,
		"",
	];
	const operators = <O extends Pick<TStepperOption, "internal">>(options: Record<string, O>) => Object.entries(options).filter(([, { internal }]) => internal !== true);
	const stepped = operators(optionsByName(createSteppers(await loaded(specl.steppers))));
	const categories = Object.values(OPTION_CATEGORY).flatMap((category) => {
		const ofCategory = stepped.filter(([, option]) => categoryOf(option) === category);
		const bases = operators(declaredBaseOptions).filter(([, option]) => option.category === category);
		const lines = [
			...bases.flatMap(([base, { desc }]) => [
				...entry(`${BASE_PREFIX}${base}`, desc),
				...ofCategory.flatMap(([name, option]) => (baseReadOf(option)?.option === base ? entry(name, option.desc, `${BASE_PREFIX}${base}`) : [])),
			]),
			...ofCategory.flatMap(([name, option]) => (baseReadOf(option) === undefined ? entry(name, option.desc) : [])),
		];
		return lines.length === 0 ? [] : [`# --- ${category}: ${CATEGORY_STATES[category]} ---`, "", ...lines];
	});
	return [`# The variables that set the options of a run of this config, as \`${CLI} ${OPTION_ENV_EXAMPLE}\` writes them. Uncomment a variable to set it.`, "", ...categories].join(
		"\n",
	);
}
/** What an env file states of an option that reads the base option `base` where it isn't set. */
export const readsBaseNotice = (base: string): string => `Unset, it is read from ${base}.`;

export async function usage(specl: TSpecl, loaded: TCliPorts["steppers"], message?: string) {
	const a = optionsByName(createSteppers(await loaded(specl.steppers)));

	const variables = [
		"",
		"These environment variables set options:",
		...columns(Object.entries(BaseOptions.options).map(([k, v]) => [`${BASE_PREFIX}${String(k)}`, v.desc])),
		...(Object.keys(a).length === 0 ? [] : ["", "These variables set options of the steppers the config lists:", ...columns(Object.entries(a).map(([k, v]) => [k, v.desc]))]),
	];
	return [
		"",
		`usage: ${CLI} [option] ${CONFIG_WORD}|${SUITE_WORD} ${FILTER_WORD}`,
		`   or: ${CLI} [option] ${OPTION_CONFIG} config.json base[,base] ${FILTER_WORD}`,
		`options: ${terms(RUN_OPTIONS_HELP)}`,
		"",
		...columns([...RUN_OPTIONS_HELP, ...RUN_WORDS_HELP].map(({ name, does }) => [name, does])),
		// A refused command reads its refusal last, without the variables a run that starts reads.
		...(message === undefined ? variables : ["", message]),
		"",
	].join("\n");
}

/**
 * Collects what a run executes: the base's features, statements given on the command line, or both.
 *
 * The filtered features run before the statements in the same run when a filter and statements are both given. The
 * statements act on the state the features set up, such as a store, a served app or seeded data. A probe uses this
 * order to try lines without copying the setup into the command or writing a temporary feature file. Statements alone
 * run against the base's backgrounds.
 */
export async function collect(
	{ features }: Pick<TCliPorts, "features">,
	bases: TBase,
	featureFilter: string[] | undefined,
	statements: string[],
	policyConfig?: TRunPolicyConfig,
): Promise<TFeaturesBackgrounds> {
	if (statements.length === 0) return await features.collect(bases, featureFilter, policyConfig);
	const statementFeature = withName(itemAt(bases, 0), "statement.feature", statements.join("\n"));
	if (featureFilter) {
		const collected = await features.collect(bases, featureFilter, policyConfig);
		return { features: [...collected.features, statementFeature], backgrounds: collected.backgrounds };
	}
	// Statements run with the backgrounds of each base, including where a base holds features alone.
	return { features: [statementFeature], backgrounds: await features.backgrounds(bases, policyConfig) };
}

/** The command line of the process that starts in `runDir`: the config named directly, and the directory --cwd names,
 *  each by its absolute path, since the process reads a relative path from its own directory. */
function fromRunDir(args: readonly string[], parsed: { params: (string | undefined)[] }, direct: string | undefined, runDir: string): string[] {
	// The config is the first word, so only that word is the config's name; a filter that spells the same word stays as it is.
	const at = direct === undefined ? -1 : args.indexOf(String(parsed.params[0]));
	return args.map((arg, index) => (index === at && direct !== undefined ? path.resolve(direct) : args[index - 1] === OPTION_CWD ? runDir : arg));
}
