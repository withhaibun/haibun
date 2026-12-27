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
 * - each request of the process's global dispatchers, which `fetch` sends on: a redirect it follows is a request of its own, and one on a
 *   kept-alive connection opens no socket;
 * - each request of a dispatcher a caller states through `holdDispatch`, such as undici's, which holds its pooled connections;
 * - each datagram, and each datagram socket's connect, through `dgram.Socket.prototype`, since Node sends a datagram to a literal
 *   address without a lookup;
 * - each query of `dns.resolve`, `dns.reverse` and of a `dns.Resolver`, which the gate holds to the name or address the query names and
 *   to every server the resolver would send it to, and each `dns.lookupService`, which it holds to the address the call names.
 *
 * The zone is the asynchronous context, so it passes to each continuation of the code it runs. A connection a server accepts isn't
 * a connect, so serving is outside the gate. A DNS lookup isn't a connection, so the gate holds it to the name the lookup states. A literal address
 * states no name and its lookup sends no query, so the gate doesn't hold that lookup, which is the one a server makes to listen on an
 * address. Each connection and datagram to a literal address is held where it is opened.
 * A resolver's query leaves from Node's own C library, past the datagram sockets above, so the gate holds both ends of it where the call
 * is made, and never the `setServers` that only states where such a query would go.
 *
 * Where a run's config names the hosts its features read, `holdReadsHosts` narrows the gate to those hosts and this machine's loopback
 * alone, which is where a run reaches the instance and store of its own. The gate reads that list itself as its one host check, so the
 * refusal holds in every process that installs it; Node's grant is a second limit, one that reaches a process under --permission alone.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import dgram from "node:dgram";
