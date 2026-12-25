/**
 * The conditions a supervisor's run starts under: the outcome its repository's store records against its present dependencies, and its web
 * server's address and sign-in, read as the run reads them, from its directory's configuration and the environment, with the .env file
 * of its starting directory where the configuration states `dotenv`. A caveat of the call that starts it admits that address.
 */
import { BASIC_AUTH_OPTION, basicAuthUsers, type TBasicAuthUser } from "@haibun/core/lib/domains/basic-auth.js";
import { admitOpening } from "@haibun/core/lib/domains/capability-context.js";
import { CAVEATED_ACTION } from "@haibun/core/lib/domains/caveats.js";
import { LOOPBACK_INTERFACE } from "@haibun/core/lib/domains/local-origin.js";
import type { TGroupEnded } from "../adapters/actualities.js";
import type { TSupervisorPorts } from "../ports.js";
import { INSTANCE_INTERFACE_ENV, INSTANCE_PORT_ENV } from "../domains/run.js";
import { outcomeOf } from "./plan-features.js";
import type { RunConfig, TVerified } from "./run-command.js";

/** The web server of a run: the interface and the port it listens on, and the first user its BASIC_AUTH option lists, where the option is set. */
export type TRunServer = { host: string; port: number; user: TBasicAuthUser | undefined };

// C-DECISION: a run whose options state no port has port 0 here, which a port caveat refuses, as a bind of any free port is refused: this process
// doesn't hold the steppers its child loads, so it doesn't read the port their web server listens on where none is stated.
/** Returns the web server of a run of `config` with the environment `env`, whose options are read as its own process reads them. */
export function serverOf(config: RunConfig, env: NodeJS.ProcessEnv): TRunServer {
	const { [INSTANCE_INTERFACE_ENV]: host, [INSTANCE_PORT_ENV]: port, [BASIC_AUTH_OPTION]: listed } = config.environment(env).stated.moduleOptions;
	return { host: host === undefined ? LOOPBACK_INTERFACE : host, port: port === undefined ? 0 : Number(port), user: listed ? basicAuthUsers(String(listed))[0] : undefined };
}

/** Refuses the start of `what`, a child of this process whose web server is `server`, where a caveat of the call in force doesn't admit its executable
 *  or the host and port it listens on. A start is admitted before its first effect: a probe of its port, the end of the instance it replaces, a write
 *  or the fork of its child. */
export const admitStart = (what: string, { host, port }: TRunServer): void => admitOpening({ action: CAVEATED_ACTION.spawn, what, executable: process.execPath, host, port });

/** Returns the outcome a run's actuality recorded against the present dependencies `verification` read, or undefined where its features
 *  haven't run against that state. startRun refuses a run that would repeat that outcome. */
export function recordedOutcome({ actualities }: TSupervisorPorts, verification: TVerified): TGroupEnded | undefined {
	const evidence = verification === undefined ? undefined : actualities.evidenceAgainst(verification);
	return evidence === undefined ? undefined : outcomeOf(evidence);
}
