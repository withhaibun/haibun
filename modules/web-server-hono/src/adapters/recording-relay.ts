/**
 * A recording relay: a listener on its own port that forwards each request unchanged to the origin it relays, and holds the request
 * and the response. The request keeps its `Host`, so the origin reads the relay's origin as where a peer reaches it. A body is held
 * decoded from its content encoding, and an encoding the relay doesn't decode is refused rather than held unread, since a value inside
 * it wouldn't read in the exchange.
 */
import { createServer, request, type IncomingHttpHeaders, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { brotliDecompressSync, gunzipSync, inflateSync } from "node:zlib";
import { heldExchange, type TRelayedExchange } from "../domains/relay.js";

/** The event a stream raises as it fails. */
const ERROR_EVENT = "error";
/** The decoders of each content encoding the relay reads, by its name. */
const DECODERS: Readonly<Record<string, (body: Buffer) => Buffer>> = { identity: (body) => body, gzip: gunzipSync, deflate: inflateSync, br: brotliDecompressSync };

/** A relay this process runs: its origin, the exchanges it held, and how it stops. */
export type TRecordingRelay = { readonly origin: string; readonly exchanges: readonly TRelayedExchange[]; close(): Promise<void> };

/** The headers of a message as text, each by its name, a header of several values joined. */
const headersOf = (headers: IncomingHttpHeaders): Record<string, string> =>
	Object.fromEntries(Object.entries(headers).flatMap(([name, value]) => (value === undefined ? [] : [[name, Array.isArray(value) ? value.join(", ") : value]])));

/** Reads a message's body whole. */
const bodyOf = (message: IncomingMessage): Promise<Buffer> =>
	new Promise((resolve, reject) => {
		const pieces: Buffer[] = [];
		message.on("data", (piece: Buffer) => pieces.push(piece));
		message.on("end", () => resolve(Buffer.concat(pieces)));
		message.on(ERROR_EVENT, reject);
	});

/** A body as text, decoded from each content encoding its headers state, the last applied first. Throws for an encoding the relay
 *  doesn't decode. */
export function decodedBody(body: Buffer, headers: Record<string, string>): string {
	const stated = headers["content-encoding"];
	const encodings = (stated === undefined ? [] : stated.split(",")).map((encoding) => encoding.trim().toLowerCase()).filter((encoding) => encoding !== "");
	const decoded = encodings.reverse().reduce((held, encoding) => {
		const decode = DECODERS[encoding];
		if (decode === undefined) throw new Error(`the relay doesn't decode the content encoding ${encoding}, so a value inside the body wouldn't read in its exchange`);
		return decode(held);
	}, body);
	return decoded.toString("utf8");
}

/** Starts a relay on `port` of the loopback address in front of `target`, an origin. */
export async function startRecordingRelay(port: number, target: string): Promise<TRecordingRelay> {
	const forward = new URL(target);
	const exchanges: TRelayedExchange[] = [];
	const server: Server = createServer((incoming, outgoing) => {
		void (async () => {
			const requestBody = await bodyOf(incoming);
			const requestHeaders = headersOf(incoming.headers);
			const { method, url: path } = incoming;
			if (method === undefined || path === undefined) throw new Error("the request is refused: an HTTP request states its method and its path");
			const answered = await new Promise<IncomingMessage>((resolve, reject) => {
				const sent = request({ host: forward.hostname, port: forward.port, method, path, headers: incoming.headers }, resolve);
				sent.on(ERROR_EVENT, reject);
				sent.end(requestBody);
			});
			const responseBody = await bodyOf(answered);
			const responseHeaders = headersOf(answered.headers);
			const status = answered.statusCode;
			if (status === undefined) throw new Error(`the response of the origin ${target} is refused: an HTTP response states its status`);
			const parts = {
				relay: origin,
				method,
				path,
				requestHeaders,
				requestBody: decodedBody(requestBody, requestHeaders),
				status,
				responseHeaders,
				responseBody: decodedBody(responseBody, responseHeaders),
				at: Date.now(),
			};
			exchanges.push(heldExchange(parts, exchanges.length + 1));
			outgoing.writeHead(status, answered.headers);
			outgoing.end(responseBody);
		})().catch((err: unknown) => {
			outgoing.writeHead(502, { "content-type": "text/plain" });
			outgoing.end(`the recording relay at ${origin} didn't relay the request: ${err instanceof Error ? err.message : String(err)}`);
		});
	});
	await new Promise<void>((resolve, reject) => {
		server.once(ERROR_EVENT, reject);
		server.listen(port, "127.0.0.1", resolve);
	});
	const listening: AddressInfo | string | null = server.address();
	if (listening === null || typeof listening === "string") throw new Error(`the recording relay on port ${port} doesn't listen on a TCP port`);
	const origin = `http://127.0.0.1:${listening.port}`;
	return { origin, exchanges, close: () => new Promise<void>((resolve, reject) => server.close((err) => (err === undefined ? resolve() : reject(err)))) };
}
