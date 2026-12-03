/**
 * A run of the cli: it parses the command line and the environment, reads the configuration its bases name, and runs their
 * features or statements, each through the ports the program's entry point builds.
 */
import { grantsOf } from "../domains/permission.js";
import path from "node:path";
import { parseEnv } from "node:util";
import { holdEnvironment, holdShellEnvironment } from "@haibun/core/lib/actuality/domains/held-module-options.js";
import { newActualityId } from "@haibun/core/lib/rpc-wire.js";
import { HAIBUN_RECORD_NAMESPACE } from "@haibun/core/lib/domains/resources.js";
import { namesPackage, type TSpecl, type TFeaturesBackgrounds } from "@haibun/core/lib/actuality.js";
import type { TBase, TBaseOptions, TProtoOptions, TWorld } from "@haibun/core/lib/world.js";
import { BASE_PREFIX, CHECK_NO, CHECK_YES, INHERITED_OPTIONS, NDJSON, PORT_OFFSET, STAY, STAY_ALWAYS, Timer, TExecutorResult } from "@haibun/core/lib/domains/protocol.js";
import { planOf } from "./plan-features.js";
import { staysAfterActuality } from "@haibun/core/lib/actuality/derivations/actuality-end.js";
import { actualityEnded, actualityMachine } from "@haibun/core/lib/actuality/machines/actuality.js";
import type { IHasOptions } from "@haibun/core/lib/astepper.js";
import { HAIBUN_SITE_KEY_ENV, resolveSitePrincipal } from "@haibun/core/lib/domains/host-id.js";
import { holdModuleOptions, holdPortOffset } from "@haibun/core/lib/held-module-options.js";
import { listedSteppers } from "@haibun/core/lib/steps/pipelines/discover-steps.js";
import { getPre, getDefaultOptions, basesFrom, verifyRequiredOptions, verifyExtraOptions, errorDetail, createSteppers } from "@haibun/core/lib/domains/util.js";
import { BaseOptions, processBaseEnvToOptionsAndErrors } from "../domains/base-options.js";
import { declaredPorts, offsetPorts } from "../domains/listening-ports.js";
import { getDefaultTag } from "@haibun/core/lib/domains/ttag.js";
import { Runner } from "@haibun/core/lib/pipelines/runner.js";
import { FeatureVariables, secretsOf } from "@haibun/core/lib/feature-variables.js";
import { Prompter } from "@haibun/core/lib/prompts/pipelines/prompter.js";
import { getCoreDomains } from "@haibun/core/lib/pipelines/core-domains.js";
import { EventLogger } from "@haibun/core/lib/EventLogger.js";
import { OPTION_RUN_POLICY, OPTION_DRY_RUN, parseRunPolicyArgs, parseRunPolicyOption, type TRunPolicyConfig } from "@haibun/core/run-policy/domains/run-policy.js";
import { loadAndValidateRunPolicy } from "@haibun/core/run-policy/pipelines/policy-file.js";
import { PhaseRunner, PhaseBailError } from "@haibun/core/lib/PhaseRunner.js";
import { withName } from "@haibun/core/lib/domains/features.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { configFileFrom, DOTENV, getConfigFromBase, namedConfig, readsDotenv } from "./specl.js";
import { resolvedSiteKey, unreadInherited } from "../domains/run.js";
import { LOOP_BLOCK_WARN_MS, type TLoopWatch } from "@haibun/core/lib/domains/event-loop.js";
import type { TCliPorts, TConfigFiles } from "../ports.js";
import { CLI, columns, terms, type THelpEntry } from "../domains/help.js";
import { OPTION_LIST } from "../domains/suite.js";
import { runSuite, suiteConfigs } from "./suite.js";

const OPTION_CONFIG = "--config";
const OPTION_CWD = "--cwd";
const OPTION_HELP = "--help";
/** Prints the variables that set a config's options as an env file a deployment copies. */
const OPTION_ENV_EXAMPLE = "--env-example";
const OPTION_HELP_SHORT = "-h";
const OPTION_SHOW_STEPPERS = "--show-steppers";
const OPTION_WITH_STEPPERS = "--with-steppers";
/** Gives a statement on the command line. Each statement becomes one line of a feature. The option can be repeated.
 *  Statements run after any filtered features, or alone against the base's backgrounds. */
const OPTION_STATEMENT = "--statement";
/** Skips a group whose last run under the same conditions passed where every dependency holds the digest it held then. A run
 *  of features records its outcome with those digests whether or not this option is given. The CLI reads that record when
 *  this option or HAIBUN_ONCE is given. */
