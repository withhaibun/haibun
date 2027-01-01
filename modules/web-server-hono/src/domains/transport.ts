/**
 * The transports of a server: the event stream and the `/rpc` calls it carries, and a stepper that serves actuality's steps
 * another way, such as MCP. Other packages read the event stream through this module, as
 * `@haibun/web-server-hono/sse-transport.js`.
 */
import type { StepRegistry } from "@haibun/core/lib/step-registry.js";
import type { THaibunEvent } from "@haibun/core/lib/domains/protocol.js";
import type { TRpcRefusal } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import type { TAudienceScope } from "@haibun/core/lib/domains/authority-types.js";
import { segmentText } from "@haibun/core/lib/domains/web-address.js";
import type { TAuthorizedRequest, TRoutePurpose } from "../ports.js";

/** The runtime key that holds the event stream of the feature in progress. */
export const TRANSPORT = "transport";

/** Handles one `/rpc` call: its result, or undefined where this handler doesn't serve the call's method. `audience` is the audience a
 *  scoped path's calls read within, where the call arrived under one. */
export type TMessageHandler = (data: unknown, request: TAuthorizedRequest | undefined, audience?: string) => unknown;

/** A server's event stream, and the `/rpc` calls it carries to each handler. */
export interface ITransport {
	sendEvent(event: THaibunEvent): void;
	onMessage(handler: TMessageHandler): void;
	/** Serves the `/rpc` calls under `path`, such as a group's actor URI, so a capability over that path reaches its calls alone, each
	 *  first held to the scope's guard, which refuses a call such as one whose parameter names another resource than its path, and each
	 *  reading within the audience the path names, so its confidential reads reach that audience's records alone. */
	scopedCalls(path: string, purpose: TRoutePurpose, scope: TCallScope): void;
}

/** A call under a scoped path, as its guard reads it: the method, its arguments, and the path's parameters. */
export type TScopedCall = { method: string; params: Record<string, unknown>; path: Record<string, string> };

/** Returns the refusal of a call a scoped path doesn't serve, with the remedy a caller can act on, or undefined where it serves it. */
export type TCallGuard = (call: TScopedCall) => Promise<TRpcRefusal | undefined>;

/** The scope of a path's calls: the guard each call is held to, and the audience the path's parameters name, such as a group's actor
 *  URI, whose confidential records alone the calls read. */
export type TCallScope = { guard: TCallGuard; audience: (path: Record<string, string>) => string };

/** The marker of a route segment that names a parameter, as in `/actors/:identifier`. */
const ROUTE_PARAMETER = ":";

/** Returns the parameters that `route` reads from `pathname`, or undefined where `pathname` isn't a path of `route`. */
export function routeParameters(route: string, pathname: string): Record<string, string> | undefined {
	const routeParts = route.split("/");
	const pathParts = pathname.split("/");
	if (routeParts.length !== pathParts.length) return undefined;
	const parameters: Record<string, string> = {};
	for (const [index, part] of routeParts.entries()) {
		const given = pathParts[index];
		if (given === undefined) return undefined;
		if (!part.startsWith(ROUTE_PARAMETER)) {
			if (part !== given) return undefined;
			continue;
		}
		const text = segmentText(given);
		if (text === undefined) return undefined;
		parameters[part.slice(ROUTE_PARAMETER.length)] = text;
	}
	return parameters;
}

/** Returns the audience scope of the scoped path `route`: a capability target is that audience where it is a path of `route` and
 *  `audience` names it as the audience of that path. */
export const audienceScopeOf =
	(route: string, audience: TCallScope["audience"]): TAudienceScope =>
	(target) => {
		const parameters = routeParameters(route, new URL(target).pathname);
		return parameters !== undefined && audience(parameters) === target ? target : undefined;
	};

/**
 * A stepper that serves actuality's steps through a transport of its own. The Executor attaches each one to actuality's
 * registry before the first feature starts, and a web server that closes detaches it.
 */
export interface IStepTransport {
	readonly name: string;
	attach(registry: StepRegistry): void;
	detach(): void;
}
