import dgram from "node:dgram";
import dns, { lookup } from "node:dns";
import http, { createServer, request, type Server } from "node:http";
import os from "node:os";
import net from "node:net";
import { ELSEWHERE, ELSEWHERE_URL, withReadsHosts } from "../test/lib.js";
import { Worker } from "node:worker_threads";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { DNS_PORT, endpointAt, endpointOn, HTTP_PORT } from "../domains/egress.js";
import { LOOPBACK_HOSTS, namesHost, NET_NARROWS_BY_HOST } from "../domains/read-hosts.js";
import {
	admittedDestinationClause,
	BLOCKED_SAID,
	connectionToSaid,
	egress,
	EgressRefused,
	guardProcess,
	holdReadsHosts,
	hostResolvedTo,
	inEgressZone,
	NOT_OPENED_IN_EGRESS_SAID,
	OPEN_INSIDE_EGRESS_SAID,
	READS_HOSTS_MARK,
	readsHostsListSaid,
	ReadsHostRefused,
	RESOLVED_MARK,
	UNSTATED_CONNECTION_SAID,
	WHOLE_PROCESS_MARK,
	withinEgressZone,
	workerGuard,
} from "./egress-gate.js";

/** The option a test's destination names. */
const OPTION = "a test's server";
let server: Server;
let port: number;
let url: string;
/** The connections the server accepted. */
let accepted = 0;
/** A pool of Node's client, which a request outside the zone primes, so a request in the zone could reuse its connection. */
const kept = new http.Agent({ keepAlive: true });