const OPTION_ONCE = "--once";
/** The variable by which a launcher names the file of the verification it hands its permitted process. That process takes it out of its
 *  shell's environment before it reads its options, so an instance it launches doesn't read it. */
export const VERIFICATION_HANDOFF = "HAIBUN_VERIFICATION_HANDOFF";
/** What a run states where a dependency changed while its features ran, so its outcome isn't evidence about them. */
const DEPENDENCIES_CHANGED = "dependencies changed while the group ran, so actualities.json doesn't record its outcome";

/** A command line as the cli reads it, with the config it names and the directory where its features run. */
type TParsed = ReturnType<typeof processArgs>;
type TRunCommand = { parsed: TParsed; specl: TSpecl; configBases: string[]; direct: string | undefined; first: string | undefined; runDir: string };

/** Runs the command line `args`. Its first word names a suite, whose configs run at once where their ports differ by more than the derived span; a config, which runs from its
 *  own directory with the bases, filter and clears it states; or, after `--config`, the bases a run reads with that config. */
export async function runCli(args: string[], given: NodeJS.ProcessEnv, ports: TCliPorts): Promise<number> {
	const started = process.cwd();
	// A launcher hands this process alone its verification, so an instance this process launches doesn't read it.
	const { [VERIFICATION_HANDOFF]: handoff, ...shell } = given;
	holdShellEnvironment(shell);
	const parsed = processArgs([...args]);
	const first = parsed.params[0]?.replace(/\/$/, "");
	const direct = parsed.configLoc === undefined && first !== undefined ? namedConfig(first, ports.fs) : undefined;
	if (direct !== undefined) {
		let suite: string[] | undefined;
		try {
			suite = suiteConfigs(direct, ports.fs);
		} catch (e) {
			console.error(`\n${CHECK_NO} ${errorDetail(e)}`);
			return 1;
		}
		if (suite !== undefined) return await runSuite(String(parsed.params[0]), suite, args, started, shell, ports);
	}
	// The directory a run reads as its working directory: its config's, for a config named directly, or the one --cwd names. The
	// process that runs the features starts there, so a run doesn't change the directory of a process that steps share (review C18).
	const runDir = direct !== undefined ? path.resolve(path.dirname(direct)) : parsed.cwd !== undefined ? path.resolve(parsed.cwd) : started;
	if (parsed.list) {
		console.error(`\n${CHECK_NO} ${OPTION_LIST} prints the configs a suite lists. Name a suite, a JSON file that states "configs".`);
		return 1;
	}
	const configBases = direct !== undefined ? [path.resolve(direct)] : (parsed.configLoc ? [parsed.configLoc] : basesFrom(first)).map((base) => inRunDir(base, runDir, ports.fs));
	const specl = await speclOf(configBases, ports);
	if (typeof specl === "number") return specl;
	const command: TRunCommand = { parsed, specl, configBases, direct, first, runDir };
	// A run holds the permissions its config grants it under Node's permission model: this process, which holds every permission, starts
	// the same command line under them, and returns its status (review C1).
	if (!ports.permission.held()) {
		const grants = grantsOf({
			configDir: runDir,
			clears: specl.clears === undefined ? [] : specl.clears,
			writes: locatedBases(specl.writes === undefined ? [] : specl.writes, ports.fs, runDir),
			codeRoots: ports.permission.codeRoots(shell),
			scratch: ports.permission.scratch(shell),
			declared: createSteppers(await ports.steppers(specl.steppers)).flatMap((stepper) => stepper.processGrants),
		});
		const launch = await launched(command, shell, ports);
		if ("status" in launch) return launch.status;
		const status = await ports.permission.run(fromRunDir(args, parsed, direct, runDir), grants, runDir, launch.env);
		if (launch.verification !== undefined && !(await heldThroughout(launch.verification, launch.verificationInput, ports))) {
			ports.actualities.forgetOutcome(launch.verification);
			console.warn(DEPENDENCIES_CHANGED);
		}
		return status;
	}
	if (process.cwd() !== runDir) {
		console.error(`\n${CHECK_NO} a run that holds Node's permissions starts from its directory, ${runDir}; start it there, or without --permission`);
		return 1;
	}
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

	try {
		if (direct !== undefined && specl.clears !== undefined) clear(specl.clears, ports.fs);
		const pr = new PhaseRunner();
		// A direct run reads its bases and filter from its config, and a filter the command line states replaces the config's.
		const start = await pr.tryPhase("processBaseEnvToOptionsAndErrors", () => runStartOf(command, shell, ports));
		const { bases, featureFilter, env, stated, policyConfig, verificationInput } = start;
		const offset = stated.options[PORT_OFFSET];
		// A feature reads its ports from the held module options, so the offset moves them before they are held.
		protoOptions =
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

		world = getCliWorld(protoOptions, bases, ports);
		pr.world = world;
		// A process states the permissions it holds, so its log shows what it may read, write and start (review C6).
		world.eventLogger.info(`this process holds Node's permissions ${ports.permission.stated().join(" ")}`);
		const warnedWorld = world;
		loop = ports.eventLoop((heldMs, work) =>
			warnedWorld.eventLogger.warn(
				`the event loop was held for ${heldMs} ms, past ${LOOP_BLOCK_WARN_MS} ms, ${work.length === 0 ? "outside every phase, cycle, step and statement" : `while ${work.join("; ")} ran`}, so the process didn't respond meanwhile: a synchronous path ran on it`,
			),
		);
		// The record file, the conditions key and the present digest of each dependency of a run of features, which the actuality's record
		// states: the launcher's where it handed them over, since reading them takes git. It is undefined for a run of statements, a
		// rehearsal, or a run whose dependencies can't be read.
		verification =
			handoff !== undefined ? ports.actualities.handedOver(handoff) : verificationInput === undefined ? undefined : await ports.actualities.verificationOf(verificationInput);
		if (verification) world.runtime.digest = verification.digest;
		// The plan of a run given --once: each feature whose source and whose reads hold as they were runs again only where a feature that
		// runs again needs it, so a group whose features all hold exits as passed without running. A feature that failed runs again, so a
		// person can retry a failure whose cause is outside the sources without changing anything.
		const { evidence, regardless, planning } = onceOf(parsed, start, verification, ports);
		if (regardless) console.info(`${OPTION_ONCE}: ${regardless}, so it runs`);
		if (planning !== undefined && evidence !== undefined && planOf(evidence).length === 0) return verified(bases, ports.actualities.lastResultsAgainst(planning));

		const featuresBackgrounds = await pr.tryPhase("Collector", () => collect(ports, bases, featureFilter, parsed.statements, policyConfig));
		// The plan reads the features in the order the collector lists them, since an actuality whose reads are unrecorded relies on that order.
		const collected = [...new Set(featuresBackgrounds.features.map(({ path: at }) => at))];
		const planned = evidence === undefined ? undefined : planOf(evidence, collected).map(({ path: at }) => at);
		if (planned !== undefined) world.runtime.featuresToRun = planned;
		const left = planned === undefined ? [] : collected.filter((at) => !planned.includes(at));

		if (parsed.dryRun) return dryRun(featuresBackgrounds, policyConfig, featureFilter);

		const { moduleOptions } = world;
		const inherited = unreadInherited(world.options[INHERITED_OPTIONS], specl.moduleOptions, env, moduleOptions);
		const csteppers = await pr.tryPhase("Steppers", async () => {
			const s = await ports.steppers([...specl.steppers, ...parsed.withSteppers]);
			verifyRequiredOptions(s, moduleOptions);
			verifyExtraOptions(moduleOptions, s, inherited);
			return s;
		});

		const runner = new Runner(world);
		const result = await runner.runFeaturesAndBackgrounds(csteppers, featuresBackgrounds);
		// An actuality without a feature result isn't evidence about the dependency state, so its state is cleared from the
		// actualities file. Otherwise the file holds its outcome against the state and each feature's duration, and the commit
		// holds the file, so its history holds the durations at each commit.
		if (verification && result.featureResults.length === 0) ports.actualities.forgetOutcome(verification);
		else if (verification) {
			// A launcher that handed the verification over reads the dependencies again once this process ends, and removes the record where one changed.
			const held = handoff !== undefined || (verificationInput !== undefined && (await heldThroughout(verification, verificationInput, ports)));
			if (held) ports.actualities.recordActuality(verification, result, world.runtime.levels, left);
			else world.eventLogger.warn(DEPENDENCIES_CHANGED);
		}

		return await reported(result, world, protoOptions, ports, loop);
	} catch (error) {
		// A PhaseBailError carries a result to report. Any other error ends the process with exit code 1.
		if (error instanceof PhaseBailError) {
			// An actuality that stopped before its features isn't evidence about the dependency state.
			if (verification) ports.actualities.forgetOutcome(verification);
			if (!world || !protoOptions) {
				console.error(`\n${CHECK_NO} ${error.message}`);
				const failure = error.result.failure;
				if (failure !== undefined && Object.keys(failure.error.details).length > 0) console.error("Additional details:", failure.error.details);
				return 1;
			}
			return await reported(error.result, world, protoOptions, ports, loop);
		}

		const message = PhaseRunner.formatError(error);

		// An actuality that ended in an error without a result isn't evidence about the dependency state. Clearing its entry
		// in the file keeps a later --once run from skipping the group.
		if (verification) ports.actualities.forgetOutcome(verification);
		console.error(`\n${CHECK_NO} ${message}`);
		return 1;
	}
}

