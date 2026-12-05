/**
 * The gate that holds every connection this process opens (review C5, M4), and the one exit for a connection. Code in the zone
 * reaches another host only inside `egress(destination, act)`, and the gate admits a connection made inside that exit to its
 * destination's host and port alone. A library the zone runs that opens its own client is refused at its first request, before a
 * packet leaves.
 *
 * The gate holds at each layer a request can leave by, and reads the zone as each request is made, so a client captured before the
 * gate was installed is held to it too:
 * - each new TCP or TLS socket, through `net.Socket.prototype.connect`, which every client connects through;
 * - each request of Node's own `fetch`, and of Node's HTTP client through `http` and `https` `request` and `get`, which refuse at
 *   once where a refused socket would leave the request waiting, and which hold a request on a pooled connection too;
 * - each request of a dispatcher a caller states through `holdDispatch`, such as undici's, which holds its pooled connections.
 *
 * The zone is the asynchronous context, so it passes to each continuation of the code it runs. A connection a server accepts isn't
 * a connect, so serving is outside the gate. A DNS lookup isn't a connection either.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import * as z from "zod";
import {
	admits,
	connectedHost,
	connectionOf,
	DESTINATION_KIND,
	DestinationSchema,
	holdsItsContent,
	destinationText,
	HTTP_PORT,
	HTTPS_PORT,
	type TConnection,
	type TDestination,
} from "../domains/egress.js";
import { siblingModule } from "../workers/domains/worker-task.js";
import { EGRESS_BLOCK, REFUSAL_CAUSE } from "../domains/refusal.js";
import { CausedRefusal, REMEDY } from "../transport/domains/rpc-wire.js";

/** Where code runs: in the zone, and inside the exit for `destination` where it states one. */
type TZone = { destination?: TDestination };
const zone = new AsyncLocalStorage<TZone>();
/** The zone of code that runs outside any `withinEgressZone` or `egress` once the whole process is guarded. */
const WHOLE_PROCESS: TZone = {};
/** The mark of a process whose layers the gate holds, and the mark of one whose every connection the zone covers. A second load of
 *  this module reads both from the process, so it doesn't wrap a layer twice. */
const GATED = Symbol.for("haibun.egress-gate");
export const WHOLE_PROCESS_MARK = Symbol.for("haibun.egress-gate.whole-process");

/** The destination of a connection that doesn't state a host and port, as one to a socket file doesn't. */
const UNSTATED_DESTINATION = "a socket file";
/** The field a refused connection's opener corrects: the destination of the exit it opens the connection inside. */
const EXIT_DESTINATION = "destination";

/** A connection the zone's code opened outside an exit, or inside an exit for another destination. Its cause states the destination,
 *  which the exit doesn't list, and its message states the code that opened it, since that code is what changes. */
export class EgressRefused extends CausedRefusal {
	constructor(destination: string, detail: string) {
		// U-DECISION: the remedy names the exit's destination, since the opener opens the connection inside egress(destination, act).
		super({ cause: REFUSAL_CAUSE.egress, destination, block: EGRESS_BLOCK.unlisted }, { do: REMEDY.edit, field: EXIT_DESTINATION }, detail);
	}
}

const zoneNow = (): TZone | undefined => {
	const at = zone.getStore();
	if (at !== undefined) return at;
	return Reflect.get(globalThis, WHOLE_PROCESS_MARK) === true ? WHOLE_PROCESS : undefined;
};

/** Whether code runs in the zone, outside an exit. */
export const inEgressZone = (): boolean => {
	const at = zoneNow();
	return at !== undefined && at.destination === undefined;
};
/** Runs `act` in the zone, where a connection leaves only through an exit. */
export const withinEgressZone = <T>(act: () => T): T => zone.run({}, act);
/** The module a worker loads first where its process is guarded. */
const GUARDED_WORKER = siblingModule(import.meta.url, "guarded-worker").href;
/** The Node arguments that guard a worker this process starts, where the process is guarded: each worker thread holds its own isolate,
 *  so it installs the gate itself. A process that isn't guarded starts its workers as they are. */
