import { readdirSync, readFileSync } from "node:fs";
import { createServer, request } from "node:http";
import { connect } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { callerAt, openingOutsideCaveatRefusal, runInCall } from "../domains/capability-context.js";
import { CAVEAT_TYPE, CAVEATED_ACTION } from "../domains/caveats.js";
import { LOOPBACK_INTERFACE } from "../domains/local-origin.js";
import { listenHttpOn, listenOn } from "./listen.js";

/** The modules' sources, and the two places a bind of a port is made: this module, and the web server's listen. */
const MODULES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
const BINDS = [path.join("core", "src", "lib", "adapters", "listen.ts"), path.join("web-server-hono", "src", "adapters", "server-hono.ts")];
/** A bind of a server's port: a `listen` call whose first argument is a port. */
const BIND = /\.listen\(\s*(\d|port\b)/;

const sources = (dir: string): string[] =>
	readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const at = path.join(dir, entry.name);
		if (entry.isDirectory()) return entry.name === "node_modules" || entry.name === "build" ? [] : sources(at);
		return entry.name.endsWith(".ts") && !entry.name.includes(".test") ? [at] : [];
	});

const portRangeCaveat = { type: CAVEAT_TYPE.portRange, from: 8000, to: 8099 } as const;
const portRangeRefusal = openingOutsideCaveatRefusal({ action: CAVEATED_ACTION.listen, what: "a test's server", host: LOOPBACK_INTERFACE, port: 0 }, portRangeCaveat);

describe("a bind of a port (review C2, C12)", () => {
	it("binds where the call in force admits the listen, and returns the port it listens on", async () => {
		const server = createServer();
		const port = await listenOn(server, "a test's server", 0, LOOPBACK_INTERFACE);
		expect(port).toBeGreaterThan(0);
		await new Promise((resolve) => server.close(resolve));
	});

	it("is refused before it binds where a caveat of the call doesn't admit it", async () => {
		const server = createServer();
		const caveated = callerAt({ held: [CAVEATED_ACTION.listen], principal: "did:key:holder", caveats: [portRangeCaveat] });
		await expect(runInCall(caveated, () => listenOn(server, "a test's server", 0, LOOPBACK_INTERFACE))).rejects.toThrow(portRangeRefusal);
		expect(server.listening).toBe(false);
	});

	it("is made in this module and the web server's listen alone, so each bind is admitted", () => {
		const elsewhere = sources(path.join(MODULES)).flatMap((file) => {
			const relative = path.relative(MODULES, file);
			if (BINDS.includes(relative)) return [];
			return readFileSync(file, "utf8")
				.split("\n")
				.flatMap((line, at) => (BIND.test(line) ? [`${relative}:${at + 1}`] : []));
		});
		expect(elsewhere, "bind through listenOn").toEqual([]);
	});
});

/** The bytes a raw connection to `port` reads after it writes `sent`, until the server ends it. */
const readAfter = (port: number, sent: string): Promise<string> =>
	new Promise((resolve, reject) => {
		const socket = connect(port, LOOPBACK_INTERFACE, () => socket.write(sent));
		let read = "";
		socket.on("data", (chunk) => {
			read += chunk.toString();
		});
		socket.on("close", () => resolve(read));
		socket.on("error", reject);
	});

describe("an HTTP server bound through listenHttpOn", () => {
	it("responds to each request with its handler, on the port listenOn binds", async () => {
		const listener = await listenHttpOn("a test's server", 0, LOOPBACK_INTERFACE, (_request, response) => response.writeHead(204).end());
		const response = await fetch(`http://${LOOPBACK_INTERFACE}:${listener.port}/`);
		expect(response.status).toBe(204);
		await listener.close();
	});

	it("is refused before it binds where a caveat of the call doesn't admit it", async () => {
		const caveated = callerAt({ held: [CAVEATED_ACTION.listen], principal: "did:key:holder", caveats: [portRangeCaveat] });
		await expect(runInCall(caveated, () => listenHttpOn("a test's server", 0, LOOPBACK_INTERFACE, () => undefined))).rejects.toThrow(portRangeRefusal);
	});

	it("ends a malformed request's connection without a response", async () => {
		const listener = await listenHttpOn("a test's server", 0, LOOPBACK_INTERFACE, (_request, response) => response.writeHead(204).end());
		expect(await readAfter(listener.port, "NOT HTTP\r\n\r\n")).toBe("");
		await listener.close();
	});

	it("closes while a kept-alive connection is idle, and frees its port", async () => {
		const listener = await listenHttpOn("a test's server", 0, LOOPBACK_INTERFACE, (_request, response) => response.writeHead(204).end());
		await new Promise<void>((resolve, reject) => {
			request({ host: LOOPBACK_INTERFACE, port: listener.port, headers: { Connection: "keep-alive" } }, (response) => response.resume().on("end", resolve))
				.on("error", reject)
				.end();
		});
		await listener.close();
		const again = createServer();
		expect(await listenOn(again, "a test's server", listener.port, LOOPBACK_INTERFACE)).toBe(listener.port);
		await new Promise((resolve) => again.close(resolve));
	});
});