/** Removes each path a config's direct run clears, by its path from the config's directory, where a direct run starts. Throws for a
 *  path outside that directory. */
function clear(clears: readonly string[], fs: TConfigFiles): void {
	const dir = process.cwd();
	for (const cleared of clears) {
		const at = path.resolve(dir, cleared);
		if (path.isAbsolute(cleared) || path.relative(dir, at).startsWith("..")) throw new Error(`the config clears ${cleared}, outside its directory. Name a path in ${dir}.`);
		fs.rmSync(at, { recursive: true, force: true });
	}
}

/** Lists the steppers a config loads, and returns the exit status 0. */
async function showSteppers(specl: TSpecl, steppers: TCliPorts["steppers"]): Promise<number> {
	console.info("Steppers:", JSON.stringify(listedSteppers(createSteppers(await steppers(specl.steppers))), null, 2));
	console.info(
		"Write each step as the text after its name. Quote a literal for a {placeholder}, or name a variable that a set step or the environment defines.\nStart a prose line with a capital letter and end it with one of [.!?:;]. ",
	);
	return 0;
}

/** Returns the policy a run takes, from --run-policy or the RUN_POLICY option, and gives the features the parameters its config
 *  states for the policy's place. The config's `runPolicy` names the policy's schema by its path or by a package's export. Throws where
 *  a run has a policy and its config doesn't name a schema, or where the policy doesn't satisfy the schema. */
