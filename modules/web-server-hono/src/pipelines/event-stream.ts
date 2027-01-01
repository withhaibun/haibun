/**
 * A server's event stream and the `/rpc` calls it carries. The stream sends each of actuality's events to every follower
 * that may read at the event's level, awaiting each write, and ends a follower past a named count of writes in flight.
 * A call reaches each handler of the transport under the request it arrived in, whose proof covers its bytes.
 */
import { getAuthority } from "@haibun/core/lib/domains/session-authority.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { EventEmitter } from "events";
import * as z from "zod";
import { stream, streamSSE } from "hono/streaming";
import type { IEventLogger } from "@haibun/core/lib/steps/ports.js";
import { truncateForLog, errorDetail } from "@haibun/core/lib/domains/util.js";
import type { StepRegistry } from "@haibun/core/lib/step-registry.js";
import { streamContext, streamOver, type TStreamChunk } from "@haibun/core/lib/step-stream-context.js";
import {
	ACTUALITY_HEADER,
	actualityRefusal,
	actualityUnstated,
	authorityFailed,
	callAgain,
	callFailed,
	CORRECT_REQUEST,
	responseTooLarge,
	rpcRefusalSaid,
	REFUSED_CALL_STATUS,
	REFUSED_INVOCATION,
	SSE_ROUTE,
	RpcRefusalSchema,
	RpcEnvelopeSchema,
	type TRpcRefusal,
} from "@haibun/core/lib/rpc-wire.js";
import type { TRuntime } from "@haibun/core/lib/world.js";
import type { THaibunEvent, TLogEvent } from "@haibun/core/lib/domains/protocol.js";
import { serializedEvent } from "@haibun/core/lib/steps/derivations/serialized-event.js";
import { FOLLOWS_THE_RUN, recordsCall, mayReadAt } from "@haibun/core/lib/domains/actions.js";
import type { AccessLevel } from "@haibun/core/lib/domains/resources.js";
import { pathParam } from "../domains/web-server.js";
import type { IWebServer, TAuthorizedRequest, TCapabilityVerifier } from "../ports.js";
import { audienceScopeOf, type IStepTransport, type ITransport, type TCallScope, type TMessageHandler } from "../domains/transport.js";
import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { instructed } from "@haibun/core/lib/domains/refusal-terms.js";
import { RECORD_ROUTE } from "@haibun/core/lib/domains/resource-identity.js";
import { ROUTE } from "../domains/web-server.js";
import type { TRoutePurpose } from "../ports.js";
import { follower } from "../machines/follower.js";

/** What the transport reads of a call before a handler reads all of it: whether it streams, what it requests, and its arguments, which a
 *  scoped path's guard reads. */
const RpcRouteSchema = RpcEnvelopeSchema.pick({ stream: true, asks: true })
	.partial()
	.extend({ method: RpcEnvelopeSchema.shape.method, params: RpcEnvelopeSchema.shape.params })
	.loose();
/** The path of a call to a step, under the route that serves the calls. */
const RPC_CALL_PATH = "/rpc/:_method";

/** The refusal a result states, where it refuses its call. */
const resultRefusal = (result: unknown) => RpcRefusalSchema.safeParse(result).data;

/** Payload Too Large: a result too long to serialize. */
const TOO_LARGE = 413;
const SERVICE_UNAVAILABLE = 503;
/** The refusal of a call that arrived while the instance serves none: before its steps are registered, or as it closes. */
const unserved = (method: string): TRpcRefusal => callFailed(method, "this instance isn't serving calls, since it's starting or closing", callAgain(method));

/** What an event stream reads: the server that mounts its routes, the events hub that logs it, actuality's runtime, the
 *  verifier of each request's authority, and how many writes may be in flight to one follower before it ends. */
type TEventStreamParts = { webserver: IWebServer; eventLogger: IEventLogger; runtime: TRuntime; verifier: TCapabilityVerifier; writesInFlight: number };

