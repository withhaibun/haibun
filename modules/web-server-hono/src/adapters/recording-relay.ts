/**
 * A recording relay: a listener on its own port that forwards each request unchanged to the origin it relays, and holds the request
 * and the response. The request keeps its `Host`, so the origin reads the relay's origin as where a peer reaches it. The response
 * passes to the requester as it arrives, so an event stream reaches a page through the relay, and the exchange is held once the
 * response ends. A body is held decoded from its content encoding, and an encoding the relay doesn't decode is refused before the
 * response passes, rather than held unread, since a value inside it wouldn't read in the exchange.
 */
import { createServer, request, type IncomingHttpHeaders, type IncomingMessage, type Server } from "node:http";
import { brotliDecompressSync, gunzipSync, inflateSync } from "node:zlib";
import { egress } from "@haibun/core/lib/adapters/egress-gate.js";
import { endpointAt } from "@haibun/core/lib/domains/egress.js";
import { heldExchange, heldExchanges, RELAY_BODY_BYTES, type TRelayedExchange } from "../domains/relay.js";
import { listenOn } from "@haibun/core/lib/adapters/listen.js";
import { LOOPBACK_INTERFACE } from "@haibun/core/lib/domains/local-origin.js";

/** The event a stream raises as it fails. */
const ERROR_EVENT = "error";
/** The decoders of each content encoding the relay reads, by its name. */
const DECODERS: Readonly<Record<string, (body: Buffer) => Buffer>> = { identity: (body) => body, gzip: gunzipSync, deflate: inflateSync, br: brotliDecompressSync };

/** The refusal for a body, of the request or the response named by `what`, larger than the bytes a relay records. */
export const bodyLargerThanRelayRefusal = (what: string, limit: number): string => `${what} is larger than ${limit} bytes, the most a relay records of one body`;

/** The refusal for a body whose decoded form is larger than the bytes a relay records. */
export const decodedBodyLargerRefusal = (encoding: string, limit: number): string =>
	`the body decoded from ${encoding} is larger than ${limit} bytes, the most a relay records of one body`;

/** The refusal for a content encoding the relay has no decoder for, so the body can't be recorded as text. */
export const undecodableEncodingRefusal = (encoding: string): string => `the relay can't decode the content encoding ${encoding}, so it can't record the body as text`;

/** A relay this process runs: its origin, the exchanges it holds, within `RELAY_EXCHANGES` and `RELAY_HOLD_MS`, and how it stops. */
export type TRecordingRelay = { readonly origin: string; readonly exchanges: readonly TRelayedExchange[]; close(): Promise<void> };

/** The headers of a message as text, each by its name, a header of several values joined. */
const headersOf = (headers: IncomingHttpHeaders): Record<string, string> =>
	Object.fromEntries(Object.entries(headers).flatMap(([name, value]) => (value === undefined ? [] : [[name, Array.isArray(value) ? value.join(", ") : value]])));

/** Reads a message's body whole, passing each piece to `passed` as it arrives. Refuses a body past `RELAY_BODY_BYTES` once the message
 *  ends, and doesn't hold its bytes past the bound. */
const bodyOf = (message: IncomingMessage, what: string, passed: (piece: Buffer) => void = () => undefined): Promise<Buffer> =>
	new Promise((resolve, reject) => {
		const pieces: Buffer[] = [];
		let bytes = 0;
		message.on("data", (piece: Buffer) => {
			bytes += piece.length;
			if (bytes <= RELAY_BODY_BYTES) pieces.push(piece);
			passed(piece);
		});
		message.on("end", () => (bytes > RELAY_BODY_BYTES ? reject(new Error(bodyLargerThanRelayRefusal(what, RELAY_BODY_BYTES))) : resolve(Buffer.concat(pieces))));
		message.on(ERROR_EVENT, reject);
	});

/** The decoder of each content encoding `headers` state, the last applied first. Throws for an encoding the relay doesn't decode. */
function decodersOf(headers: Record<string, string>): Array<[string, (body: Buffer) => Buffer]> {
	const stated = headers["content-encoding"];
	const encodings = (stated === undefined ? [] : stated.split(",")).map((encoding) => encoding.trim().toLowerCase()).filter((encoding) => encoding !== "");
	return encodings.reverse().map((encoding) => {
		const decode = DECODERS[encoding];
		if (decode === undefined) throw new Error(undecodableEncodingRefusal(encoding));
		return [encoding, decode];
	});
}

/** A body as text, decoded from each content encoding its headers state, the last applied first. Throws for an encoding the relay
 *  doesn't decode. */
export function decodedBody(body: Buffer, headers: Record<string, string>): string {
	const decoded = decodersOf(headers).reduce((held, [encoding, decode]) => {
		const opened = decode(held);
		if (opened.length > RELAY_BODY_BYTES) throw new Error(decodedBodyLargerRefusal(encoding, RELAY_BODY_BYTES));
		return opened;
	}, body);
	return decoded.toString("utf8");
}

/** Starts a relay on `port` of the loopback address in front of `target`, an origin. */
export async function startRecordingRelay(port: number, target: string): Promise<TRecordingRelay> {
	const forward = new URL(target);
	const forwardedTo = endpointAt(forward, "the origin a recording relay stands before");
	let exchanges: TRelayedExchange[] = [];
	let relayed = 0;
	const server: Server = createServer((incoming, outgoing) => {
		void (async () => {
			const requestBody = await bodyOf(incoming, "the request");
			const requestHeaders = headersOf(incoming.headers);
			const { method, url: path } = incoming;
			if (method === undefined || path === undefined) throw new Error("the relay received a request without a method or a path, so it can't forward the request");
			const answered = await new Promise<IncomingMessage>((resolve, reject) => {
				const sent = egress(forwardedTo, () => request({ host: forward.hostname, port: forward.port, method, path, headers: incoming.headers }, resolve));
				sent.on(ERROR_EVENT, reject);
				sent.end(requestBody);
			});
			const responseHeaders = headersOf(answered.headers);
			const status = answered.statusCode;
			if (status === undefined) throw new Error(`the origin ${target} sent a response without a status code, so the relay can't pass the response on`);
			decodersOf(responseHeaders);
			outgoing.writeHead(status, answered.headers);
			const responseBody = await bodyOf(answered, `the response of ${target}`, (piece) => outgoing.write(piece));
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
			relayed += 1;
			exchanges = heldExchanges(exchanges, heldExchange(parts, relayed), parts.at);
			outgoing.end();
		})().catch((err: unknown) => {
			// A response that began passing to the requester ends its connection, since its status was sent.
			if (outgoing.headersSent) return void outgoing.destroy(err instanceof Error ? err : new Error(String(err)));
			outgoing.writeHead(502, { "content-type": "text/plain" });
			outgoing.end(`the recording relay at ${origin} didn't relay the request: ${err instanceof Error ? err.message : String(err)}`);
		});
	});
	const listening = await listenOn(server, `the recording relay before ${target}`, port, LOOPBACK_INTERFACE);
	const origin = `http://${LOOPBACK_INTERFACE}:${listening}`;
	return {
		origin,
		get exchanges() {
			return exchanges;
		},
		close: () => new Promise<void>((resolve, reject) => server.close((err) => (err === undefined ? resolve() : reject(err)))),
	};
}
