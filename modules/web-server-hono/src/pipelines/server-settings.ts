/**
 * The settings of an instance's web server, read from its stepper's options: the port and interface it listens on, the
 * origins it is reached at, the actions every caller may take without a delegation, the people its routes admit by HTTP
 * basic auth, the secret a trusted proxy attests a request's original address with, and whether each feature's server
 * serves RPC.
 */
import type WebServerStepper from "../web-server-stepper.js";
import type { TModuleOptions } from "@haibun/core/lib/world.js";
import { getStepperOption } from "@haibun/core/lib/domains/util.js";
import { actionList, EVERY_ACTION, readCeilingOf } from "@haibun/core/lib/domains/actions.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { basicAuthUsers, type TBasicAuthUser } from "@haibun/core/lib/domains/basic-auth.js";
import { isDev } from "@haibun/core/lib/domains/dev-mode.js";
import { isLoopback, ORIGINS_REQUIRED, originList, WEB_SERVER_STEPPER } from "../domains/web-server.js";

/** The refusal for a server that allows a wildcard or a read wider than public to every caller, while other hosts can reach it without basic auth. */
export const widenedWithoutAuthRefusal = (hostname: string): string =>
	`${WEB_SERVER_STEPPER}: ALLOW_WITHOUT_DELEGATION allows a wildcard action or a read wider than ${Access.public} to every caller, and the server listens on INTERFACE ${hostname}, which other hosts can reach, without BASIC_AUTH. List only specific actions with reads no wider than ${Access.public}, set BASIC_AUTH, or listen on 127.0.0.1.`;

/** What a server serves: the origins through which it is reached, what every caller may do without a delegation, the callers
 * its routes admit, and the shared secret verifying a trusted proxy's original-address header, or undefined when unset. */
export type TServing = { origins: string[]; allowedWithoutDelegation: string[]; admitted: TBasicAuthUser[]; originalUrlSecret: string | undefined };

/** Where a server listens, what it serves, and whether it serves RPC. */
type TServerSettings = { port: number; hostname: string; serving: TServing; rpc: boolean };

/** The settings a web server's stepper states in `moduleOptions`. Throws where its PORT isn't a positive whole number, where
 *  it runs in production without naming its origins, and where it would give a wildcard's actions or a read wider than public to other hosts that don't sign in. */
export function serverSettings(stepper: WebServerStepper, moduleOptions: TModuleOptions): TServerSettings {
	const portOption = getStepperOption(stepper, "PORT", moduleOptions);
	const port = Number(portOption);
	if (!Number.isInteger(port) || port <= 0) throw new Error(`${WEB_SERVER_STEPPER}: PORT option "${portOption}" must be a positive integer`);
	const hostname = getStepperOption(stepper, "INTERFACE", moduleOptions);
	const originsOption = getStepperOption(stepper, "ORIGINS", moduleOptions);
	const origins = originsOption === undefined ? [] : originList(originsOption, port);
	if (origins.length === 0 && !isDev()) throw new Error(`${WEB_SERVER_STEPPER}: ${ORIGINS_REQUIRED}`);
	const allowedWithoutDelegation = actionList(getStepperOption(stepper, "ALLOW_WITHOUT_DELEGATION", moduleOptions));
	const originalUrlSecret = getStepperOption(stepper, "ORIGINAL_URL_SECRET", moduleOptions);
	const basicAuth = getStepperOption(stepper, "BASIC_AUTH", moduleOptions);
	const admitted = basicAuth === undefined ? [] : basicAuthUsers(basicAuth);
	// A wildcard entry allows every action its prefix names, and a read wider than public reads opened or private records. Either,
	// allowed to every caller of a server that other hosts reach without signing in, gives those actions or records to the network.
	const ceiling = readCeilingOf(allowedWithoutDelegation);
	const widens = allowedWithoutDelegation.some((action) => action.endsWith(EVERY_ACTION)) || (ceiling !== undefined && ceiling !== Access.public);
	if (widens && !isLoopback(hostname) && admitted.length === 0) throw new Error(widenedWithoutAuthRefusal(hostname));
	return { port, hostname, serving: { origins, allowedWithoutDelegation, admitted, originalUrlSecret }, rpc: getStepperOption(stepper, "RPC", moduleOptions) === "true" };
}
