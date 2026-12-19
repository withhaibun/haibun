import { createServer, request, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { bodyLargerThanRelayRefusal, decodedBody, decodedBodyLargerRefusal, startRecordingRelay, type TRecordingRelay, undecodableEncodingRefusal } from "./recording-relay.js";
import { RELAY_BODY_BYTES } from "../domains/relay.js";

const MARKER = "marker-7f3a";
/** What the origin read of the last request it received. */
let received: { headers: IncomingHttpHeaders; body: string } | undefined;
let origin: Server;
let target: string;
let relay: TRecordingRelay;
/** Ends the event stream the origin holds open, once the requester read its first event. */
let endStream: () => void = () => undefined;

beforeEach(async () => {
	origin = createServer((incoming, outgoing) => {
		const pieces: Buffer[] = [];
		incoming.on("data", (piece: Buffer) => pieces.push(piece));
		incoming.on("end", () => {
			received = { headers: incoming.headers, body: Buffer.concat(pieces).toString() };
			if (incoming.url === "/compressed") {
				outgoing.writeHead(200, { "content-encoding": "gzip", "content-type": "application/json" });
				outgoing.end(gzipSync(JSON.stringify({ held: MARKER })));
				return;
			}
			if (incoming.url === "/stream") {
				outgoing.writeHead(200, { "content-type": "text/event-stream" });
				outgoing.write(`data: ${MARKER}\n\n`);
				endStream = () => outgoing.end();
				return;
			}
			if (incoming.url === "/unread") {
				outgoing.writeHead(200, { "content-encoding": "zstd" });
				outgoing.end("bytes");
				return;
			}
			outgoing.writeHead(201, { "x-answer": "kept" });
			outgoing.end(`answered ${received.body}`);
		});
	});
	await new Promise<void>((resolve) => origin.listen(0, "127.0.0.1", resolve));
	target = `http://127.0.0.1:${(origin.address() as AddressInfo).port}`;
	relay = await startRecordingRelay(0, target);
});
afterEach(async () => {
	await relay.close();
	await new Promise<void>((resolve) => origin.close(() => resolve()));
	received = undefined;
});

/** Sends a request through the relay, as an instance's peer does, and returns its status, headers and body. */
const throughRelay = (path: string, body: string): Promise<{ status: number; headers: IncomingHttpHeaders; body: Buffer }> =>
	new Promise((resolve, reject) => {
		const sent = request(`${relay.origin}${path}`, { method: "POST", headers: { "content-type": "application/json", signature: "sig-1" } }, (answer) => {
			const pieces: Buffer[] = [];
			answer.on("data", (piece: Buffer) => pieces.push(piece));
			answer.on("end", () => resolve({ status: answer.statusCode ?? 0, headers: answer.headers, body: Buffer.concat(pieces) }));
		});
		sent.on("error", reject);
		sent.end(body);
	});

describe("a recording relay", () => {
	it("passes an event stream to the requester as it arrives, and holds the exchange once the stream ends", async () => {
		const first = await new Promise<string>((resolve, reject) => {
			const sent = request(`${relay.origin}/stream`, { method: "GET" }, (answer) => answer.once("data", (piece: Buffer) => resolve(piece.toString())));
			sent.on("error", reject);
			sent.end();
		});
		expect(first, "the event reaches the requester while the origin holds the stream open").toContain(MARKER);
		expect(relay.exchanges).toHaveLength(0);
		endStream();
		await expect.poll(() => relay.exchanges[0]?.responseBody).toContain(MARKER);
	});

	it("forwards a request unchanged with its Host, returns the response unchanged, and holds both", async () => {
		const answer = await throughRelay("/inbox", `{"note":"${MARKER}"}`);
		expect(answer.status).toBe(201);
		expect(answer.headers["x-answer"]).toBe("kept");
		expect(answer.body.toString()).toBe(`answered {"note":"${MARKER}"}`);
		expect(received?.headers.host, "the origin reads the relay's origin as where it is reached").toBe(new URL(relay.origin).host);
		expect(received?.headers.signature).toBe("sig-1");
		const [exchange] = relay.exchanges;
		expect(exchange).toMatchObject({ relay: relay.origin, method: "POST", path: "/inbox", status: 201, requestBody: `{"note":"${MARKER}"}` });
		expect(exchange?.requestHeaders.signature).toBe("sig-1");
		expect(exchange?.responseHeaders["x-answer"]).toBe("kept");
		expect(exchange?.text, "each part reads in the exchange's text").toContain(MARKER);
		expect(exchange?.text).toContain("signature: sig-1");
	});

	it("holds a compressed body decoded, and returns it to the requester as the origin sent it", async () => {
		const answer = await throughRelay("/compressed", "{}");
		expect(answer.headers["content-encoding"]).toBe("gzip");
		expect(relay.exchanges[0]?.responseBody, "a value inside a compressed body reads in its exchange").toBe(JSON.stringify({ held: MARKER }));
	});

	it("refuses to relay a body in an encoding it doesn't decode, rather than hold it unread", async () => {
		const answer = await throughRelay("/unread", "{}");
		expect(answer.status).toBe(502);
		expect(answer.body.toString()).toContain(undecodableEncodingRefusal("zstd"));
		expect(relay.exchanges).toHaveLength(0);
	});

	it("refuses to relay a body past the bytes it holds of a body, and doesn't hold the exchange", async () => {
		const answer = await throughRelay("/plain", "x".repeat(RELAY_BODY_BYTES + 1));
		expect(answer.status).toBe(502);
		expect(answer.body.toString()).toContain(bodyLargerThanRelayRefusal("the request", RELAY_BODY_BYTES));
		expect(relay.exchanges).toHaveLength(0);
	});
});

describe("a body's decoding", () => {
	it("refuses a body whose decoding holds more than the bytes a relay holds of a body", () => {
		expect(() => decodedBody(gzipSync(Buffer.alloc(RELAY_BODY_BYTES + 1)), { "content-encoding": "gzip" })).toThrow(decodedBodyLargerRefusal("gzip", RELAY_BODY_BYTES));
	});

	it("decodes each encoding a header lists, the last applied first", () => {
		const twice = gzipSync(gzipSync(MARKER));
		expect(decodedBody(twice, { "content-encoding": "gzip, gzip" })).toBe(MARKER);
		expect(decodedBody(Buffer.from(MARKER), {})).toBe(MARKER);
	});
});
