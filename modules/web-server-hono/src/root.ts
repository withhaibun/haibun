/**
 * The composition root of the web server: the Hono server each feature serves through, the runtime that holds it, the
 * ports this process listens on, and what the server reaches outside the process.
 */
import { heldAuthority } from "@haibun/core/lib/domains/session-authority.js";
import type { TWorld, TRuntime } from "@haibun/core/lib/world.js";
import type { TActionResult } from "@haibun/core/lib/domains/protocol.js";
import { WEBSERVER } from "./domains/web-server.js";
import { sendsDrop } from "./adapters/cache-drops.js";
import type { IWebServer, TRouteCalls, TSharedCaches } from "./ports.js";
import { hostFilesOf } from "@haibun/core/lib/steps/domains/host-files.js";
import { ServerHono } from "./adapters/server-hono.js";
import { currentVersion } from "@haibun/core/lib/adapters/current-version.js";
import { unsignedRequest, signInRequired } from "./adapters/auth.js";
import { stopProcessAfter } from "./adapters/process.js";
import type { TServing } from "./pipelines/server-settings.js";
import { startRecordingRelay, type TRecordingRelay } from "./adapters/recording-relay.js";

/** The version an endpoint serves: haibun's, at which its modules release together. */
export const servedVersion = currentVersion;

/** A server of this instance: it serves its store at the origins the settings name, and admits whom they name. A route
 *  that serves its reader's own reads runs in the call `proved` or `called` returns for the request, and `largeBody` refuses a large body its sender doesn't prove. */
export function newServer(world: TWorld, serving: TServing, requests: Pick<TRouteCalls, "proved" | "called" | "largeBody">, caches: TSharedCaches): IWebServer {
	const component = (name: string) => heldAuthority(world.runtime, `a route of ${name}`).componentCall(name, undefined);
	return new ServerHono(
		world.eventLogger,
		() => world.shared.getStore(),
		world.clock,
		serving,
		{ component, ...requests },
		(folder) => hostFilesOf(world).within(folder),
		caches,
	);
}

/** Holds the feature's server in the runtime, where other steppers read it under WEBSERVER. */
export function holdServer(runtime: TRuntime, server: IWebServer): void {
	runtime[WEBSERVER] = server;
}

/** The feature's server, which the web server's stepper holds in the runtime. Throws for `stepper`, naming the stepper
 *  that serves it, where the runtime doesn't hold one. */
export function heldServer(runtime: TRuntime, stepper: string): IWebServer {
	const server = runtime[WEBSERVER] as IWebServer | undefined;
	if (server === undefined) throw new Error(`${stepper}: no web server is available. Add the WebServerStepper to the configuration before ${stepper}.`);
	return server;
}

/** Asks a shared cache the deployment names to drop what it holds of the groups a field lists. */
export { sendsDrop };

/** The ports this process listens on, each with why. */
export const listeningPorts = (): ReadonlyMap<number, string> => ServerHono.listeningPorts;

/** Checks that `address` requires a visitor to sign in, from the address's own response. */
export const asksToSignIn = (address: string): Promise<TActionResult> => signInRequired(address, unsignedRequest);

/** Ends this process once the response to the step that ends it is sent. */
export const stopProcess = (): void => stopProcessAfter();

/** Starts a recording relay on `port` that forwards each request to the origin `target`, and holds each exchange for a feature to read. */
export const relayInFrontOf = (port: number, target: string): Promise<TRecordingRelay> => startRecordingRelay(port, target);
export type { TRecordingRelay };
