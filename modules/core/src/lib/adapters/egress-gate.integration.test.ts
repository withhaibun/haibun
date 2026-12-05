import http, { createServer, type Server } from "node:http";
import net from "node:net";
import { Worker } from "node:worker_threads";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { endpointAt } from "../domains/egress.js";
import { egress, EgressRefused, guardProcess, inEgressZone, WHOLE_PROCESS_MARK, withinEgressZone, workerGuard } from "./egress-gate.js";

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
			for (const refusal of await eachRefused()) expect(refusal.message).toContain(`a connection to 127.0.0.1:${port}`);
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
		const admitted = `the exit it is in admits endpoint 127.0.0.1:${port + 1} (${OPTION}) alone`;
		for (const refusal of await egress(elsewhere, eachRefused)) expect(refusal.message).toContain(admitted);
		for (const refusal of await withinEgressZone(() => egress(elsewhere, eachRefused))) expect(refusal.message).toContain(admitted);
	});

	it("names the code that opened a refused connection, and how to open it", async () => {
		const refusal = await withinEgressZone(() => refusalOf(rawConnection));
		expect(refusal?.message).toMatch(/opened by .*egress-gate\.integration\.test\.ts:\d+:\d+.* is refused: it is outside an exit\. Open it inside egress\(destination, act\)/);
	});

	it("refuses a connection to a socket file, which doesn't state a host and port", async () => {
		const refusal = await withinEgressZone(() => refusalOf(() => connected(() => net.connect("/a/socket/file/that/isnt/opened"))));
		expect(refusal?.message).toContain("a connection that doesn't state a host and port");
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

	it("installs the gate in its own isolate, so its connections are in the zone", async () => {
		guardProcess();
		const probe = `import net from "node:net"; import { parentPort } from "node:worker_threads"; const socket = net.connect(1, "127.0.0.1"); socket.on("error", (err) => parentPort.postMessage(err.constructor.name)); socket.on("connect", () => parentPort.postMessage("connected"));`;
		const worker = new Worker(new URL(`data:text/javascript,${encodeURIComponent(probe)}`), { execArgv: workerGuard() });
		const said = await new Promise<unknown>((resolve) => worker.once("message", resolve));
		await worker.terminate();
		expect(said).toBe(EgressRefused.name);
	});
});
