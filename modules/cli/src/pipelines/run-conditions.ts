/**
 * The conditions a supervisor's run starts under: the outcome its repository's store records against its present dependencies, and the
 * sign-in its web server requires, read as the run reads it, from its directory's configuration and the environment, with the .env file
 * of its starting directory where the configuration states `dotenv`.
 */
import path from "node:path";
import { parseEnv } from "node:util";
import { BASIC_AUTH_OPTION, basicAuthUsers, type TBasicAuthUser } from "@haibun/core/lib/domains/basic-auth.js";
import { processBaseEnvToOptionsAndErrors } from "../domains/base-options.js";
import type { TSpecl } from "@haibun/core/lib/actuality.js";
import type { TGroupEnded } from "../adapters/actualities.js";
import type { TSupervisorPorts } from "../ports.js";
import { outcomeOf } from "./plan-features.js";
import type { TVerified } from "./run-command.js";
import { DOTENV, getConfigFromBase, readsDotenv } from "./specl.js";

/** Returns the environment of a run of `specl` started in `cwd`. A variable in `env` takes precedence over the same name in the
 *  .env file in `cwd`, which is read only where `specl` states `dotenv`. A run reads its own .env file the same way. */
function environmentIn({ fs }: TSupervisorPorts, cwd: string, env: NodeJS.ProcessEnv, specl: TSpecl): NodeJS.ProcessEnv {
	const dotenv = path.join(cwd, DOTENV);
	if (!readsDotenv(specl) || !fs.existsSync(dotenv)) return env;
	return { ...parseEnv(String(fs.readFileSync(dotenv, "utf-8"))), ...env };
}

/** Returns the first user that the BASIC_AUTH option lists for the web server of a run of `bases`, or undefined when the option is unset.
 *  It reads the option as a run does: from `env`, the .env file in `cwd`, and the config. */
export function signInOf(ports: TSupervisorPorts, bases: string[], cwd: string, env: NodeJS.ProcessEnv): TBasicAuthUser | undefined {
	const specl = getConfigFromBase(bases, ports.fs);
	const listed = processBaseEnvToOptionsAndErrors(environmentIn(ports, cwd, env, specl), specl).moduleOptions[BASIC_AUTH_OPTION];
	return listed ? basicAuthUsers(String(listed))[0] : undefined;
}

/** Returns the outcome a run's actuality recorded against the present dependencies `verification` read, or undefined where its features
 *  haven't run against that state. startRun refuses a run that would repeat that outcome. */
export function recordedOutcome({ actualities }: TSupervisorPorts, verification: TVerified): TGroupEnded | undefined {
	const evidence = verification === undefined ? undefined : actualities.evidenceAgainst(verification);
	return evidence === undefined ? undefined : outcomeOf(evidence);
}