export class SSETransport implements ITransport, IStepTransport {
	readonly name = "SSETransport";
	private hub = new EventEmitter();
	private messageHandlers: TMessageHandler[] = [];
	/** The registry this transport dispatches through, which states which methods are reads. */
	private registry?: StepRegistry;

	constructor(private readonly parts: TEventStreamParts) {
		this.hub.setMaxListeners(0);
		this.followRoute();
		this.callRoute();
	}

	private followRoute(): void {
		const { webserver, eventLogger, runtime, verifier } = this.parts;
		webserver.addRoute("get", SSE_ROUTE, { description: "Server-Sent Events stream for live framework events", service: true }, async (c) => {
			const authority = await verifier.allowing(c, FOLLOWS_THE_RUN);
			if (authority instanceof Response) return authority;
			// Following is what the request names; which events it is sent is bounded by the reads its caller holds.
			const { held, audience } = authority;
			// A follower states the actuality it follows, and the stream ends once this instance holds another.
			const following = c.req.header(ACTUALITY_HEADER);
			if (!following) return c.json(actualityUnstated, 400);
			const notFollowing = actualityRefusal(following, runtime.actualityId);
			if (notFollowing) return c.json(notFollowing, 400);
			eventLogger.debug("SSE Client connected");
			return await streamSSE(c, async (sseStream) => {
				// The stream's first bytes, an SSE comment a reader skips, open the follower's stream at once: a server sends a response's
				// head with its first chunk, so a quiet actuality would otherwise leave a page that follows it waiting to open.
				await sseStream.write(": following\n\n");
				// The stream announces what happens from here: what happened before is in the graph, which a connecting page
				// reads, so the stream doesn't replay it. A follower receives each announcement its read level allows, so one
				// holding an unrestricted read follows the public part of actuality. The stream ends once the follower leaves, once
				// the authority it follows under lapses, once it holds more writes than it read, or once this instance holds
				// another actuality; connecting again under a revoked or expired delegation is refused.
				const followed = new AbortController();
				const counted = follower(this.parts.writesInFlight);
				let writing = Promise.resolve();
				const handler = (data: string, level: AccessLevel) => {
					if (runtime.actualityId !== following) return followed.abort(`this instance is now running actuality ${runtime.actualityId}, not the one this stream follows`);
					// An event doesn't state the audience its record is posted in, so a follower confined to an audience receives the unrestricted and
					// opened events alone.
					if (!mayReadAt(held, level, audience, () => false)) return;
					const sent = counted.sent();
					if (!sent.kept) return followed.abort(sent.reason);
					writing = writing
						.then(() => sseStream.writeSSE({ data, event: "message" }))
						.then(counted.written, (e: unknown) => followed.abort(`a write to the follower failed: ${errorDetail(e)}`));
				};
				this.hub.on("event", handler);
				sseStream.onAbort(() => followed.abort("the follower left"));
				verifier.endWhenLapsed(authority.restsOn, followed.signal, (reason) => followed.abort(reason));
				await new Promise((resolve) => followed.signal.addEventListener("abort", resolve, { once: true }));
				this.hub.off("event", handler);
				eventLogger.debug(`SSE follower ended: ${String(followed.signal.reason)}`);
			});
		});
	}

	private callRoute(): void {
		const purpose = { service: true, holdsTurn: true } as const;
		this.parts.webserver.addRoute(ROUTE.post, RPC_CALL_PATH, { description: "JSON-RPC dispatch for stepper methods", ...purpose }, (c) => this.called(c, undefined));
		// X-DECISION: a capability narrowed to a record's address is invoked at or under that address, so the calls are served below it too. The path confines nothing itself: the
		// authority states the record that the capability's target names, and a caller whose capability isn't narrowed reads there what it reads at the first route.
		const underRecord = "JSON-RPC dispatch under a record's address, for a caller whose delegation names that record";
		this.parts.webserver.addRoute(ROUTE.post, `${RECORD_ROUTE}${RPC_CALL_PATH}`, { description: underRecord, ...purpose }, (c) => this.called(c, undefined));
	}