beforeAll(async () => {
	server = createServer((_, response) => response.end("reached"));
	server.on("connection", () => {
		accepted++;
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const address = server.address();
	if (address === null || typeof address === "string") throw new Error("the test's server didn't listen on a port");
	port = address.port;
	url = `http://127.0.0.1:${port}/`;
});
afterAll(async () => {
	Reflect.deleteProperty(globalThis, WHOLE_PROCESS_MARK);
	kept.destroy();
	await new Promise<void>((resolve) => server.close(() => resolve()));
});

/** The text a request with Node's own client reads over `agent`. */
const nodeRequest = (agent: http.Agent | false): Promise<string> =>
	new Promise((resolve, reject) => {
		const sent = http.request(url, { agent }, (response) => {
			let body = "";
			response.on("data", (piece: Buffer) => {
				body += piece.toString();
			});
			response.on("end", () => resolve(body));
		});
		sent.on("error", reject);
		sent.end();
	});
/** Resolves once the socket `open` returns connects. */
const connected = (open: () => net.Socket): Promise<string> =>
	new Promise((resolve, reject) => {
		const socket = open();
		socket.on("connect", () => {
			socket.end();
			resolve("connected");
		});
		socket.on("error", reject);
	});
const rawConnection = (): Promise<string> => connected(() => net.connect(port, "127.0.0.1"));
const text = (response: Response) => response.text();

/** Each client a library opens, by what it is. */
const CLIENTS: Record<string, () => Promise<string>> = {
	"Node's client on a new connection": () => nodeRequest(false),
	"Node's client on a pooled connection": () => nodeRequest(kept),
	"a raw TCP connection by port and host": rawConnection,
	"a raw TCP connection by options": () => connected(() => net.connect({ port, host: "127.0.0.1" })),
	"the global fetch on a pooled connection": () => fetch(url).then(text),
};

/** The refusal of `request` by the gate, through its error or the error's cause, or undefined where it wasn't refused. */
const refusalOf = async (request: () => Promise<string>): Promise<EgressRefused | undefined> => {
	try {
		await request();
		return undefined;
	} catch (err) {
		if (err instanceof EgressRefused) return err;
		return err instanceof Error && err.cause instanceof EgressRefused ? err.cause : undefined;
	}
};
/** Expects the gate to refuse each client, and returns the refusals. */
const eachRefused = async (): Promise<EgressRefused[]> => {
	const refusals: EgressRefused[] = [];
	for (const [client, request] of Object.entries(CLIENTS)) {
		const refusal = await refusalOf(request);
		if (refusal === undefined) throw new Error(`${client} wasn't refused`);
		refusals.push(refusal);
	}
	return refusals;
};

describe("the egress gate", () => {
	it("leaves each client outside the zone as it is, which primes its pool", async () => {
		for (const [client, request] of Object.entries(CLIENTS)) expect(await request(), client).toMatch(/reached|connected/);
	});

	it("refuses each client in the zone, a pooled connection's as a new one's, before the server accepts a connection from it", async () => {
		const before = accepted;
		await withinEgressZone(async () => {
			expect(inEgressZone()).toBe(true);
			for (const refusal of await eachRefused()) expect(refusal.message).toContain(connectionToSaid(`127.0.0.1:${port}`));
		});
		// The server accepts connections in the order they arrive, so once it accepts one opened after the zone's requests, it has
		// accepted any connection those requests opened.
		const barrier = new Promise<void>((resolve) => server.once("connection", () => resolve()));
		await rawConnection();
		await barrier;
		expect(accepted - before, "the connections the zone's requests opened, besides the barrier's").toBe(1);
	});

	it("refuses a request in a continuation of the zone's code, as a callback a library schedules runs", async () => {
		await withinEgressZone(async () => {
			await new Promise((resolve) => setImmediate(resolve));
			// A timer's callback is the continuation this case tests, so it waits on a timer on purpose.
			await new Promise((resolve) => setTimeout(resolve, 1));
			expect(await refusalOf(() => nodeRequest(false))).toBeInstanceOf(EgressRefused);
		});
	});

	it("admits each client inside the exit for its destination, and holds the zone after the exit returns", async () => {
		await withinEgressZone(async () => {
			await egress(endpointAt(url, OPTION), async () => {
				expect(inEgressZone()).toBe(false);
				for (const [client, request] of Object.entries(CLIENTS)) expect(await request(), client).toMatch(/reached|connected/);
			});
			expect(inEgressZone()).toBe(true);
			expect(await refusalOf(() => fetch(url).then(text))).toBeInstanceOf(EgressRefused);
		});
	});

	it("refuses each client inside an exit for another destination, in the zone or outside it, naming the destination the exit admits", async () => {
		const elsewhere = endpointAt(`http://127.0.0.1:${port + 1}/`, OPTION);
		const admitted = admittedDestinationClause(`endpoint 127.0.0.1:${port + 1} (${OPTION})`);
		for (const refusal of await egress(elsewhere, eachRefused)) expect(refusal.message).toContain(admitted);
		for (const refusal of await withinEgressZone(() => egress(elsewhere, eachRefused))) expect(refusal.message).toContain(admitted);
	});

	it("names the code that opened a refused connection, and how to open it", async () => {
		const refusal = await withinEgressZone(() => refusalOf(rawConnection));
		expect(refusal?.message).toContain(import.meta.filename);
		expect(refusal?.message).toContain(BLOCKED_SAID);
		expect(refusal?.message).toContain(NOT_OPENED_IN_EGRESS_SAID);
		expect(refusal?.message).toContain(OPEN_INSIDE_EGRESS_SAID);
	});

	it("refuses a connection to a socket file, which doesn't state a host and port", async () => {
		const refusal = await withinEgressZone(() => refusalOf(() => connected(() => net.connect("/a/socket/file/that/isnt/opened"))));
		expect(refusal?.message).toContain(UNSTATED_CONNECTION_SAID);
	});

	it("admits a fetch of an address that holds its own content, which doesn't open a connection", async () => {
		expect(await withinEgressZone(() => fetch("data:text/plain,held").then(text))).toBe("held");
	});

	it("refuses a destination that isn't one of the three kinds", () => {
		expect(() => egress({ kind: "endpoint", option: "", host: "localhost", port: 0 }, () => undefined)).toThrow();
	});

	it("puts each connection of the whole process in the zone once the process is guarded", async () => {
		guardProcess();
		expect(inEgressZone()).toBe(true);
		await eachRefused();
		expect(await egress(endpointAt(url, OPTION), rawConnection)).toBe("connected");
	});
});

describe("a worker of a guarded process", () => {
	afterAll(() => {
		Reflect.deleteProperty(globalThis, WHOLE_PROCESS_MARK);
	});

	/** The first message of a worker of this guarded process that runs `probe`. */
	const saidBy = async (probe: string): Promise<unknown> => {
		guardProcess();
		const worker = new Worker(new URL(`data:text/javascript,${encodeURIComponent(probe)}`), { execArgv: workerGuard() });
		const said = await new Promise<unknown>((resolve) => worker.once("message", resolve));
		await worker.terminate();
		return said;
	};

	it("installs the gate in its own isolate, so its connections are in the zone", async () => {
		const probe = `import net from "node:net"; import { parentPort } from "node:worker_threads"; const socket = net.connect(1, "127.0.0.1"); socket.on("error", (err) => parentPort.postMessage(err.constructor.name)); socket.on("connect", () => parentPort.postMessage("connected"));`;
		expect(await saidBy(probe)).toBe(EgressRefused.name);
	});

	it("holds the hosts the config of the process that starts it names", async () => {
		const probe = `import dns from "node:dns"; import { parentPort } from "node:worker_threads"; try { dns.lookup("elsewhere.example", () => parentPort.postMessage("looked up")); } catch (err) { parentPort.postMessage(err.constructor.name); }`;
		expect(await withReadsHosts(["nextcloud.example"], () => saidBy(probe))).toBe(ReadsHostRefused.name);
	});
});

/** This machine's own name and the address it resolves to, which the token test resolves through the gate's own lookup layer. */
const machine = { name: os.hostname(), address: (await dns.promises.lookup(os.hostname())).address };
/** A resolver's own timeout and tries, so a query the gate fails to refuse reaches its own error before its test ends. */
const QUICK_QUERIES = { timeout: 200, tries: 1 };
/** A DNS server on this machine's loopback, which the gate holds whatever the config names and which nothing listens on: a query the gate
 *  admits fails at the socket, so a refusal the test reads can only be the gate's. */
const LOOPBACK_DNS = "127.0.0.1:5354";
/** The servers this Node read from the machine, which a test restores after pointing the promises module's default resolver elsewhere. */
const DEFAULT_SERVERS = dns.promises.getServers();
/** Where the machine's name resolves to an address off its loopback, the token has an address to tie; where it resolves to loopback
 *  alone, the case would state what the loopback already states and doesn't run. */
const TOKEN_TIES_AN_OFF_LOOPBACK_ADDRESS = !namesHost(LOOPBACK_HOSTS, machine.address);

describe("the hosts a run's config names", () => {
	afterEach(() => {
		Reflect.deleteProperty(globalThis, READS_HOSTS_MARK);
		Reflect.deleteProperty(globalThis, RESOLVED_MARK);
		dns.promises.setServers(DEFAULT_SERVERS);
	});

	/** The refusal of `request` as a host the config doesn't name, through its error or the error's cause, or undefined where the gate
	 *  admitted it. */
	const refusedHost = async (request: () => Promise<unknown>): Promise<ReadsHostRefused | undefined> => {
		try {
			await request();
			return undefined;
		} catch (err) {
			return err instanceof ReadsHostRefused ? err : err instanceof Error && err.cause instanceof ReadsHostRefused ? err.cause : undefined;
		}
	};
	/** What the gate returned for a connection: its refusal, or undefined where the gate admitted the attempt. The gate refuses on the
	 *  tick it opens the socket, so the next tick states the outcome, and this test reads no refusal as a connection the gate admitted,
	 *  which it ends there once its point is made. */
	const attempted = (open: () => net.Socket): Promise<ReadsHostRefused | undefined> => {
		const { promise, resolve } = Promise.withResolvers<ReadsHostRefused | undefined>();
		const socket = open();
		socket.on("error", (err: Error) => {
			socket.destroy();
			resolve(err instanceof ReadsHostRefused ? err : undefined);
		});
		socket.on("connect", () => {
			socket.destroy();
			resolve(undefined);
		});
		setImmediate(() => {
			socket.destroy();
			resolve(undefined);
		});
		return promise;
	};

	it("refuses a host off this machine its readsHosts doesn't name, with the host and port it refused and the list to correct", async () => {
		holdReadsHosts(["nextcloud.example"]);
		const before = accepted;
		const refusal = await egress(endpointAt(ELSEWHERE_URL, OPTION), () => refusedHost(() => fetch(ELSEWHERE_URL)));
		expect(refusal).toBeInstanceOf(ReadsHostRefused);
		expect(refusal?.host, "the refused host").toBe(ELSEWHERE);
		expect(refusal?.port, "the refused port").toBe(9999);
		expect(refusal?.readsHosts, "the list the config states").toEqual(["nextcloud.example"]);
		expect(refusal?.refused).toEqual({ cause: "egress", destination: `${ELSEWHERE}:9999`, block: "unlisted" });
		expect(refusal?.remedy).toEqual({ do: "edit", field: "readsHosts" });
		expect(refusal?.message).toContain(readsHostsListSaid(["nextcloud.example"]));
		expect(accepted - before, "the refused request opened no connection").toBe(0);
		expect(await egress(endpointOn({ host: ELSEWHERE, port: 9999 }, OPTION), () => attempted(() => net.connect(9999, ELSEWHERE)))).toBeInstanceOf(ReadsHostRefused);
	});

	it("refuses an unlisted host in a process that holds no grant of its own, where the config's entries are the whole limit", async () => {
		// Where the gate is installed by code that runs without --permission, as a test runner, a worker or a direct run do, the process
		// holds no grant at all, so a check of Node's grant alone would admit every host here. The gate reads the config's entries itself,
		// and so refuses the same host whether or not this Node narrows its grant by host (NET_NARROWS_BY_HOST).
		expect(process.permission, "this case is a process that runs with no --permission").toBeUndefined();
		holdReadsHosts(["nextcloud.example"]);
		const before = accepted;
		const refusal = await egress(endpointAt(ELSEWHERE_URL, OPTION), () => refusedHost(() => fetch(ELSEWHERE_URL)));
		expect(refusal, `the gate holds to the config's entries whatever NET_NARROWS_BY_HOST (${NET_NARROWS_BY_HOST}) states`).toBeInstanceOf(ReadsHostRefused);
		expect(refusal?.host).toBe(ELSEWHERE);
		expect(refusal?.readsHosts, "the list to correct is the config's, never a grant this process doesn't hold").toEqual(["nextcloud.example"]);
		expect(accepted - before, "the refused request opened no connection").toBe(0);
	});

	it("reads the host each client connects to where its call states two: a socket's host, and the options of a request over its address", async () => {
		holdReadsHosts(["nextcloud.example"]);
		const socketOptions = { host: ELSEWHERE, hostname: "nextcloud.example", port: 9999 };
		expect((await egress(endpointOn({ host: ELSEWHERE, port: 9999 }, OPTION), () => attempted(() => net.connect(socketOptions))))?.host).toBe(ELSEWHERE);
		const listed = "http://nextcloud.example:9999/";
		expect(() => egress(endpointAt(listed, OPTION), () => request(listed, { hostname: ELSEWHERE })), "the exit admits the address, not the options' host").toThrow(EgressRefused);
		expect(() => egress(endpointAt(ELSEWHERE_URL, OPTION), () => request(listed, { hostname: ELSEWHERE }))).toThrow(ReadsHostRefused);
	});

	it("refuses a host for the port it states, where the config names the host for another", async () => {
		holdReadsHosts([`${ELSEWHERE}:8443`]);
		const refusal = await egress(endpointOn({ host: ELSEWHERE, port: 9999 }, OPTION), () => attempted(() => net.connect(9999, ELSEWHERE)));
		expect(refusal?.host).toBe(ELSEWHERE);
		expect(refusal?.port, "the config names the host at 8443 alone").toBe(9999);
	});

	it("admits the address a range the config names holds, which is the same connect it refuses for a list that names another host", async () => {
		holdReadsHosts(["198.51.100.0/24"]);
		const admitted = await egress(endpointOn({ host: ELSEWHERE, port: 9999 }, OPTION), () => attempted(() => net.connect(9999, ELSEWHERE)));
		expect(admitted, "the gate let the attempt reach the network, where a list naming another host refused it").toBeUndefined();
	});

	it("holds this machine's loopback whatever the config names, which is where a run reaches the instance and store of its own", async () => {
		holdReadsHosts(["elsewhere.example"]);
		await withinEgressZone(async () => {
			await egress(endpointAt(url, OPTION), async () => {
				for (const [client, request] of Object.entries(CLIENTS)) expect(await request(), client).toMatch(/reached|connected/);
			});
		});
	});

	it("looks up a name below localhost as this machine's loopback, without a query of the name", async () => {
		holdReadsHosts([]);
		// A label over 63 characters has no DNS form, so a lookup that asked for this name would fail on every host, where some resolvers know a shorter one.
		const name = `${"reader".repeat(11)}.localhost`;
		expect((await dns.promises.lookup(name)).address).toMatch(/^(::1|127\.0\.0\.1)$/);
		const { promise, resolve } = Promise.withResolvers<unknown>();
		dns.lookup(name, (err, address) => resolve(err ?? address));
		expect(await promise).toMatch(/^(::1|127\.0\.0\.1)$/);
	});

	it("refuses the lookup of a name the config doesn't name, before a query leaves, and holds the lookup of one it does", async () => {
		holdReadsHosts(["localhost"]);
		expect(() => dns.lookup("elsewhere.example", () => undefined)).toThrow(ReadsHostRefused);
		expect(() => dns.promises.lookup("elsewhere.example")).toThrow(ReadsHostRefused);
		expect(() => lookup("elsewhere.example", () => undefined), "a named import of the lookup").toThrow(ReadsHostRefused);
		const refused = ((): ReadsHostRefused | undefined => {
			try {
				dns.lookup("elsewhere.example", () => undefined);
				return undefined;
			} catch (err) {
				return err instanceof ReadsHostRefused ? err : undefined;
			}
		})();
		expect(refused?.host, "a lookup states no port, so its refusal names the host alone").toBe("elsewhere.example");
		expect(refused?.port).toBeUndefined();
		expect((await dns.promises.lookup("localhost")).address).toMatch(/^(\[?::1\]?|127\.0\.0\.1)$/);
	});

	it("refuses the name of an address the config doesn't name, which a service lookup requests, and returns the whole of what a held lookup returns", async () => {
		holdReadsHosts([]);
		expect(() => dns.lookupService(ELSEWHERE, HTTP_PORT, () => undefined)).toThrow(ReadsHostRefused);
		expect(await refusedHost(async () => dns.promises.lookupService(ELSEWHERE, HTTP_PORT))).toBeInstanceOf(ReadsHostRefused);
		const service = await new Promise((resolve) => dns.lookupService("127.0.0.1", HTTP_PORT, (_err, hostname, service) => resolve({ hostname, service })));
		expect(service).toEqual(await dns.promises.lookupService("127.0.0.1", HTTP_PORT));
		const named = await new Promise((resolve) => dns.lookup("localhost", { family: 4 }, (_err, address, family) => resolve({ address, family })));
		expect(named).toEqual({ address: "127.0.0.1", family: 4 });
	});

	/** Each surface a resolver query leaves by, pointed at `server` as a process points its resolver at the server it reads. `forName`
	 *  makes the query of a name, `forAddress` the reverse query of an address; each returns what the query returns, so the gate's refusal
	 *  reaches the test as the error of the same call. */
	const RESOLVER_QUERIES: Record<string, (server: string) => { forName: (name: string) => Promise<unknown>; forAddress: (address: string) => Promise<unknown> }> = {
		"a dns.Resolver": (server) => {
			const resolver = new dns.Resolver(QUICK_QUERIES);
			resolver.setServers([server]);
			return {
				forName: (name) => {
					const { promise, resolve, reject } = Promise.withResolvers<unknown>();
					resolver.resolve4(name, (err, addresses) => (err === null ? resolve(addresses) : reject(err)));
					return promise;
				},
				forAddress: (address) => {
					const { promise, resolve, reject } = Promise.withResolvers<unknown>();
					resolver.reverse(address, (err, names) => (err === null ? resolve(names) : reject(err)));
					return promise;
				},
			};
		},
		"a dns.promises.Resolver": (server) => {
			const resolver = new dns.promises.Resolver(QUICK_QUERIES);
			resolver.setServers([server]);
			return { forName: (name) => resolver.resolve4(name), forAddress: (address) => resolver.reverse(address) };
		},
		"dns.promises' own resolver": (server) => {
			dns.promises.setServers([server]);
			return { forName: (name) => dns.promises.resolve4(name), forAddress: (address) => dns.promises.reverse(address) };
		},
	};

	it("refuses a resolver's query whose server the config doesn't name, which is the address its query datagram would leave for", async () => {
		holdReadsHosts(["nextcloud.example"]);
		for (const [surface, queries] of Object.entries(RESOLVER_QUERIES)) {
			const refusal = await refusedHost(() => queries(ELSEWHERE).forName("nextcloud.example"));
			expect(refusal, `${surface}'s query to a server off the list`).toBeInstanceOf(ReadsHostRefused);
			expect(refusal?.host, `${surface}: the refused host is the server the query leaves for, not the name it states`).toBe(ELSEWHERE);
			expect(refusal?.port, `${surface}: a server that states no port is the one DNS listens on`).toBe(DNS_PORT);
			expect(refusal?.refused, `${surface}: the destination the config's list must hold`).toEqual({ cause: "egress", destination: `${ELSEWHERE}:${DNS_PORT}`, block: "unlisted" });
			expect(refusal?.remedy).toEqual({ do: "edit", field: "readsHosts" });
		}
	});

	it("refuses a resolver's query for a name or address the config doesn't name, whichever end of the query is unlisted, and holds one it names", async () => {
		holdReadsHosts(["nextcloud.example"]);
		for (const [surface, queries] of Object.entries(RESOLVER_QUERIES)) {
			const asked = await refusedHost(() => queries(LOOPBACK_DNS).forName("elsewhere.example"));
			expect(asked?.host, `${surface}: the name the query states, held as the lookup of that name is`).toBe("elsewhere.example");
			expect(asked?.port, `${surface}: a query states no port beside the name it names`).toBeUndefined();
			const reversed = await refusedHost(() => queries(LOOPBACK_DNS).forAddress(ELSEWHERE));
			expect(reversed?.host, `${surface}: the address the reverse query states`).toBe(ELSEWHERE);
			expect(await refusedHost(() => queries(LOOPBACK_DNS).forName("nextcloud.example")), `${surface}: both ends of this query the config names`).toBeUndefined();
		}
	});

	/** The record types the test's DNS server replies to, as the wire states them. */
	const QUERY_TYPE = { A: 1, CNAME: 5, PTR: 12, TXT: 16 };
	/** The address the server's `A` reply states, a host the config doesn't name and which an address query ties. */
	const REPLIED_ADDRESS = "198.51.100.8";
	/** The reverse name of `REPLIED_ADDRESS`, which the config names so the test's `PTR` query for it is one the gate holds. */
	const IN_ADDR_REPLIED = "8.100.51.198.in-addr.arpa";
	/** The twelve octets of a DNS header, after which a message's question section opens. */
	const DNS_HEADER = 12;

	/** A query's question: the record type it states and where its section ends, which the reply echoes. A question's name is a list of
	 *  length-prefixed labels closed by the zero-length label, then its type and class follow. */
	function questionOf(query: Buffer): { end: number; type: number } {
		let at = DNS_HEADER;
		for (let label = query[at] ?? 0; label !== 0; label = query[at] ?? 0) at += label + 1;
		return { end: at + 5, type: query.readUInt16BE(at + 1) };
	}

	/** A DNS name as wire labels. */
	function wireName(name: string): Buffer {
		return Buffer.concat([...name.split(".").map((label) => Buffer.concat([Buffer.from([label.length]), Buffer.from(label, "utf8")])), Buffer.from([0])]);
	}

	/** The reply to a query: its header with the query's id, the query's question echoed, and one record of the type the query states,
	 *  named by a pointer to the query's own name so it always matches. */
	function replyTo(query: Buffer, rdata: Buffer): Buffer {
		const { end, type } = questionOf(query);
		const record = Buffer.alloc(12 + rdata.length);
		record.writeUInt16BE(0xc00c, 0);
		record.writeUInt16BE(type, 2);
		record.writeUInt16BE(1, 4);
		record.writeUInt32BE(0, 6);
		record.writeUInt16BE(rdata.length, 10);
		rdata.copy(record, 12);
		const header = Buffer.alloc(DNS_HEADER);
		query.copy(header, 0, 0, 2);
		header.writeUInt16BE(0x8000 | (query.readUInt16BE(2) & 0x0100), 2);
		header.writeUInt16BE(1, 4);
		header.writeUInt16BE(1, 6);
		return Buffer.concat([header, query.subarray(DNS_HEADER, end), record]);
	}

	/** The test's DNS server, on an unused port of this machine's loopback: it replies to each query with one record of the type the query
	 *  states - `REPLIED_ADDRESS` for an `A`, the text of `ELSEWHERE` for a `TXT`, and `elsewhere.example` for a `CNAME` or a `PTR`. It
	 *  holds no list and reads no config of its own: which of these the gate lets through is the gate's own decision. */
	async function startDnsServer(): Promise<{ port: number; close: () => Promise<void> }> {
		const socket = dgram.createSocket("udp4");
		socket.on("message", (query, peer) => {
			const { type } = questionOf(query);
			const rdata =
				type === QUERY_TYPE.A
					? Buffer.from(REPLIED_ADDRESS.split(".").map(Number))
					: type === QUERY_TYPE.TXT
						? Buffer.concat([Buffer.from([ELSEWHERE.length]), Buffer.from(ELSEWHERE)])
						: wireName("elsewhere.example");
			socket.send(replyTo(query, rdata), peer.port, peer.address, () => undefined);
		});
		const { promise, resolve } = Promise.withResolvers<void>();
		socket.bind(0, "127.0.0.1", resolve);
		await promise;
		const listened = socket.address();
		return { port: listened.port, close: () => new Promise((resolved) => socket.close(() => resolved())) };
	}

	it("records only the addresses a query returns, so a name or text another host states ties no connect", async () => {
		const dnsServer = await startDnsServer();
		try {
			holdReadsHosts(["admitted.example", IN_ADDR_REPLIED]);
			const server = `127.0.0.1:${dnsServer.port}`;
			/** One query of the test's resolver, each query a resolver of its own pointed at the test's server. */
			const queried = (query: (resolver: dns.promises.Resolver) => Promise<unknown>): Promise<unknown> => {
				const resolver = new dns.promises.Resolver(QUICK_QUERIES);
				resolver.setServers([server]);
				return query(resolver);
			};
			/** A connect to `host` the exit admits, read as the gate's refusal or as the attempt the gate let reach the network. */
			const refusedConnect = (host: string): Promise<ReadsHostRefused | undefined> =>
				egress(endpointOn({ host, port: 9999 }, OPTION), () => attempted(() => net.connect(9999, host)));
			await queried((resolver) => resolver.resolveCname("admitted.example"));
			expect(await refusedConnect("elsewhere.example"), "a CNAME's target, which the config doesn't name").toBeInstanceOf(ReadsHostRefused);
			await queried((resolver) => resolver.resolvePtr(IN_ADDR_REPLIED));
			expect(await refusedConnect("elsewhere.example"), "the owner a PTR names for the address the config's reverse name names").toBeInstanceOf(ReadsHostRefused);
			await queried((resolver) => resolver.resolveTxt("admitted.example"));
			expect(await refusedConnect(ELSEWHERE), "the address a TXT holds as its text").toBeInstanceOf(ReadsHostRefused);
			expect(hostResolvedTo(ELSEWHERE), "the TXT's text tied no address to the name the query stated").toBeUndefined();
			expect(hostResolvedTo("elsewhere.example"), "a PTR's owner and a CNAME's target tied nothing").toBeUndefined();
			const resolver = new dns.Resolver(QUICK_QUERIES);
			resolver.setServers([server]);
			const { promise, resolve, reject } = Promise.withResolvers<string[]>();
			resolver.resolve("admitted.example", (err, addresses) => (err === null ? resolve(addresses) : reject(err)));
			await promise;
			expect(hostResolvedTo(REPLIED_ADDRESS), "a `resolve` that states a callback and no type is the address query").toBe("admitted.example");
			Reflect.deleteProperty(globalThis, RESOLVED_MARK);
			await queried((resolver) => resolver.resolve4("admitted.example"));
			expect(await refusedConnect(REPLIED_ADDRESS), "the address an `A` reply states, which the gate ties to the name it queried").toBeUndefined();
			expect(hostResolvedTo(REPLIED_ADDRESS), "the address query's own reply is the tie").toBe("admitted.example");
		} finally {
			await dnsServer.close();
		}
	});

	it.runIf(TOKEN_TIES_AN_OFF_LOOPBACK_ADDRESS)("holds a connect by the address a held lookup resolved, which is the name the config names", async () => {
		holdReadsHosts([machine.name]);
		const { address } = await dns.promises.lookup(machine.name);
		expect(address, "the lookup of the name the config names is the lookup that ties the address to it").toBe(machine.address);
		const admitted = await egress(endpointOn({ host: machine.address, port: 9999 }, OPTION), () => attempted(() => net.connect(9999, machine.address)));
		expect(admitted, `the connect states ${machine.address}, which this process resolved for ${machine.name}`).toBeUndefined();
		expect(hostResolvedTo(machine.address)).toBe(machine.name);
	});

	it("stores nothing of a host it refuses: no connection, and no address tied to a name it refused to look up", async () => {
		holdReadsHosts(["nextcloud.example"]);
		const before = accepted;
		await withinEgressZone(async () => {
			await egress(endpointAt(url, OPTION), async () => expect(await refusedHost(() => fetch(url).then(text)), "loopback is held").toBeUndefined());
			await egress(endpointAt(ELSEWHERE_URL, OPTION), async () => expect(await refusedHost(() => fetch(ELSEWHERE_URL))).toBeInstanceOf(ReadsHostRefused));
			await egress(endpointAt("http://refused.test/", OPTION), () => expect(() => dns.promises.lookup("refused.test")).toThrow(ReadsHostRefused));
		});
		expect(accepted - before, "the refused requests opened no connection").toBe(0);
		expect(hostResolvedTo(ELSEWHERE), "a refused lookup tied no address to any name").toBeUndefined();
		expect(hostResolvedTo("refused.test"), "a refused lookup of a name stored no name").toBeUndefined();
	});

	/** The refusal the gate throws from `act`, or undefined where it admits the call. */
	const thrownBy = (act: () => unknown): unknown => {
		try {
			act();
			return undefined;
		} catch (err) {
			return err;
		}
	};
	/** An IPv6 address of another machine, from RFC 3849's documentation range. */
	const ELSEWHERE_V6 = "2001:db8::7";

	it("listens on every interface where the config lists no host, since the lookup of a literal address resolves no name", async () => {
		holdReadsHosts([]);
		const listening = net.createServer();
		await new Promise<void>((resolve, reject) => {
			listening.once("error", reject);
			listening.listen(0, "0.0.0.0", resolve);
		});
		expect(listening.address()).toMatchObject({ address: "0.0.0.0" });
		await new Promise<void>((resolve) => listening.close(() => resolve()));
	});

	it("refuses a TCP connection, a datagram and a fetch to an unlisted literal address, inside an exit for it", async () => {
		holdReadsHosts([]);
		for (const [type, host] of [
			["udp4", ELSEWHERE],
			["udp6", ELSEWHERE_V6],
		] as const) {
			const socket = dgram.createSocket(type);
			await egress(endpointOn({ host, port: 9999 }, OPTION), async () => {
				expect(await attempted(() => net.connect(9999, host)), `a TCP connection to ${host}`).toBeInstanceOf(ReadsHostRefused);
				expect(await refusedHost(() => fetch(`http://${type === "udp6" ? `[${host}]` : host}:9999/`)), `a fetch of ${host}`).toBeInstanceOf(ReadsHostRefused);
				expect(
					thrownBy(() => socket.send("held", 9999, host)),
					`a datagram to ${host}`,
				).toBeInstanceOf(ReadsHostRefused);
				expect(
					thrownBy(() => socket.send("held", 0, 4, 9999, host)),
					`part of a datagram to ${host}`,
				).toBeInstanceOf(ReadsHostRefused);
				expect(
					thrownBy(() => socket.connect(9999, host)),
					`a datagram socket's connect to ${host}`,
				).toBeInstanceOf(ReadsHostRefused);
			});
			socket.close();
		}
	});

	it("holds each datagram to the exit it is sent in, as it holds each request on a pooled connection", async () => {
		holdReadsHosts([]);
		const receiver = dgram.createSocket("udp4");
		await new Promise<void>((resolve) => receiver.bind(0, "127.0.0.1", resolve));
		const received: string[] = [];
		receiver.on("message", (message) => received.push(message.toString()));
		const to = receiver.address().port;
		const exit = endpointOn({ host: "127.0.0.1", port: to }, OPTION);
		const sender = dgram.createSocket("udp4");
		const connectedSender = dgram.createSocket("udp4");
		const sent = (send: (done: () => void) => void) => new Promise<void>((resolve) => send(() => resolve()));
		await egress(exit, () => sent((done) => connectedSender.connect(to, "127.0.0.1", done)));

		await withinEgressZone(async () => {
			const refusal = thrownBy(() => sender.send("outside", to, "127.0.0.1"));
			expect(refusal).toBeInstanceOf(EgressRefused);
			expect((refusal as EgressRefused).refused).toEqual({ cause: "egress", destination: `127.0.0.1:${to}`, block: "unlisted" });
			expect(thrownBy(() => sender.send("to this machine, which states no address", to))).toBeInstanceOf(EgressRefused);
			expect(thrownBy(() => connectedSender.send("outside, on a connected socket"))).toBeInstanceOf(EgressRefused);
			await egress(exit, async () => {
				await sent((done) => sender.send("admitted", to, "127.0.0.1", done));
				await sent((done) => connectedSender.send("admitted on a connected socket", done));
			});
		});
		await expect.poll(() => received).toEqual(["admitted", "admitted on a connected socket"]);
		for (const socket of [sender, connectedSender, receiver]) socket.close();
	});
});