import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import { syncBuiltinESMExports } from "node:module";
import net from "node:net";
import * as z from "zod";
import {
	admits,
	connectedHost,
	connectionOf,
	DNS_PORT,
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
import { BASE_PREFIX, READS_HOSTS } from "../domains/protocol.js";
import { LOCALHOST, LOOPBACK_HOSTS, lookedUpAs, namesHost, readHost } from "../domains/read-hosts.js";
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

/** The statement that a refused connection is blocked, which precedes the reason it is blocked. */
export const BLOCKED_SAID = "is blocked";

/** The statement of a connection to a destination, which names the host and port it reaches. */
export const connectionToSaid = (destination: string): string => `a connection to ${destination}`;

/** The statement of a connection that doesn't state a host and port, as one to a socket file doesn't. */
export const UNSTATED_CONNECTION_SAID = "a connection that doesn't state a host and port";

/** The statement that the config's readsHosts lists the hosts a connection may reach. */
export const readsHostsListSaid = (named: readonly string[]): string => `the config's ${READS_HOSTS_FIELD} lists ${named.length === 0 ? "no hosts" : named.join(", ")}`;

/** The statement that a connection was opened outside every egress(destination, act). */
export const NOT_OPENED_IN_EGRESS_SAID = "it was opened outside egress(destination, act)";

/** The statement of how to open a refused connection: inside an egress(destination, act). */
export const OPEN_INSIDE_EGRESS_SAID = "Open it inside egress(destination, act)";
/** The field a refused host corrects: the config's list of the hosts its features read. */
const READS_HOSTS_FIELD = "readsHosts";
/** The hosts an actuality's config names, as the gate holds them: unset where no config stated any host, which is a process no
 *  actuality started, where Node's grant alone determines what network it holds. */
export const READS_HOSTS_MARK = Symbol.for("haibun.egress-gate.reads-hosts");
/** The name behind each address a lookup of this process returned, as the gate holds it: nodejs/node#67115's lookup token. Node holds
 *  one per socket, which JS can't reach, so the gate holds the name behind each address a lookup this process made returned. A connect
 *  to one of those addresses reads as the name its own lookup stated; an address reached without that lookup is checked as an address. */
export const RESOLVED_MARK = Symbol.for("haibun.egress-gate.resolved");
const NamedHostsSchema = z.object({ hosts: z.array(z.string()) });
const ResolvedNamesSchema = z.object({ names: z.record(z.string(), z.string()) });
/** Whether `held` is the mark of the hosts a config names, read by its schema, which is how a second copy of this module reads the list
 *  the first wrote. */
const holdsNamedHosts = (held: unknown): held is z.output<typeof NamedHostsSchema> => NamedHostsSchema.safeParse(held).success;
/** Whether `held` is the mark of the names behind this process's resolved addresses. */
const holdsResolvedNames = (held: unknown): held is { names: Record<string, string> } => ResolvedNamesSchema.safeParse(held).success;

/** A connection to a host the actuality's config doesn't name in its `readsHosts`. Its fields name the host, the port and the hosts the
 *  config states; its remedy names the list. X-DECISION: the Node grant is the limit and this check is the check: code that reaches a
 *  host outside the layers the gate holds isn't stopped here. */
export class ReadsHostRefused extends CausedRefusal {
	constructor(
		readonly host: string,
		readonly port: number | undefined,
		readonly readsHosts: readonly string[],
		detail: string,
	) {
		super(
			{ cause: REFUSAL_CAUSE.egress, destination: port === undefined ? host : `${host}:${port}`, block: EGRESS_BLOCK.unlisted },
			{ do: REMEDY.edit, field: READS_HOSTS_FIELD },
			detail,
		);
	}
}

/** A connection the gate refuses: one opened outside an exit or for another destination, or one to a host the config doesn't name. */
type TGateRefusal = EgressRefused | ReadsHostRefused;

/** Holds the gate's host check to the hosts an actuality's config names: every connection to a host these don't name is refused, and so
 *  is the lookup of one, in this isolate and in each worker `workerGuard` guards from now on. */
export const holdReadsHosts = (hosts: readonly string[]): void => {
	Reflect.set(globalThis, READS_HOSTS_MARK, { hosts: [...hosts] });
};

/** The hosts the config names, or undefined where no config stated any. */
const readsHostsHeld = (): readonly string[] | undefined => {
	const held = Reflect.get(globalThis, READS_HOSTS_MARK);
	return holdsNamedHosts(held) ? held.hosts : undefined;
};

/** The record of the name behind each address this process resolved, held in the one place every copy of this module writes. */
function resolvedNames(): Record<string, string> {
	const held = Reflect.get(globalThis, RESOLVED_MARK);
	if (holdsResolvedNames(held)) return held.names;
	const started: { names: Record<string, string> } = { names: {} };
	Reflect.set(globalThis, RESOLVED_MARK, started);
	return started.names;
}

/** The name a held lookup resolved `address` from, or undefined where this process resolved no name to it: the gate's own tie of an
 *  address to its name, which a test of that tie reads. */
export const hostResolvedTo = (address: string): string | undefined => {
	const held = Reflect.get(globalThis, RESOLVED_MARK);
	return holdsResolvedNames(held) ? held.names[readHost(address)] : undefined;
};

/** What one kind of DNS result states that the gate may tie to the name its query names: `addresses` where the result is the addresses
 *  of that name, `addressRecords` where it is records of every kind of that name, of which only the ones whose own type is an address
 *  state one, and `names` where it is names or free text - a `PTR`'s owner, a `CNAME`'s target, a `SRV`'s or `MX`'s host, a `TXT`'s
 *  text - which state another host than the name the query names, and so tie nothing. */
type TResult = "addresses" | "addressRecords" | "names";
/** The call that returns the addresses of a name, from the host's own files or a query. */
const LOOKUP = "lookup";

/** What the result of `call` states, which one declaration holds: only a query of a name's own addresses - a lookup, `resolve4`,
 *  `resolve6`, and a `resolve` of no stated type or of an address type - returns the addresses of the name its query names. A
 *  `resolveAny` returns every kind of record of that name, of which the gate reads its addresses alone. Every other query returns what
 *  another machine states of a name or an address, which must never admit the host or address it holds. A `resolve` states its type as
 *  its second argument, or a callback where it states none, and an unstated type is the address query. */
function resultOf(call: string, rtype: unknown): TResult {
	if (call === LOOKUP || call === "resolve4" || call === "resolve6") return "addresses";
	if (call === "resolveAny") return "addressRecords";
	if (call !== "resolve") return "names";
	if (rtype === "ANY") return "addressRecords";
	return rtype === undefined || typeof rtype === "function" || rtype === "A" || rtype === "AAAA" ? "addresses" : "names";
}

/** The addresses a result states, read from where each kind of result keeps them. */
function addressesOf(returned: unknown, results: TResult): string[] {
	if (results === "names") return [];
	if (typeof returned === "string") return [returned];
	if (Array.isArray(returned)) return returned.flatMap((entry) => addressesOf(entry, results));
	if (typeof returned !== "object" || returned === null || !("address" in returned) || typeof returned.address !== "string") return [];
	if (results === "addressRecords" && (!("type" in returned) || (returned.type !== "A" && returned.type !== "AAAA"))) return [];
	return [returned.address];
}

/** Why a connection to, or a lookup of, `host` is refused as a host the config doesn't name, or undefined where it is held. A lookup
 *  states no port, so the check reads its name alone and the connect that follows reads the port. */
function hostRefusal(host: string, port: number | undefined, through: string): ReadsHostRefused | undefined {
	const named = readsHostsHeld();
	if (named === undefined) return undefined;
	const stated = readHost(host);
	// The config's entries are the gate's one check, whatever this Node narrows its grant by: Node's grant reaches only a process under
	// --permission, so every process that installs this gate outside one is held to these entries and this machine's loopback alone.
	if (holdsReadHost(named, stated, port)) return undefined;
	return new ReadsHostRefused(
		stated,
		port,
		named,
		[
			`${connectionToSaid(port === undefined ? stated : `${stated}:${port}`)} through ${through} ${BLOCKED_SAID}: ${readsHostsListSaid(named)},`,
			`and connections and lookups are allowed only to those hosts and to this machine's loopback.`,
			`Add ${stated} to the config's ${READS_HOSTS_FIELD}, or to ${BASE_PREFIX}${READS_HOSTS} in the environment or the .env file the config reads, or connect to a host it lists.`,
		].join(" "),
	);
}

/** Whether `named`, widened by this machine's loopback, holds `host` at `port`, or holds the name one of this process's own lookups
 *  resolved that address from. */
function holdsReadHost(named: readonly string[], host: string, port: number | undefined): boolean {
	const hosts = [...named, ...LOOPBACK_HOSTS];
	if (namesHost(hosts, host, port)) return true;
	const resolvedFrom = resolvedNames()[host];
	return resolvedFrom !== undefined && namesHost(hosts, resolvedFrom, port);
}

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
 *  so it installs the gate itself, held to the hosts the config names, which the address of its first module states. A process that isn't guarded
 *  starts its workers as they are. */
// C-DECISION: the hosts are in the address of the worker's first module, which the worker reads before any other module loads. Node's environment data
// for workers needs `node:worker_threads` here, which the `io-primitives` rule keeps to the adapter that starts workers.
export const workerGuard = (): string[] => {
	if (Reflect.get(globalThis, WHOLE_PROCESS_MARK) !== true) return [];
	const guarded = new URL(GUARDED_WORKER);
	const hosts = readsHostsHeld();
	if (hosts !== undefined) guarded.searchParams.set(READS_HOSTS_FIELD, JSON.stringify({ hosts }));
	return ["--import", guarded.href];
};
/** Puts every connection this process opens from now on in the zone. */
export const guardProcess = (): void => void Reflect.set(globalThis, WHOLE_PROCESS_MARK, true);
/** Guards a worker's isolate as `workerGuard` states in `address`, the address of the module the worker loads first. */
export function guardWorker(address: string): void {
	const stated = new URL(address).searchParams.get(READS_HOSTS_FIELD);
	if (stated !== null) holdReadsHosts(NamedHostsSchema.parse(JSON.parse(stated)).hosts);
	guardProcess();
}
/** Runs `act` inside the exit for `destination`: a connection it opens is admitted to that destination's host and port alone. */
export const egress = <T>(destination: TDestination, act: () => T): T => zone.run({ destination: DestinationSchema.parse(destination) }, act);

/** A socket for a library that connects one it is given. The library connects it by the host's name, which an exit admits, where it would
 *  connect a socket of its own to an address it resolved itself. */
export const unconnectedSocket = (): net.Socket => new net.Socket();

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

/** The clause of a refusal that names the destination the exit it was opened in admits. */
export const admittedDestinationClause = (destinationText: string): string => `the egress(destination, act) it was opened in allows only ${destinationText}`;
/** Returns why a connection to `to` through `through` is refused, or undefined where it is admitted: outside the zone, or inside an
 *  exit whose destination it reaches and whose host the config names. `to` is undefined where the connection doesn't state a host and
 *  port, as one to a socket file doesn't. */
function refusalOf(to: TConnection | undefined, through: string): TGateRefusal | undefined {
	const at = zoneNow();
	if (at === undefined) return undefined;
	const { destination } = at;
	// A connection the exit admits is still held to the hosts the config names; one that states no host and port, as one to a socket
	// file does, the exit alone determines.
	if (destination !== undefined && to !== undefined && admits(destination, to)) return hostRefusal(to.host, to.port, through);
	const refused = to === undefined ? UNSTATED_CONNECTION_SAID : connectionToSaid(`${to.host}:${to.port}`);
	const why = destination === undefined ? NOT_OPENED_IN_EGRESS_SAID : admittedDestinationClause(destinationText(destination));
	return new EgressRefused(
		to === undefined ? UNSTATED_DESTINATION : `${to.host}:${to.port}`,
		`${refused} through ${through}, opened by ${opener()}, ${BLOCKED_SAID}: ${why}. ${OPEN_INSIDE_EGRESS_SAID}, giving the destination it connects to, which is one of ${KINDS}.`,
	);
}

/** Returns `call` held to the gate: a call the gate refuses ends through `refuse`, and any other runs as it is. A proxy keeps the
 *  call's own type, its overloads and its `this`. */
function held<T extends (...args: never[]) => unknown>(
	call: T,
	through: string,
	to: (args: readonly unknown[], self: unknown) => TOpens,
	refuse: (refusal: TGateRefusal, self: unknown) => unknown,
): T {
	return new Proxy(call, {
		apply: (target, self, args) => {
			const opens = to(args, self);
			const refusal = opens === IN_PROCESS ? undefined : refusalOf(opens, through);
			return refusal === undefined ? Reflect.apply(target, self, args) : refuse(refusal, self);
		},
	});
}
/** What a call opens where it reads content its own address holds, so that a connection doesn't leave the process. */
const IN_PROCESS = Symbol("in process");
/** What a call opens: a connection, one that doesn't state a host and port (undefined), or `IN_PROCESS`. */
type TOpens = TConnection | undefined | typeof IN_PROCESS;
const throwing = (refusal: TGateRefusal): never => {
	throw refusal;
};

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
	return { host: connectedHost(named === undefined ? LOCALHOST : named), port: to };
}