export function resolveRunPolicy(
	cliPolicyConfig: TRunPolicyConfig | undefined,
	protoOptions: TProtoOptions,
	specl: TSpecl,
	fs: TConfigFiles,
	runDir: string,
): TRunPolicyConfig | undefined {
	let policyConfig = cliPolicyConfig;
	const stated = protoOptions.options.RUN_POLICY;
	if (!policyConfig && stated !== undefined) policyConfig = parseRunPolicyOption(stated);
	if (policyConfig) {
		if (!specl.runPolicy) {
			throw new Error(`a run policy requires "runPolicy" in the config, naming the policy's schema. Add it, or run without ${OPTION_RUN_POLICY} and RUN_POLICY`);
		}
		const appParameters = specl.appParameters?.[policyConfig.place];
		if (appParameters) {
			protoOptions.options.envVariables = {
				...protoOptions.options.envVariables,
				...Object.fromEntries(Object.entries(appParameters).map(([key, value]) => [key, String(value)])),
			};
		}

		loadAndValidateRunPolicy(policyConfig, namesPackage(specl.runPolicy) ? fs.packageLocation(specl.runPolicy, runDir) : path.resolve(runDir, specl.runPolicy), fs);
	}
	return policyConfig;
}

/** What a run reads before its features run, from its directory `runDir`: its bases and filter, its environment (the shell's, with the
 *  config's .env and env where the shell leaves a variable unstated), its options, its run policy, and the input of its verification,
 *  which a run of statements and a rehearsal leave undefined, as `runsRegardless` states. The launcher and the process it starts read it
 *  alike. Throws where an option or its run policy doesn't read. */