	/** Serves the `/rpc` calls under `path`, each held to the scope's guard before it is dispatched, as the `/rpc` route dispatches its
	 *  own, and each reading within the audience the path names. */
	scopedCalls(path: string, purpose: TRoutePurpose, scope: TCallScope): void {
		// A capability over an audience this path names confines its holder to that audience on every path. Without an authority, a request
		// doesn't present a capability.
		getAuthority(this.parts.runtime)?.registerAudienceScope(path, audienceScopeOf(path, scope.audience));
		this.parts.webserver.addRoute(ROUTE.post, `${path}${RPC_CALL_PATH}`, { ...purpose, service: true, holdsTurn: true }, (c) => this.called(c, scope));
	}

	/** Dispatches the call a request carries, held first to the guard of the scope a scoped path states, and read within its audience. */
	private async called(c: Context, scope: TCallScope | undefined): Promise<Response> {
		const { eventLogger } = this.parts;
		const method = pathParam(c, "_method");
		// The body is read once, as the bytes that arrived, and what the request requests is read from those same bytes: a
		// proof covers a digest of what was sent, so parsing a second reading would leave what is checked and what is
		// dispatched two different things.
		let body: string;
		let data: unknown;
		let envelope: z.infer<typeof RpcRouteSchema>;
		try {
			body = await c.req.text();
			data = JSON.parse(body);
			envelope = RpcRouteSchema.parse(data);
		} catch (e) {
			return this.refuse(c, callFailed(method, `the request's body isn't a JSON-RPC call: ${errorDetail(e)}`, CORRECT_REQUEST), 400);
		}
		// The path names the method a proof covers and a guard holds, and the body names the method dispatched, so a call whose two differ
		// is refused: otherwise a call proved and guarded under one method would run another.
		if (envelope.method !== method) {
			const mismatch = `the request's body calls ${envelope.method}, but the request's path names ${method}`;
			return this.refuse(c, callFailed(method, mismatch, instructed("call the same method in the request's path and in its body")), 400);
		}
		const request: TAuthorizedRequest = { headers: c.req.header(), method: c.req.method, url: c.req.url, body };
		const audience = scope === undefined ? undefined : scope.audience(c.req.param());
		if (scope !== undefined) {
			const refused = await scope.guard({ method, params: envelope.params, path: c.req.param() });
			if (refused !== undefined) return c.json(refused, REFUSED_INVOCATION);
		}

		// A streamed call opens an NDJSON response and runs the same dispatcher inside `streamContext`. A step's action reads
		// the request's emit callback from the context and sends chunks as it runs; the dispatch's result, success or
		// refusal, lands on the seqPath through the lifecycle events. One handler path: one dispatcher, one error contract.
		if (envelope.stream === true) {
			c.header("Content-Type", MEDIA_TYPE.ndjson);
			return stream(c, async (s) => {
				const stopped = new AbortController();
				s.onAbort(() => stopped.abort());
				const writeChunk = async (chunk: TStreamChunk | TRpcRefusal) => {
					await s.write(new TextEncoder().encode(`${JSON.stringify(chunk)}\n`));
				};
				// Hono's stream keeps the order of the NDJSON writes; an action's synchronous emit doesn't carry the stream's
				// backpressure, which isn't an action's concern.
				const emit = (chunk: TStreamChunk) => void writeChunk(chunk);
				await streamContext.run(streamOver(emit, stopped), async () => {
					const result = await this.handleMessage(data, request, audience);
					if (result === undefined) return await writeChunk(unserved(method));
					// A dispatch that succeeded sent its content through the stream already, so its products aren't sent again. A
					// refusal ends the stream as its last record, whole, so its reader holds its cause and its remedy; the lifecycle events carry the
					// canonical record on the seqPath.
					const refused = resultRefusal(result);
					if (refused) await writeChunk(refused);
				});
			});
		}

		// A step declared a read is served without a line of its own here, since a page following a run reads it on every
		// announcement.
		if (!this.servesARead(method, envelope.asks)) eventLogger.debug(`RPC: ${JSON.stringify(truncateForLog(data, 0))}`);
		const result = await this.handleMessage(data, request, audience);
		if (result === undefined) return this.refuse(c, unserved(method), SERVICE_UNAVAILABLE);
		// A request whose presented authority failed is refused as forbidden, which differs from a call refused for lack of
		// a capability it didn't present.
		const refused = resultRefusal(result);
		const status = !refused ? 200 : authorityFailed(refused) ? REFUSED_INVOCATION : REFUSED_CALL_STATUS;
		try {
			return c.json(result, status);
		} catch (serializeErr) {
			// V8 raises RangeError where JSON.stringify would build a string longer than about 512MB. A structured error
			// takes the place of an unhandled throw, which would stall the client's fetch.
			return this.refuse(c, responseTooLarge(method, errorDetail(serializeErr)), TOO_LARGE);
		}
	}