/** The connection a socket's `connect` states: its options, or a port and a host. Node passes the arguments of `net.connect` as one
 *  list. A socket connects to its `host` and doesn't read a `hostname`. A path to a socket file doesn't state a host and port. */
function socketConnection(args: readonly unknown[]): TConnection | undefined {
	const [first, second] = Array.isArray(args[0]) ? args[0] : args;
	if (typeof first === "object" && first !== null) return SocketFileSchema.safeParse(first).success ? undefined : connectionIn({ ...first, hostname: undefined }, undefined);
	return connectionIn({ port: first, ...(typeof second === "string" ? { host: second } : {}) }, undefined);
}

/** The connection a request of Node's HTTP client states: an address with the options that replace parts of it, or options with the port of its scheme where
 *  they don't state one. */
const requestConnection =
	(port: number) =>
	([first, second]: readonly unknown[]): TConnection | undefined => {
		if (typeof first !== "string" && !(first instanceof URL)) return connectionIn(first, port);
		const addressed = connectionOf(first);
		return typeof second !== "object" || second === null ? addressed : connectionIn({ hostname: addressed.host, port: addressed.port, ...second }, port);
	};

/** What a `fetch` opens: a connection to its address or its request's, or `IN_PROCESS` where the address holds its own content. */
const fetchConnection = ([input]: readonly unknown[]): TOpens => {
	const address = input instanceof Request ? input.url : typeof input === "string" || input instanceof URL ? input : undefined;
	if (address === undefined) return undefined;
	return holdsItsContent(address) ? IN_PROCESS : connectionOf(address);
};