function runStartOf(r: TRunCommand, shell: NodeJS.ProcessEnv, ports: TCliPorts) {
	const { parsed, specl, configBases, direct, first, runDir } = r;
	const bases = direct === undefined ? runBases(first, ports.fs, runDir) : locatedBases(specl.bases === undefined ? DIRECT_BASES : specl.bases, ports.fs, runDir);
	const filter = direct === undefined || parsed.params[1] !== undefined ? parsed.params[1] : specl.filter?.join(",");
	// The environment is a copy of the shell's, so a subprocess doesn't receive what the config states.
	const env: NodeJS.ProcessEnv = { ...shell };
	const dotenv = path.join(runDir, DOTENV);
	if (readsDotenv(specl) && ports.fs.existsSync(dotenv)) for (const [name, value] of Object.entries(parseEnv(String(ports.fs.readFileSync(dotenv))))) env[name] ??= value;
	if (specl.env !== undefined) for (const [name, value] of Object.entries(specl.env)) env[name] ??= value;
	const stated = processBaseEnvToOptionsAndErrors(env, specl);
	const policyConfig = resolveRunPolicy(parsed.policyConfig, stated, specl, ports.fs, runDir);
	const featureFilter = filter ? filter.split(",") : undefined;
	const verificationInput =
		parsed.statements.length === 0 && !parsed.dryRun
			? {
					configPath: configFileFrom(configBases, ports.fs),
					specl,
					bases,
					cwd: runDir,
					filter: featureFilter === undefined ? [] : featureFilter,
					options: stated.options,
					// The ports a run opens don't change what it runs or reports, so its record is the one a run without the offset reads.
					moduleOptions: stated.moduleOptions,
					policy: policyConfig,
					withSteppers: parsed.withSteppers,
				}
			: undefined;
	return { bases, featureFilter, env, stated, policyConfig, verificationInput };
}
type TRunStart = ReturnType<typeof runStartOf>;
type TVerificationInput = NonNullable<TRunStart["verificationInput"]>;
type TVerified = Awaited<ReturnType<TCliPorts["actualities"]["verificationOf"]>>;

/** The plan of a run given --once: its verification's evidence where it reads its record, with why it runs regardless otherwise. */
function onceOf(parsed: TParsed, start: TRunStart, verification: TVerified, ports: TCliPorts) {
	if (!runsOnce(parsed, start.stated.options)) return { evidence: undefined, regardless: undefined, planning: undefined };
	const regardless = runsRegardless(parsed, start.stated.options, verification !== undefined);
	const planning = regardless === undefined ? verification : undefined;
	return { evidence: planning === undefined ? undefined : ports.actualities.evidenceAgainst(planning), regardless, planning };
}

/** Returns whether each dependency of a run holds the digest `before` read, so the outcome it recorded is evidence about them. */
async function heldThroughout(before: NonNullable<TVerified>, input: TVerificationInput, ports: TCliPorts): Promise<boolean> {
	const after = await ports.actualities.verificationOf(input);
	return (
		after !== undefined &&
		Object.keys(before.digest).length === Object.keys(after.digest).length &&
		Object.entries(before.digest).every(([key, value]) => after.digest[key] === value)
	);
}

/** The launcher's part of a run under its permissions: it reads the dependencies, which takes git and so a child process, and the
 *  permitted process reads them from the file the handoff variable names. It returns the exit status where --once finds each feature
 *  current, so that process doesn't start, and otherwise the environment it starts with and the verification handed over. Where an
 *  option doesn't read, that process starts without a handoff and reports it. */
type TLaunch =
	| { status: number }
	| { env: NodeJS.ProcessEnv; verification?: undefined }
	| { env: NodeJS.ProcessEnv; verification: NonNullable<TVerified>; verificationInput: TVerificationInput };
async function launched(r: TRunCommand, shell: NodeJS.ProcessEnv, ports: TCliPorts): Promise<TLaunch> {
	if (r.parsed.showHelp || r.parsed.showSteppers || r.parsed.envExample) return { env: shell };
	let start: TRunStart;
	try {
		start = runStartOf(r, shell, ports);
	} catch {
		return { env: shell };
	}
	const { verificationInput } = start;
	const verification = verificationInput === undefined ? undefined : await ports.actualities.verificationOf(verificationInput);
	const { evidence, planning } = onceOf(r.parsed, start, verification, ports);
	if (planning !== undefined && evidence !== undefined && planOf(evidence).length === 0) return { status: verified(start.bases, ports.actualities.lastResultsAgainst(planning)) };
	if (verification === undefined || verificationInput === undefined) return { env: shell };
	const handoff = ports.actualities.handOver(verification, itemAt(ports.permission.scratch(shell), 0));
	return { env: { ...shell, [VERIFICATION_HANDOFF]: handoff }, verification, verificationInput };
}

/** Reports the recorded pass with each feature's last result and returns the exit status 0, for a group whose dependencies haven't
 *  changed since it passed. */