export const workerGuard = (): string[] => (Reflect.get(globalThis, WHOLE_PROCESS_MARK) === true ? ["--import", GUARDED_WORKER] : []);
/** Puts every connection this process opens from now on in the zone. */
export const guardProcess = (): void => void Reflect.set(globalThis, WHOLE_PROCESS_MARK, true);
/** Runs `act` inside the exit for `destination`: a connection it opens is admitted to that destination's host and port alone. */
export const egress = <T>(destination: TDestination, act: () => T): T => zone.run({ destination: DestinationSchema.parse(destination) }, act);

/** The kinds of destination, as a refusal lists them. */
const KINDS = Object.values(DESTINATION_KIND).join(", ");
/** A stack line of the gate itself, of Node, of a library or of code without a file, which doesn't name the code that opened a connection. */
const NOT_THE_OPENER = /egress-gate\.[jt]s:|node:|node_modules\/|<anonymous>/;

/** The first line of the stack that names code outside the gate, Node and its libraries: the code that opened a connection. */
function opener(): string {
	const { stack } = new Error();
	const line =
		stack === undefined
			? undefined
			: stack
					.split("\n")
					.slice(1)
					.find((frame) => !NOT_THE_OPENER.test(frame));
	return line === undefined ? "a library's own code" : line.trim().replace(/^at /, "");
}

/** Returns why a connection to `to` through `through` is refused, or undefined where it is admitted: outside the zone, or inside an
 *  exit whose destination it reaches. `to` is undefined where the connection doesn't state a host and port, as one to a socket file doesn't. */
function refusalOf(to: TConnection | undefined, through: string): EgressRefused | undefined {
	const at = zoneNow();
	if (at === undefined) return undefined;
	const { destination } = at;
	if (destination !== undefined && to !== undefined && admits(destination, to)) return undefined;
	const refused = to === undefined ? "a connection that doesn't state a host and port" : `a connection to ${to.host}:${to.port}`;
	const why = destination === undefined ? "it is outside an exit" : `the exit it is in admits ${destinationText(destination)} alone`;
	return new EgressRefused(
		to === undefined ? UNSTATED_DESTINATION : `${to.host}:${to.port}`,
		`${refused} through ${through}, opened by ${opener()}, is refused: ${why}. Open it inside egress(destination, act) with the destination it leaves for, one of ${KINDS}.`,
	);
}

/** Returns `call` held to the gate: a call the gate refuses ends through `refuse`, and any other runs as it is. A proxy keeps the
 *  call's own type, its overloads and its `this`. */
function held<T extends (...args: never[]) => unknown>(
	call: T,
	through: string,
	to: (args: readonly unknown[]) => TOpens,
	refuse: (refusal: EgressRefused, self: unknown) => unknown,
): T {
	return new Proxy(call, {
		apply: (target, self, args) => {
			const opens = to(args);
			const refusal = opens === IN_PROCESS ? undefined : refusalOf(opens, through);
			return refusal === undefined ? Reflect.apply(target, self, args) : refuse(refusal, self);
		},
	});
}
/** What a call opens where it reads content its own address holds, so that a connection doesn't leave the process. */
const IN_PROCESS = Symbol("in process");
/** What a call opens: a connection, one that doesn't state a host and port (undefined), or `IN_PROCESS`. */
type TOpens = TConnection | undefined | typeof IN_PROCESS;
const throwing = (refusal: EgressRefused): never => {
	throw refusal;
};

/** The host Node connects to where a connection states a port alone. */
const NODE_HOST = "localhost";
/** What a socket's or a request's options state of where it connects. A socket's `path` or a request's `socketPath` names a socket
 *  file, which doesn't state a host and port. */