	/** Sends an event to each follower that may read at its level. The event's text is the one the events hub serialized,
	 *  so an event is serialized once for every transport. An event that doesn't serialize is sent as a record of its
	 *  drop, so the stream continues. */
	public sendEvent(event: THaibunEvent): void {
		if (this.hub.listenerCount("event") === 0) return;
		// EventLogger.emit states every event's level, and a follower receives the events its read level allows.
		if (event.accessLevel === undefined)
			throw new Error(`SSETransport.sendEvent can't send an event that has no access level. Emit the event through EventLogger.emit, which sets one.`);
		this.hub.emit("event", this.payloadOf(event), event.accessLevel);
	}

	private payloadOf(event: THaibunEvent): string {
		try {
			return `{"type":"event","event":${serializedEvent(event)}}`;
		} catch (err) {
			// JSON.stringify throws for a text longer than V8's limit, around 512MB. The record of the drop keeps the stream open.
			const { id, timestamp, kind, accessLevel } = event;
			const message = `the ${kind} event ${id} was dropped from the stream because it couldn't be serialized: ${errorDetail(err)}`;
			this.parts.eventLogger.error(message);
			return JSON.stringify({ type: "event", event: { id, timestamp, source: "haibun", kind: "log", level: "error", accessLevel, message } satisfies TLogEvent });
		}
	}

	public onMessage(handler: TMessageHandler) {
		this.messageHandlers.push(handler);
	}

	/** Holds the registry the transport's calls dispatch through, which states which methods are reads, so serving one isn't
	 *  narrated as an act of actuality. */
	attach(registry: StepRegistry): void {
		this.registry = registry;
	}

	/**
	 * Whether a call reads actuality rather than acting upon it. Reading actuality isn't an act of actuality, which is why a read
	 * sent into a running instance doesn't write a record and doesn't announce a step. Narrating that a read was served
	 * would be the same fact by another route: a view reading at a level that carried the line would read actuality again
	 * for its own reading, and each such read would be served, narrated and read again without end.
	 */
	private servesARead(method: string, asks: "read" | "act" | undefined): boolean {
		const tool = this.registry?.get(method);
		return tool !== undefined && !recordsCall(tool.descriptor, asks);
	}

	/** Clears the handlers as the server closes. */
	detach(): void {
		this.messageHandlers = [];
	}

	/** Responds with a refusal the transport makes itself, which no dispatch logged. */
	private refuse(c: Context, refusal: TRpcRefusal, status: ContentfulStatusCode): Response {
		this.parts.eventLogger.error(rpcRefusalSaid(refusal));
		return c.json(refusal, status);
	}

	private async handleMessage(data: unknown, request: TAuthorizedRequest, audience: string | undefined): Promise<unknown> {
		for (const handler of this.messageHandlers) {
			const result = await handler(data, request, audience);
			if (result !== undefined) return result;
		}
		return undefined;
	}
}