function verified(bases: TBase, results: ReturnType<TCliPorts["actualities"]["lastResultsAgainst"]>): number {
	for (const { path: featurePath, steps, tookMs } of results) console.info(`  ${CHECK_YES} ${featurePath} (${steps} steps, ${(tookMs / 1000).toFixed(1)} s)`);
	console.info(
		`\n${CHECK_YES} ${bases.join(",")} passed${results.length > 0 ? ` (${results.length} features)` : ""}, and its dependencies haven't changed since then, so it did not run. Run without ${OPTION_ONCE} to run it anyway.\n`,
	);
	return 0;
}

/** Lists the features a run would run, and returns the exit status 0. */
function dryRun(featuresBackgrounds: TFeaturesBackgrounds, policyConfig?: TRunPolicyConfig, featureFilter?: string[]): number {
	const parts: string[] = [];
	if (policyConfig) parts.push(`place="${policyConfig.place}" policy=${policyConfig.dirFilters.map((f) => `${f.dir}:${f.access}`).join(",")}`);
	if (featureFilter?.length) parts.push(`filter=${featureFilter.join(",")}`);
	console.info(`\nDry-run: ${parts.length ? parts.join(" ") : "all features"}\n`);
	for (const f of featuresBackgrounds.features) {
		console.info(`  ✅ ${f.path}`);
	}
	console.info(`\n${featuresBackgrounds.features.length} features\n`);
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

	const failed = featureResults.filter(({ ok }) => !ok).length;
	const untested = featureResults.filter((result) => result.untested !== undefined);
	const pending = featureResults.flatMap((result) => result.pending).length;
	const counted = `${featureResults.length - failed - untested.length} features passed, ${untested.length} are untested, ${failed} failed, and ${pending} scenarios are pending.`;
	// An untested feature names the line it stopped at and why, so a person reads which service didn't respond.
	for (const { path: at, untested: stopped } of untested) if (stopped !== undefined) console.warn(`${at} is untested, stopped at \`${stopped.line}\`: ${stopped.why}`);
	if (executorResult.ok) {
		if (showSummary) {
			console.info(`\n${CHECK_YES} ${pending === 0 && untested.length === 0 ? `All ${featureResults.length} features passed.` : counted}`);
		}
	} else {
		if (ranFeatures) console.error(`\n${counted}`);
		const { failure } = executorResult;
		// A failed feature states its failure in its result, so only a phase's failure is stated here.
		if (failure !== undefined) console.error(`\n${CHECK_NO} ${failure.stage} Error: ${failure.error.message}`);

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

function getCliWorld(protoOptions: TProtoOptions, bases: TBase, ports: TCliPorts): TWorld {
	const { KEY: keyIn } = protoOptions.options;
	const tag = getDefaultTag();
	Timer.key = keyIn || Timer.key;

	const world: Partial<TWorld> = {
		tag,
		runtime: {
			actualityId: newActualityId(),
			records: HAIBUN_RECORD_NAMESPACE,
			actuality: actualityMachine(),
			levels: new Map(),
			stepResults: [],
			steps: { count: 0 },
			seqPaths: new Map(),
			keys: { principal: resolveSitePrincipal() },
		},
		prompter: new Prompter(ports.prompter),
		...protoOptions,
		clock: ports.clock,
		bases,
	};
	world.eventLogger = new EventLogger(secretsOf(world), ports.events, protoOptions.options[NDJSON] === true);
	const shared = new FeatureVariables(world as TWorld);
	world.shared = shared;
	const fullWorld = world as TWorld;
	fullWorld.domains = getCoreDomains(fullWorld);
	return fullWorld;
}

/** Returns the config of `bases`, or, where it doesn't read or the command doesn't name a base, the exit status of the usage it prints. */
async function speclOf(bases: TBase, ports: TCliPorts): Promise<TSpecl | number> {
	let specl: TSpecl;
	try {
		specl = getConfigFromBase(bases, ports.fs);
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
		does: "the config a run reads, in place of the config.json of its first base, or of the working directory where a base doesn't hold one",
	},
	{ name: "--cwd directory", does: "the working directory of a run" },
	{ name: OPTION_HELP, does: "prints this, with the variables the steppers of the config read" },
	{ name: OPTION_SHOW_STEPPERS, does: "prints each step of the steppers the config lists" },
	{ name: OPTION_ENV_EXAMPLE, does: "prints the variables that set the config's options as an env file, each with what it holds" },
	{ name: `${OPTION_WITH_STEPPERS} stepper[,stepper]`, does: "loads these steppers with those the config lists" },
	{ name: `${OPTION_RUN_POLICY} place dir:access[,dir:access]`, does: "a run policy, which selects the features by their directories" },
	{ name: `${OPTION_STATEMENT} "a statement"`, does: "a line that runs after the filtered features, or alone; repeatable" },
	{ name: OPTION_DRY_RUN, does: "lists the features a run policy and a filter select, without running them" },
	{
		name: OPTION_ONCE,
		does: "runs each feature whose source or whose reads changed since its last run, with the features it reads from, and skips a group whose features all hold",
	},
	{ name: OPTION_LIST, does: "prints the configs a suite lists as a JSON array, in place of running them" },
];

/** The words that name a config, a suite, and the features a run executes. */
const CONFIG_WORD = "directory|config.json";
const SUITE_WORD = "suite.json";
const FILTER_WORD = "[filter[,filter]]";

/** What each word of a run names. */
const RUN_WORDS_HELP: readonly THelpEntry[] = [
	{ name: CONFIG_WORD, does: "a config, which runs from its directory with the bases, filter and clears it states" },
	{ name: SUITE_WORD, does: 'a JSON file whose "configs" lists configs, which run in that order with the filter and options, until one fails' },
	{ name: "base[,base]", does: "each a directory that holds features or backgrounds, or a package's export, such as @haibun/shu/waypoints" },
	{ name: FILTER_WORD, does: "regular expressions of feature paths; ^(?!.*name) leaves out each feature whose path holds name" },
];

/** Returns the option each stepper the config lists declares, by the variable that sets it, with what it holds. */
async function stepperOptions(specl: TSpecl, loaded: TCliPorts["steppers"]): Promise<Record<string, { desc: string }>> {
	const steppers = createSteppers(await loaded(specl.steppers));
	return Object.fromEntries(
		steppers.flatMap((s) => {
			const { options } = s as IHasOptions;
			return options === undefined ? [] : Object.entries(options).map(([name, option]) => [`${getPre(s)}${name}`, option] as const);
		}),
	);
}

/** The variables that set the options of a run of `specl`, as an env file a deployment copies: each variable with what it holds as
 *  the comment above it, and without a value, since a deployment states each value it sets. */
export async function envExample(specl: TSpecl, loaded: TCliPorts["steppers"]): Promise<string> {
	const entry = (name: string, desc: string) => [...desc.split("\n").map((line) => `# ${line}`), `# ${name}=`, ""];
	const stepped = await stepperOptions(specl, loaded);
	return [
		`# The variables that set the options of a run of this config, as \`${CLI} ${OPTION_ENV_EXAMPLE}\` writes them. Uncomment a variable to set it.`,
		"",
		"# --- Actuality ---",
		...Object.entries(BaseOptions.options).flatMap(([name, { desc }]) => entry(`${BASE_PREFIX}${name}`, desc)),
		"# --- The steppers the config lists ---",
		...Object.entries(stepped).flatMap(([name, { desc }]) => entry(name, desc)),
	].join("\n");
}

export async function usage(specl: TSpecl, loaded: TCliPorts["steppers"], message?: string) {
	const a = await stepperOptions(specl, loaded);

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

/** Returns the bases a command line names, comma-separated: each a directory by its path, or by a package's export, such as
 *  `@haibun/shu/waypoints`, which is found from the working directory as Node finds a package. */
export const runBases = (named: string | undefined, fs: TConfigFiles, from: string): TBase => locatedBases(basesFrom(named?.replace(/\/$/, "")), fs, from);

/** Returns each base by its path, with a base a package's export names found from `from` as Node finds a package. */
const locatedBases = (bases: readonly string[], fs: TConfigFiles, from: string): TBase => bases.map((base) => (namesPackage(base) ? fs.packageLocation(base, from) : base));

/** A base a command names, read from `runDir`: a package's export found from there, and a path joined to it. */
const inRunDir = (base: string, runDir: string, fs: TConfigFiles): string =>
	namesPackage(base) ? fs.packageLocation(base, runDir) : path.isAbsolute(base) ? base : path.join(runDir, base);

/** The command line of the process that starts in `runDir`: the config named directly, and the directory --cwd names,
 *  each by its absolute path, since the process reads a relative path from its own directory. */
function fromRunDir(args: readonly string[], parsed: { params: (string | undefined)[] }, direct: string | undefined, runDir: string): string[] {
	// The config is the first word, so only that word is the config's name; a filter that spells the same word stays as it is.
	const at = direct === undefined ? -1 : args.indexOf(String(parsed.params[0]));
	return args.map((arg, index) => (index === at && direct !== undefined ? path.resolve(direct) : args[index - 1] === OPTION_CWD ? runDir : arg));
}

/** The bases of a direct run of a config that doesn't state them: the config's directory. */
const DIRECT_BASES = ["."];

/** Returns why a run given --once runs without reading the record of its group's last run, or undefined where a recorded pass
 *  skips it. A rehearsal, a run of statements and a run of features whose dependencies can't be read don't record a pass. A run
 *  that stays after its features end, such as a launched instance or a service, serves what they start, which a pass doesn't. */
export function runsRegardless(parsed: { dryRun: boolean; statements: readonly string[] }, options: TBaseOptions, verified: boolean): string | undefined {
	if (parsed.dryRun) return "a rehearsal doesn't record a pass against its dependencies";
	if (parsed.statements.length > 0) return "a run of statements doesn't record a pass against its dependencies";
	if (options[STAY] === STAY_ALWAYS) return "a run that stays after its features end serves what they start, which a recorded pass doesn't";
	return verified ? undefined : "a run of features that depends on an untracked directory doesn't record a pass against its dependencies";
}

/** Returns whether the CLI reads the record of a group's last run before it runs the group. `--once` sets this for one
 *  run. `HAIBUN_ONCE` sets it for every run that inherits the environment. */
export function runsOnce(parsed: { once: boolean }, options: TBaseOptions): boolean {
	return parsed.once || options.ONCE === true;
}

export function processArgs(args: string[]) {
	let showHelp = false;
	let showSteppers = false;
	let printsEnv = false;
	let withSteppers: string[] = [];
	let policyConfig: TRunPolicyConfig | undefined;
	let dryRun = false;
	let once = false;
	let list = false;
	const statements: string[] = [];
	const params = [];
	let configLoc;
	let cwd: string | undefined;
	while (args.length > 0) {
		const cur = args.shift();

		if (cur === OPTION_CONFIG || cur === "-c") {
			configLoc = args.shift()?.replace(/\/config.json$/, "");
		} else if (cur === OPTION_CWD) {
			const dir = args.shift();
			if (!dir) throw new Error(`${OPTION_CWD} requires a working directory`);
			cwd = dir;
		} else if (cur === OPTION_HELP || cur === OPTION_HELP_SHORT) {
			showHelp = true;
		} else if (cur === OPTION_SHOW_STEPPERS) {
			showSteppers = true;
		} else if (cur === OPTION_ENV_EXAMPLE) {
			printsEnv = true;
		} else if (cur === OPTION_WITH_STEPPERS || cur?.startsWith(OPTION_WITH_STEPPERS + "=")) {
			// Accepts both --with-steppers value and --with-steppers=value.
			let stepperList: string | undefined;
			if (cur?.includes("=")) {
				stepperList = cur.split("=")[1];
			} else {
				stepperList = args.shift();
			}
			if (stepperList) {
				withSteppers = withSteppers.concat(stepperList.split(",").map((s) => s.trim()));
			}
		} else if (cur === OPTION_RUN_POLICY) {
			const place = args.shift();
			const dirAccess = args.shift();
			if (!place || !dirAccess) throw new Error(`${OPTION_RUN_POLICY} requires place and dirAccess`);
			policyConfig = parseRunPolicyArgs(place, dirAccess);
		} else if (cur === OPTION_STATEMENT || cur?.startsWith(OPTION_STATEMENT + "=")) {
			const statement = cur.includes("=") ? cur.slice(OPTION_STATEMENT.length + 1) : args.shift();
			if (!statement) throw new Error(`${OPTION_STATEMENT} requires a statement`);
			statements.push(statement);
		} else if (cur === OPTION_DRY_RUN) {
			dryRun = true;
		} else if (cur === OPTION_ONCE) {
			once = true;
		} else if (cur === OPTION_LIST) {
			list = true;
		} else if (cur === "--stdio" || cur === "--node-ipc" || cur?.startsWith("--socket=")) {
			// Ignores the LSP transport arguments that vscode-languageclient adds.
		} else {
			params.push(cur);
		}
	}
	return { params, configLoc, cwd, showHelp, showSteppers, envExample: printsEnv, withSteppers, policyConfig, dryRun, once, list, statements };
}
