/**
 * A command line of the cli as a run reads it before its features run: its options and words, the config and directory it names, and
 * what it reads from that directory. The launcher of a run, the process that runs its features and a supervisor that starts it read
 * each alike, so a supervisor determines as the launcher does whether a run given --once starts.
 */
import { verifiedWithEvidence, type TEvidencePorts } from "./group-evidence.js";
import path from "node:path";
import { parseEnv } from "node:util";
import { namesPackage, type TSpecl } from "@haibun/core/lib/actuality.js";
import type { TBase, TBaseOptions, TProtoOptions } from "@haibun/core/lib/world.js";
import { BASE_PREFIX, DOTENV, READS_HOSTS, STAY, STAY_ALWAYS } from "@haibun/core/lib/domains/protocol.js";
import { basesFrom, createSteppers, optionsByName } from "@haibun/core/lib/domains/util.js";
import { OPTION_RUN_POLICY, OPTION_DRY_RUN, parseRunPolicyArgs, parseRunPolicyOption, type TRunPolicyConfig } from "@haibun/core/run-policy/domains/run-policy.js";
import { loadAndValidateRunPolicy } from "@haibun/core/run-policy/pipelines/policy-file.js";
import { baseOptionsByName, processBaseEnvToOptionsAndErrors, statedHosts } from "@haibun/core/lib/domains/base-options.js";
import { OPTION_LIST } from "../domains/suite.js";
import type { TCliPorts, TConfigFiles } from "../ports.js";
import type { TRootHashes } from "@haibun/core/lib/adapters/dependency-state.js";
import { planOf } from "./plan-features.js";
import { ConfigReader, readsDotenv, statedBases } from "./specl.js";
import { externalDirectoriesOf } from "../domains/external-directories.js";
import { obscuredSetting } from "@haibun/core/lib/steps/derivations/setting-secrets.js";
import { dotenvAddresses } from "../derivations/dotenv-addresses.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";

export const OPTION_CONFIG = "--config";
export const OPTION_CWD = "--cwd";
export const OPTION_HELP = "--help";
/** Prints the variables that set a config's options as an env file a deployment copies. */
export const OPTION_ENV_EXAMPLE = "--env-example";
export const OPTION_HELP_SHORT = "-h";
export const OPTION_SHOW_STEPPERS = "--show-steppers";
export const OPTION_WITH_STEPPERS = "--with-steppers";
/** Gives a statement on the command line. Each statement becomes one line of a feature. The option can be repeated.
 *  Statements run after any filtered features, or alone against the base's backgrounds. */
export const OPTION_STATEMENT = "--statement";
/** The message for a statement option given without its value. */
export const optionNeedsStatementRefusal = (option: string): string => `${option} requires a statement`;
/** Skips a group whose last run under the same conditions passed where every dependency holds the digest it held then. A run
 *  of features records its outcome with those digests whether or not this option is given. The CLI reads that record when
 *  this option or HAIBUN_ONCE is given. */
export const OPTION_ONCE = "--once";
/** The word that ends a command line's options, after which each word is a base or a filter, whatever it starts with. */
export const OPTIONS_END = "--";

/** The variable by which a launcher, or the supervisor that starts it, names the file of the verification it hands the process it starts. That process takes it out of its
 *  shell's environment before it reads its options, so an instance it launches doesn't read it. */
export const VERIFICATION_HANDOFF = "HAIBUN_VERIFICATION_HANDOFF";
/** The variable by which a launcher names the file where the process it starts first writes the process grants a run's features need,
 *  in place of running them. That process takes it out of its shell's environment, so an instance it launches doesn't read it. */
export const GRANTS_REPORT = "HAIBUN_GRANTS_REPORT";

/** The ports a command line is read through: the file system that holds its configs, the steppers it loads, and its group's evidence. */
type TCommandPorts = Pick<TCliPorts, "steppers"> & TEvidencePorts;

/** The variable that states the hosts of one deployment. */
const HOSTS = `${BASE_PREFIX}${READS_HOSTS}`;

/** One config read for actuality in one directory: the environment it gives its steppers and the policy it takes. */
export class RunConfig {
	constructor(
		private readonly fs: TConfigFiles,
		readonly specl: TSpecl,
		readonly runDir: string,
	) {}

	/** Returns the environment of a run of `specl` in the directory `runDir`: a copy of the shell's, so a subprocess doesn't receive what the config
	 *  states, with each variable of the config's .env file and env that the shell leaves unstated; `environment`, each variable those state, at the value its
	 *  features read, which a read of its backgrounds' lines loads them with; the addresses that its record leaves out, those of the .env file and the hosts READS_HOSTS states; and the options it states. */
	environment(shell: NodeJS.ProcessEnv) {
		const { env, environment, dotenv } = this.variables(shell);
		return { env, environment, addresses: dotenvAddresses({ ...dotenv, [HOSTS]: env[HOSTS] }), stated: processBaseEnvToOptionsAndErrors(env, this.specl) };
	}

