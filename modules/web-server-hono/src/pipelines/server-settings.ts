/**
 * The settings of an instance's web server, read from its stepper's options: the port and interface it listens on, the
 * origins it is reached at, the people its routes admit by HTTP
 * basic auth, the secret a trusted proxy attests a request's original address with, and whether each feature's server
 * serves RPC.
 */
import type WebServerStepper from "../web-server-stepper.js";
import type { TProtoOptions } from "@haibun/core/lib/world.js";
import { getStepperOption } from "@haibun/core/lib/domains/util.js";
import { basicAuthUsers, type TBasicAuthUser } from "@haibun/core/lib/domains/basic-auth.js";
import { isDev } from "@haibun/core/lib/domains/dev-mode.js";
import { ORIGINS_REQUIRED, statedOrigins, statedPageOrigins, statedPort, WEB_SERVER_STEPPER } from "../domains/web-server.js";

/** What a server serves: the origins through which it is reached, the other origins its pages may read from, what every caller may do without a delegation, a signal
 * that aborts once that is withdrawn, the callers its routes admit, and the shared secret verifying a trusted proxy's original-address header, or undefined when unset. */
export type TServing = {
	readonly origins: readonly string[];
	readonly pageOrigins: readonly string[];
	readonly allowedWithoutDelegation: readonly string[];
	readonly withdrawn: AbortSignal;
	readonly admitted: readonly TBasicAuthUser[];
	readonly originalUrlSecret: string | undefined;
};

/** Where a server listens, what it serves, and whether it serves RPC. */
type TServerSettings = { port: number; hostname: string; serving: Omit<TServing, "allowedWithoutDelegation" | "withdrawn">; rpc: boolean };

/** The settings a web server's stepper states in the options of `world`. Throws where its PORT isn't a positive whole number, and where
 *  it runs in production without naming its origins. */
export function serverSettings(stepper: WebServerStepper, world: TProtoOptions): TServerSettings {
	const { moduleOptions } = world;
	const port = statedPort(moduleOptions);
	const hostname = getStepperOption(stepper, "INTERFACE", world);
	const origins = statedOrigins(moduleOptions);
	if (origins.length === 0 && !isDev()) throw new Error(`${WEB_SERVER_STEPPER}: ${ORIGINS_REQUIRED}`);
	const originalUrlSecret = getStepperOption(stepper, "ORIGINAL_URL_SECRET", world);
	const basicAuth = getStepperOption(stepper, "BASIC_AUTH", world);
	const admitted = basicAuth === undefined ? [] : basicAuthUsers(basicAuth);
	return {
		port,
		hostname,
		serving: { origins, pageOrigins: statedPageOrigins(moduleOptions), admitted, originalUrlSecret },
		rpc: getStepperOption(stepper, "RPC", world) === "true",
	};
}
