/**
 * The conditions a supervisor's run starts under: the outcome its actualities file records against its present dependencies, and the
 * sign-in its web server requires, read as the run reads it, from its directory's configuration and the environment, with the .env files
 * of its starting directory and of its configuration where the configuration states `dotenv`.
 */
import { BASIC_AUTH_OPTION, basicAuthUsers, type TBasicAuthUser } from "@haibun/core/lib/domains/basic-auth.js";
import { processBaseEnvToOptionsAndErrors } from "../domains/base-options.js";
import type { TGroupEnded } from "../adapters/actualities.js";
import type { TSupervisorPorts } from "../ports.js";
import { outcomeOf } from "./plan-features.js";
import type { TVerified } from "./run-command.js";
import { configFileFrom, dotenvOf, getConfigFromBase } from "./specl.js";

/** Returns the first user that the BASIC_AUTH option lists for the web server of a run of `bases`, or undefined when the option is unset.
 *  It reads the option as a run does: from `env`, the .env files of `cwd` and of the config, and the config. A variable `env` states holds
 *  over the same name in a .env file, and the config's `env` over both. */
export function signInOf(ports: TSupervisorPorts, bases: string[], cwd: string, env: NodeJS.ProcessEnv): TBasicAuthUser | undefined {
	const specl = getConfigFromBase(bases, ports.fs);
	const dotenvVars = dotenvOf(specl, cwd, configFileFrom(bases, ports.fs), ports.fs);
	const listed = processBaseEnvToOptionsAndErrors({ ...dotenvVars, ...env }, specl, dotenvVars).moduleOptions[BASIC_AUTH_OPTION];
	return listed ? basicAuthUsers(String(listed))[0] : undefined;
}

/** Returns the outcome a run's actuality recorded against the present dependencies `verification` read, or undefined where its features
 *  haven't run against that state. startRun refuses a run that would repeat that outcome. */
export function recordedOutcome({ actualities }: TSupervisorPorts, verification: TVerified): TGroupEnded | undefined {
	const evidence = verification === undefined ? undefined : actualities.evidenceAgainst(verification);
	return evidence === undefined ? undefined : outcomeOf(evidence);
}