/** The connection a port and a host state, as a datagram socket's calls state them: the host Node sends to where they state a port alone. */
const statedConnection = (port: unknown, host: unknown): TConnection | undefined => connectionIn({ port, ...(typeof host === "string" ? { host } : {}) }, undefined);

/** The connection a datagram socket's `connect` states. */
const datagramConnect = ([port, host]: readonly unknown[]): TConnection | undefined => statedConnection(port, host);

/** The remote a connected datagram socket sends to, or undefined where the socket isn't connected, which Node states by throwing. */
function remoteOf(socket: unknown): TConnection | undefined {
	if (!(socket instanceof dgram.Socket)) return undefined;
	try {
		const { address, port } = socket.remoteAddress();
		return { host: connectedHost(address), port };
	} catch {
		return undefined;
	}
}

/** Where one datagram goes: the socket's remote where it is connected, otherwise the port and address its `send` states, read as Node
 *  reads them: after an offset and a length where the call states a port there, and after the message where it doesn't. */
function datagramSend(args: readonly unknown[], socket: unknown): TConnection | undefined {
	const remote = remoteOf(socket);
	if (remote !== undefined) return remote;
	const [, port, address, portAfterLength, addressAfterLength] = args;
	const statesLength = Boolean(addressAfterLength) || (Boolean(portAfterLength) && typeof portAfterLength !== "function");
	return statesLength ? statedConnection(portAfterLength, addressAfterLength) : statedConnection(port, address);
}