	/** Returns the environment of a run as `environment` does, before its options are read, and what its config's .env file states. */
	private variables(shell: NodeJS.ProcessEnv) {
		const { fs, specl, runDir } = this;
		const env: NodeJS.ProcessEnv = { ...shell };
		const environment: Record<string, string> = {};
		const states = (configured: Readonly<Record<string, string | undefined>>) => {
			for (const [name, value] of Object.entries(configured)) {
				env[name] ??= value;
				const read = env[name];
				if (read !== undefined) environment[name] = read;
			}
		};
		const at = path.join(runDir, DOTENV);
		const dotenv = readsDotenv(specl) && fs.existsSync(at) ? parseEnv(String(fs.readFileSync(at))) : {};
		states(dotenv);
		if (specl.env !== undefined) states(specl.env);
		return { env, environment, dotenv };
	}

	/** Returns the hosts a run started from the environment `shell` reaches: those its config names, and those its READS_HOSTS option states.
	 *  Throws where an entry isn't a host. A listing reads the hosts too, so this reads that option alone. */
	readsHosts(shell: NodeJS.ProcessEnv): string[] {
		return [...new Set([...(this.specl.readsHosts ?? []), ...statedHosts(this.variables(shell).env, this.specl)])];
	}

	/** Returns the policy a run takes, from --run-policy or the RUN_POLICY option, and gives the features the parameters its config
	 *  states for the policy's place. The config's `runPolicy` names the policy's schema by its path or by a package's export. Throws where
	 *  a run has a policy and its config doesn't name a schema, or where the policy doesn't satisfy the schema. */
	policy(cliPolicyConfig: TRunPolicyConfig | undefined, protoOptions: TProtoOptions): TRunPolicyConfig | undefined {
		const { fs, specl, runDir } = this;
		let policyConfig = cliPolicyConfig;
		const stated = protoOptions.options.RUN_POLICY;
		if (!policyConfig && stated !== undefined) policyConfig = parseRunPolicyOption(stated);
		if (policyConfig) {
			if (!specl.runPolicy) {
				throw new Error(`a run policy needs a "runPolicy" entry in the config that ${NAMES_POLICY_SCHEMA}. Add it, or run without ${OPTION_RUN_POLICY} and RUN_POLICY`);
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
}

/** A command line as the cli reads it, with the config it names and the directory where its features run. */
export type TParsed = ReturnType<typeof processArgs>;
/** A command line's words and options, the config it names directly, if it does, the directory its features run in, and its config's bases. */
export type TCommandLine = { parsed: TParsed; configBases: string[]; direct: string | undefined; first: string | undefined; runDir: string };
export type TRunCommand = TCommandLine & { config: RunConfig };

/** Returns the command line `args` given in `started`: its first word names a config, which runs from its own directory, or, after
 *  `--config`, the bases a run reads with that config, from the directory --cwd names or `started`. Throws where an option lacks its value. */
export function commandOf(args: readonly string[], started: string, fs: TConfigFiles): TCommandLine {
	const parsed = processArgs([...args]);
	const first = parsed.params[0]?.replace(/\/$/, "");
	const direct = parsed.configLoc === undefined && first !== undefined ? new ConfigReader(fs).named(first) : undefined;
	// The directory a run reads as its working directory: its config's, for a config named directly, or the one --cwd names. The
	// process that runs the features starts there, so a run doesn't change the directory of a process that steps share (review C18).
	const runDir = direct !== undefined ? path.resolve(path.dirname(direct)) : parsed.cwd !== undefined ? path.resolve(parsed.cwd) : started;
	const configBases = direct !== undefined ? [path.resolve(direct)] : (parsed.configLoc ? [parsed.configLoc] : basesFrom(first)).map((base) => inRunDir(base, runDir, fs));
	return { parsed, configBases, direct, first, runDir };
}

/** Returns the command line `args` given in `started` with the config it reads. Throws where an option lacks its value or the config doesn't read. */
export function runCommandOf(args: readonly string[], started: string, fs: TConfigFiles): TRunCommand {
	const line = commandOf(args, started, fs);
	return { ...line, config: new RunConfig(fs, new ConfigReader(fs).ofBases(line.configBases), line.runDir) };
}

/** What the refusal of a run policy whose config names no schema states the config's `runPolicy` entry does. */
export const NAMES_POLICY_SCHEMA = "names the policy's schema";

/** What a run reads before its features run, from its directory `runDir`: its bases and filter, its environment and
 *  options (`RunConfig.environment`), its run policy, and the input of its verification,
 *  which a run of statements and a rehearsal leave undefined, as `runsRegardless` states, and the input a rehearsal given --once plans against. The launcher and the process it starts read it
 *  alike. `withInput` false leaves the input undefined, as for a process whose launcher handed over what the input reads, so it doesn't load
 *  the steppers to find the directories they keep. Throws where an option or its run policy doesn't read. */
export async function runStartOf(r: TRunCommand, shell: NodeJS.ProcessEnv, ports: Pick<TCliPorts, "fs" | "steppers">, withInput = true) {
	const { parsed, config, configBases, direct, first, runDir } = r;
	const { specl } = config;
	const reader = new ConfigReader(ports.fs);
	const bases = direct === undefined ? runBases(first, ports.fs, runDir) : reader.locate(statedBases(specl), runDir);
	const filter = direct === undefined || parsed.params[1] !== undefined ? parsed.params[1] : specl.filter?.join(",");
	const { env, environment, addresses, stated } = config.environment(shell);
	const policyConfig = config.policy(parsed.policyConfig, stated);
	const featureFilter = filter ? filter.split(",") : undefined;
	const declared = { ...baseOptionsByName(), ...(withInput ? optionsByName(createSteppers(await ports.steppers([...specl.steppers, ...parsed.withSteppers]))) : {}) };
	const input =
		withInput && parsed.statements.length === 0
			? {
					configPath: reader.fileFrom(configBases),
					specl,
					bases,
					cwd: runDir,
					filter: featureFilter === undefined ? [] : featureFilter,
					options: stated.options,
					// The ports a run opens don't change what it runs or reports, so its record is the one a run without the offset reads.
					moduleOptions: stated.moduleOptions,
					environment,
					policy: policyConfig,
					withSteppers: parsed.withSteppers,
					externalDirectories: externalDirectoriesOf(stated.moduleOptions, declared),
					settingText: (name: string, value: string) => obscuredSetting(declared, name, value),
				}
			: undefined;
	// A run of features reads its record to record what it runs. A rehearsal given --once reads it only to list its plan, and writes nothing.
	const verificationInput = parsed.dryRun ? undefined : input;
	const rehearsalInput = parsed.dryRun && runsOnce(parsed, stated.options) ? input : undefined;
	return { bases, featureFilter, env, addresses, stated, policyConfig, verificationInput, rehearsalInput };
}
export type TRunStart = Awaited<ReturnType<typeof runStartOf>>;
export type TVerificationInput = NonNullable<TRunStart["verificationInput"]>;
export type TVerified = Awaited<ReturnType<typeof verifiedWithEvidence>>;

/** The plan of a run given --once: its verification's evidence where it reads its record, with why it runs regardless otherwise. */
export function onceOf(parsed: TParsed, start: TRunStart, verification: TVerified, ports: TCommandPorts) {
	if (!runsOnce(parsed, start.stated.options)) return { evidence: undefined, regardless: undefined, planning: undefined };
	const regardless = runsRegardless(parsed, start.stated.options, verification !== undefined);
	const planning = regardless === undefined ? verification : undefined;
	return { evidence: planning === undefined ? undefined : ports.actualities.evidenceAgainst(planning), regardless, planning };
}

/** Returns the verification a run given --once plans against: its own, or else its rehearsal's, which a process reads and doesn't record. */
export async function plannedAgainst(start: TRunStart, verification: TVerified, ports: TEvidencePorts, hashed?: TRootHashes): Promise<TVerified> {
	return verification ?? (start.rehearsalInput === undefined ? undefined : await verifiedWithEvidence(ports, true, start.rehearsalInput, hashed));
}

/** Returns the exit status of a run given --once whose features each hold as they were when they last ran, which it reports in place of
 *  running them, or undefined where a feature runs again. */
export function heldStatus({ evidence, planning }: ReturnType<typeof onceOf>, bases: TBase, ports: TCommandPorts): number | undefined {
	return planning !== undefined && evidence !== undefined && planOf(evidence).length === 0 ? verified(bases, ports.actualities.lastResultsAgainst(planning)) : undefined;
}

/** What a launcher reads once and the processes it starts don't read again: the verification a process above it handed over, which a
 *  launcher uses in place of reading the dependencies, and the files of the roots a caller has hashed, which a caller that reads many groups shares. */
export type TLaunchShare = { handed?: TVerified; hashed?: TRootHashes };

/** Returns what a run of `r` reads before its process starts, as its launcher reads it with the environment `shell`: its start, its
 *  verification, the verification it plans against, which is a rehearsal's where it rehearses, and, where --once finds each of its features current, the exit status of its report.
 *  Where `share` holds a verification handed over, it is the verification in place of one read from the dependencies. Throws where an option or its run policy doesn't read. */
export async function launchReadOf(r: TRunCommand, shell: NodeJS.ProcessEnv, ports: TCommandPorts, { handed, hashed }: TLaunchShare = {}) {
	const start = await runStartOf(r, shell, ports);
	const rehearsing = r.parsed.dryRun;
	const verification = rehearsing
		? undefined
		: (handed ?? (start.verificationInput === undefined ? undefined : await verifiedWithEvidence(ports, false, start.verificationInput, hashed)));
	const planning = await plannedAgainst(start, rehearsing ? handed : verification, ports, hashed);
	return { start, verification, planning, held: heldStatus(onceOf(r.parsed, start, planning, ports), start.bases, ports) };
}

/** Reports the recorded pass with each feature's last result and returns the exit status 0, for a group whose dependencies haven't
 *  changed since it passed. */
function verified(bases: TBase, results: ReturnType<TCliPorts["actualities"]["lastResultsAgainst"]>): number {
	for (const { path: featurePath, steps, tookMs } of results) console.info(`  ${SYMBOLS.passed.glyph} ${featurePath} (${steps} steps, ${(tookMs / 1000).toFixed(1)} s)`);
	console.info(
		`\n${SYMBOLS.passed.glyph} ${bases.join(",")} passed${results.length > 0 ? ` (${results.length} features)` : ""}, and its dependencies haven't changed since then, so it did not run. Run without ${OPTION_ONCE} to run it anyway.\n`,
	);
	return 0;
}

/** Returns the bases a command line names, comma-separated: each a directory by its path, or by a package's export, such as
 *  `@haibun/shu/waypoints`, which is found from the working directory as Node finds a package. */
export const runBases = (named: string | undefined, fs: TConfigFiles, from: string): TBase => new ConfigReader(fs).locate(basesFrom(named?.replace(/\/$/, "")), from);

/** A base a command names, read from `runDir`: a package's export found from there, and a path joined to it. */
const inRunDir = (base: string, runDir: string, fs: TConfigFiles): string =>
	namesPackage(base) ? fs.packageLocation(base, runDir) : path.isAbsolute(base) ? base : path.join(runDir, base);

/** The reason a run of statements doesn't skip its features by a recorded pass. */
export const STATEMENTS_NOT_RECORDED = "a pass isn't recorded for a run of statements";
/** The reason a run that stays after its features end doesn't skip them by a recorded pass. */
export const STAYING_RUN_NOT_RECORDED = "this actuality stays up after its features end to serve what they start, which a recorded pass can't replace";
/** The reason a run doesn't skip its features by a recorded pass where git doesn't track a directory they depend on, or the host has no checkout or no git. */
export const UNTRACKED_DIRECTORY_NOT_RECORDED = "a pass isn't recorded for features that depend on a directory git doesn't track, or on a host without a git checkout or git";

/** Returns why a run given --once runs without reading the record of its group's last run, or undefined where a recorded pass
 *  skips it. A run of statements and a run of features whose dependencies can't be read don't record a pass. A rehearsal reads
 *  the record and lists the plan it reads, and doesn't write one. A run
 *  that stays after its features end, such as a launched instance or a service, serves what they start, which a pass doesn't. */
export function runsRegardless(parsed: { statements: readonly string[] }, options: TBaseOptions, verified: boolean): string | undefined {
	if (parsed.statements.length > 0) return STATEMENTS_NOT_RECORDED;
	if (options[STAY] === STAY_ALWAYS) return STAYING_RUN_NOT_RECORDED;
	return verified ? undefined : UNTRACKED_DIRECTORY_NOT_RECORDED;
}

/** Returns whether a run's process writes its repository's store of records: a direct run of features that isn't a rehearsal. A run
 *  that is `supervised` writes its events to its supervisor, which writes them to the store, and a rehearsal writes nothing. */
export const writesRecords = (parsed: { dryRun: boolean }, direct: string | undefined, supervised: boolean): boolean => direct !== undefined && !supervised && !parsed.dryRun;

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

		if (cur === OPTIONS_END) {
			params.push(...args.splice(0));
		} else if (cur === OPTION_CONFIG || cur === "-c") {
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
			if (cur.includes("=")) {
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
			if (!statement) throw new Error(optionNeedsStatementRefusal(OPTION_STATEMENT));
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
	// `--list` of a config rehearses it given --once: it lists each feature with why it runs or that it holds as it was, and runs none.
	return { params, configLoc, cwd, showHelp, showSteppers, envExample: printsEnv, withSteppers, policyConfig, dryRun: dryRun || list, once: once || list, list, statements };
}