const ConnectOptionsSchema = z.object({
	hostname: z.string().optional(),
	host: z.string().optional(),
	port: z.coerce.number().int().optional(),
	socketPath: z.string().optional(),
});
const SocketFileSchema = z.object({ path: z.string() });

/** The connection options state, with `port` where they don't state one. A request's `hostname` is read ahead of its `host`, as Node reads them. */
function connectionIn(options: unknown, port: number | undefined): TConnection | undefined {
	const stated = ConnectOptionsSchema.safeParse(options);
	if (!stated.success || stated.data.socketPath !== undefined) return undefined;
	const { hostname, host } = stated.data;
	const to = stated.data.port === undefined ? port : stated.data.port;
	if (to === undefined) return undefined;
	const named = hostname === undefined ? host : hostname;
	return { host: connectedHost(named === undefined ? NODE_HOST : named), port: to };
}

/** The connection a socket's `connect` states: its options, or a port and a host. Node passes the arguments of `net.connect` as one
 *  list. A path to a socket file doesn't state a host and port. */
function socketConnection(args: readonly unknown[]): TConnection | undefined {
	const [first, second] = Array.isArray(args[0]) ? args[0] : args;
	if (typeof first === "object" && first !== null) return SocketFileSchema.safeParse(first).success ? undefined : connectionIn(first, undefined);
	return connectionIn({ port: first, ...(typeof second === "string" ? { host: second } : {}) }, undefined);
}

/** The connection a request of Node's HTTP client states: an address, or options with the port of its scheme where they don't state one. */
const requestConnection =
	(port: number) =>
	([first]: readonly unknown[]): TConnection | undefined =>
		typeof first === "string" || first instanceof URL ? connectionOf(first) : connectionIn(first, port);

/** What a `fetch` opens: a connection to its address or its request's, or `IN_PROCESS` where the address holds its own content. */
const fetchConnection = ([input]: readonly unknown[]): TOpens => {
	const address = input instanceof Request ? input.url : typeof input === "string" || input instanceof URL ? input : undefined;
	if (address === undefined) return undefined;
	return holdsItsContent(address) ? IN_PROCESS : connectionOf(address);
};

/** What a dispatcher's request states of where it goes. */
const DispatchSchema = z.object({ origin: z.union([z.string(), z.instanceof(URL)]) });
const dispatchConnection = ([options]: readonly unknown[]): TConnection | undefined => {
	const stated = DispatchSchema.safeParse(options);
	return stated.success ? connectionOf(stated.data.origin) : undefined;
};

/** Holds a dispatcher's requests to the gate: undici's base dispatcher, or the process's global one. A caller states each, since a
 *  process may load more than one copy of undici. */
export function holdDispatch<T extends { dispatch: (...args: never[]) => unknown }>(dispatcher: T, through: string): void {
	dispatcher.dispatch = held(dispatcher.dispatch, through, dispatchConnection, throwing);
}

/** Holds each layer a request leaves by to the gate. */
function gate(): void {
	if (Reflect.get(globalThis, GATED) === true) return;
	Reflect.set(globalThis, GATED, true);

	// A socket's error is raised once its client has attached its listeners, which it does after the connect that creates it.
	net.Socket.prototype.connect = held(net.Socket.prototype.connect, "a socket", socketConnection, (refusal, self) => {
		if (self instanceof net.Socket) setImmediate(() => self.destroy(refusal));
		return self;
	});
	globalThis.fetch = held(globalThis.fetch, "fetch", fetchConnection, (refusal) => Promise.reject(refusal));
	http.request = held(http.request, "http.request", requestConnection(HTTP_PORT), throwing);
	http.get = held(http.get, "http.get", requestConnection(HTTP_PORT), throwing);
	https.request = held(https.request, "https.request", requestConnection(HTTPS_PORT), throwing);
	https.get = held(https.get, "https.get", requestConnection(HTTPS_PORT), throwing);
}
gate();