/** What a dispatcher's request states of where it goes. */
const DispatchSchema = z.object({ origin: z.union([z.string(), z.instanceof(URL)]) });
const dispatchConnection = ([options]: readonly unknown[]): TConnection | undefined => {
	const stated = DispatchSchema.safeParse(options);
	return stated.success ? connectionOf(stated.data.origin) : undefined;
};

/** The host and port of one of a resolver's servers, as `getServers` states them: a bare address, which Node returns for a server on the
 *  port DNS listens on, or that address and the port it listens on beside it. */
function serverAt(stated: string): { host: string; port: number } {
	const split = net.isIP(stated) === 0 ? stated.lastIndexOf(":") : -1;
	const port = split < 0 ? undefined : Number(stated.slice(split + 1));
	return port === undefined || !Number.isInteger(port) || port < 1 ? { host: stated, port: DNS_PORT } : { host: stated.slice(0, split), port };
}

/** Whether `held` states the servers its queries leave for: a resolver instance, or one of the two modules, each of which holds a default
 *  resolver that its own functions are bound to. */
const holdsServers = (held: unknown): held is { getServers: () => string[] } =>
	typeof held === "object" && held !== null && "getServers" in held && typeof held.getServers === "function";

/** Whether `held` is one of a surface's DNS calls, whose signature each surface states for itself. */
const holdsDnsCall = (held: unknown): held is (...args: never[]) => unknown => typeof held === "function";

/** The queries a resolver sends: each `resolve` of the family and each `reverse`, of a module and of a resolver's methods. */
const RESOLVER_QUERY = /^(?:resolve[A-Za-z0-9]*|reverse)$/;

/** Returns a DNS call held to the hosts the config names: the name or address it states is refused where these don't name it, and so is a
 *  query whose resolver holds a server these don't name, both before the query leaves. Where the call states no servers, as a lookup and a
 *  service lookup don't, only the name or address it states is held. Of the result, only the addresses of the name the query names are
 *  recorded, as `resultOf` reads which of them those are, so the connect that states one of them reads as that name and a name or free text
 *  the result holds ties nothing. Node's own sockets, client and `fetch` resolve a name through `dns.lookup`, so their lookups are held here too, and a name
 *  below `localhost` is this machine's loopback for each of them. */
function heldDnsQuery<T extends (...args: never[]) => unknown>(query: T, through: string, call: string, serversOf?: (caller: unknown) => readonly string[]): T {
	return new Proxy(query, {
		apply: (target, self, args) => {
			const [name] = args;
			// A lookup of a literal address states no name and sends no query. Each other call sends one for it, so its address is held.
			const asked = typeof name === "string" && name !== "" && (call !== LOOKUP || net.isIP(name) === 0) ? name : undefined;
			if (asked !== undefined) {
				const refusal = hostRefusal(asked, undefined, through);
				if (refusal !== undefined) throw refusal;
				if (call === LOOKUP) args[0] = lookedUpAs(asked);
			}
			if (serversOf !== undefined)
				for (const server of serversOf(self)) {
					const { host, port } = serverAt(server);
					const refusal = hostRefusal(host, port, `${through}'s server`);
					if (refusal !== undefined) throw refusal;
				}
			const holds = (returned: unknown): unknown => {
				if (asked !== undefined) for (const address of addressesOf(returned, resultOf(call, args[1]))) resolvedNames()[readHost(address)] = asked;
				return returned;
			};
			const at = args.findIndex((arg) => typeof arg === "function");
			if (at < 0) {
				const answered = Reflect.apply(target, self, args);
				return answered instanceof Promise ? answered.then(holds) : answered;
			}
			const callback = args[at];
			return Reflect.apply(target, self, [
				...args.slice(0, at),
				(err: unknown, ...returned: unknown[]) => {
					if (err === null || err === undefined) holds(returned[0]);
					return typeof callback === "function" ? Reflect.apply(callback, null, [err, ...returned]) : callback;
				},
				...args.slice(at + 1),
			]);
		},
	});
}

/** Holds every query of one resolver surface to the hosts the config names: each `resolve` and `reverse` it states. The functions of `dns`
 *  and of `dns.promises` are bound to the default resolver of their own module, and the methods to the resolver they run on, so a surface
 *  holds its own calls and never another's, and each call reads the servers of the resolver that would send it. */
function holdResolverQueries(surface: object, defaults: { getServers: () => string[] }): void {
	for (const name of Object.getOwnPropertyNames(surface)) {
		const query = Reflect.get(surface, name);
		if (holdsDnsCall(query) && RESOLVER_QUERY.test(name)) {
			const serversOf = (caller: unknown): readonly string[] => (holdsServers(caller) ? caller : defaults).getServers();
			Reflect.set(surface, name, heldDnsQuery(query, "a DNS resolver query", name, serversOf));
		}
	}
}

type TDispatcher = { dispatch: (...args: never[]) => unknown };
/** Holds a dispatcher's requests to the gate, such as undici's base dispatcher. A caller states each, since a process may load more than one copy
 *  of undici. */
export function holdDispatch<T extends TDispatcher>(dispatcher: T, through: string): void {
	dispatcher.dispatch = held(dispatcher.dispatch, through, dispatchConnection, throwing);
}

/** The start of the name of each symbol under which the process holds a global dispatcher. Each version of the dispatcher's interface has a symbol,
 *  which Node and every copy of undici in the process read. */
const GLOBAL_DISPATCHER = "undici.globalDispatcher.";
const isDispatcher = (at: unknown): at is TDispatcher => typeof at === "object" && at !== null && "dispatch" in at && typeof at.dispatch === "function";
/** The refusal to install the gate in a process whose `fetch` sends on a dispatcher the gate doesn't find. */
// C-DECISION: a process whose dispatcher isn't found doesn't start, since a gate that holds only the sockets admits a redirect on an open connection.
export const DISPATCHER_UNFOUND = `the egress gate can't hold the redirects of this Node's fetch, since no global symbol whose name starts with ${GLOBAL_DISPATCHER} holds a dispatcher. Hold the dispatcher this Node's fetch sends on in egress-gate.ts.`;

/** Holds each global dispatcher of the process, which Node makes as it first loads one of the classes of `fetch`. */
function holdGlobalDispatchers(): void {
	Reflect.get(globalThis, "Request");
	const dispatchers = Object.getOwnPropertySymbols(globalThis).flatMap((symbol) => {
		const at: unknown = symbol.description?.startsWith(GLOBAL_DISPATCHER) === true ? Reflect.get(globalThis, symbol) : undefined;
		return isDispatcher(at) ? [at] : [];
	});
	if (dispatchers.length === 0) throw new Error(DISPATCHER_UNFOUND);
	for (const dispatcher of dispatchers) holdDispatch(dispatcher, "a global dispatcher");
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
	holdGlobalDispatchers();
	globalThis.fetch = held(globalThis.fetch, "fetch", fetchConnection, (refusal) => Promise.reject(refusal));
	http.request = held(http.request, "http.request", requestConnection(HTTP_PORT), throwing);
	http.get = held(http.get, "http.get", requestConnection(HTTP_PORT), throwing);
	https.request = held(https.request, "https.request", requestConnection(HTTPS_PORT), throwing);
	https.get = held(https.get, "https.get", requestConnection(HTTPS_PORT), throwing);
	dgram.Socket.prototype.send = held(dgram.Socket.prototype.send, "a datagram", datagramSend, throwing);
	dgram.Socket.prototype.connect = held(dgram.Socket.prototype.connect, "a datagram socket", datagramConnect, throwing);
	dns.lookup = heldDnsQuery(dns.lookup, "a DNS lookup", LOOKUP);
	dns.promises.lookup = heldDnsQuery(dns.promises.lookup, "a DNS lookup", LOOKUP);
	dns.lookupService = heldDnsQuery(dns.lookupService, "a DNS service lookup", "lookupService");
	dns.promises.lookupService = heldDnsQuery(dns.promises.lookupService, "a DNS service lookup", "lookupService");
	holdResolverQueries(dns, dns);
	holdResolverQueries(dns.promises, dns.promises);
	holdResolverQueries(dns.Resolver.prototype, dns);
	holdResolverQueries(dns.promises.Resolver.prototype, dns.promises);
	// A named import of a function replaced above reads the replacement.
	syncBuiltinESMExports();
}
gate();
