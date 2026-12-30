/**
 * Calls actuality's steps at the site that served the page. The adapter writes each call's envelope (JSON-RPC with the
 * place in actuality's sequence it acts under), signs it where the step requires authority, sends it with `fetch`, reads a
 * streamed response as NDJSON, and states a failure to reach the site as `ServerUnreachable`. Actuality allocates each act's
 * place. A group's first act states ACTION_BEGIN, so actuality allocates the group's place once its gate admits the act, and each
 * later act of the group acts under that place.
 */
import * as z from "zod";
import {
	ACTION_BEGIN,
	readNdjson,
	type TActualityId,
	type TRpcCall,
	type TRpcEnvelope,
	ServerUnreachable,
	answerBody,
	authorityFailed,
	parsedAnswer,
	refusalCarried,
	RefusedCall,
	streamRefusal,
	type TRpcRefusal,
} from "@haibun/core/lib/rpc-wire.js";
import type { TProveRequest } from "@haibun/core/lib/transport/ports.js";
import { fromThisProcess, handshakeAt, HostCalls } from "@haibun/core/lib/transport/adapters/rpc-call.js";
import { TRACE_SEQ_PATH, TracedSchema } from "@haibun/core/lib/domains/protocol.js";
import type { TConduit } from "../ports.js";
import { ownOrigin } from "./browser-address.js";
import type { TLink, TStreamChunk } from "../domains/links.js";

/** What the conduit reads of the page: the proof of a call of a method, the actuality the page reads, how long it waits
 *  for a response, and how it lets go of authority actuality refused. */
type TConduitSource = { prove(method: string): TProveRequest; actualityId(): TActualityId; responseTimeoutMs(): number; forgetAuthority(): void };

/** What the page holds of its calls, across its bundles: how many calls it numbered, so two calls on the page don't share
 *  an id, when the site last responded, and until when a read fails at once after a timeout. */
export type TConduitHeld = { issued: number; respondedAt: number | undefined; unreachableUntil: number };

/** Returns what a page holds of its calls before its first call. */
export const initialConduitHeld = (): TConduitHeld => ({ issued: 0, respondedAt: undefined, unreachableUntil: 0 });

/** How long after a read timed out each read fails at once. A page sends a read for each view, and each would otherwise wait
 *  out the timeout, where the page reads the device's store. After the interval, the next read is sent. */
export const UNREACHABLE_RETRY_AFTER_MS = 2_000;

/** A group's place: the response to the act that began the group, which states the place, or undefined before the group's first act. */
type TGroupPlace = { begun: Promise<number[] | undefined> | undefined };

/** What a call states as the place it acts under. */
type TUnder = TRpcEnvelope["under"];

/** The arguments a link's call states: a link without params calls its step without arguments, as an empty record. */
const argumentsOf = (link: TLink): Record<string, unknown> => (link.params === undefined ? {} : link.params);

/** What a link states of its call's envelope: the step, its arguments, whether it reads or acts, and the level it reads at where it states one. */
const statedBy = (link: TLink) => ({ method: link.method, params: argumentsOf(link), asks: link.asks, ...(link.readingAt === undefined ? {} : { readingAt: link.readingAt }) });

/** The conduit of a served page. `held` is what the page holds of its calls. `place` holds the place a group's calls act under,
 *  and is undefined for the page's own conduit, whose acts actuality places. */
export class LiveConduit implements TConduit {
	constructor(
		private readonly source: TConduitSource,
		private readonly held: TConduitHeld,
		private readonly basePath: string,
		private readonly place: TGroupPlace | undefined,
	) {}

	async follow<S extends z.ZodType>(link: TLink, why: string, schema: S, signal?: AbortSignal): Promise<z.output<S>> {
		const inReply = link.askedIn === undefined ? {} : { askedIn: link.askedIn };
		const { body } = await this.placed(link, async (under) => {
			const res = await this.post(link.method, { ...statedBy(link), under, ...inReply }, signal);
			return { res, body: await this.answerOf(link.method, res, why) };
		});
		return parsedAnswer(link.method, this.endpoint(), schema, body);
	}

	async followStream(link: TLink, onChunk: (chunk: TStreamChunk) => void, opts: { why: string; signal?: AbortSignal; onStart?: () => void }): Promise<void> {
		opts.onStart?.();
		const sent = (under: TUnder) => this.post(link.method, { ...statedBy(link), under, stream: true }, opts.signal);
		const { res } = await this.placed(link, async (under) => ({ res: await sent(under), body: undefined }));
		// A refused stream returns its refusal, as any refused call does.
		if (!res.ok) await this.answerOf(link.method, res, opts.why);
		if (!res.body) throw new Error(`${link.method}: stream RPC didn't return a body`);
		for await (const chunk of readNdjson<TStreamChunk>(res.body)) {
			if (chunk.error) throw this.refusedBy(streamRefusal(chunk)) ?? new Error(chunk.error);
			onChunk(chunk);
		}
	}

	/** The absolute address the conduit's calls are sent to. */
	private endpoint(): string {
		return new URL(`${this.basePath}/`, ownOrigin()).href;
	}

	/** The calls of the site under the actuality the page reads. */
	private host(): HostCalls {
		return new HostCalls(this.endpoint(), this.source.actualityId(), fromThisProcess);
	}

	async sign(link: TLink): Promise<TRpcCall> {
		return await this.host().built({ ...statedBy(link), id: this.nextRpcId() }, this.source.prove(link.method));
	}

	group<T>(_why: string, fn: (g: TConduit) => Promise<T>): Promise<T> {
		return fn(new LiveConduit(this.source, this.held, this.basePath, { begun: undefined }));
	}

	/** Sends a call under its place. A read, and a call outside a group, doesn't act under a place, since actuality doesn't record a read
	 *  and places a page's own act. A group's first act states ACTION_BEGIN, and the group's place is the parent of the step path its
	 *  response states. An act sent while that response is pending waits for it, and an act after a first act that didn't state a path
	 *  begins the group again. */
	private async placed<R extends { body: unknown }>(link: TLink, send: (under: TUnder) => Promise<R>): Promise<R> {
		const group = this.place;
		if (link.asks === "read" || group === undefined) return send(undefined);
		const waited = group.begun;
		if (waited === undefined) {
			const sent = send(ACTION_BEGIN);
			group.begun = sent.then(({ body }) => TracedSchema.safeParse(body).data?.[TRACE_SEQ_PATH].slice(0, -1)).catch(() => undefined);
			return sent;
		}
		const place = await waited;
		if (place !== undefined) return send(place);
		if (group.begun === waited) group.begun = undefined;
		return this.placed(link, send);
	}

	// Writes every request: the envelope, the headers (signed where the step requires authority) and the POST.
	private async post(method: string, envelope: Omit<TRpcEnvelope, "id" | "actualityId">, signal?: AbortSignal): Promise<Response> {
		// The proof covers the absolute address of the request. A proof over a relative path doesn't state the destination,
		// and the host checks the absolute address it receives.
		const base = this.endpoint();
		// A host that receives a request and doesn't respond looks the same as an unreachable host, so a request the page
		// waits on is bounded at the timeout, beside the caller's own signal where it states one: a read by the timeout, and
		// an act by the handshake sent at the timeout. A stream, which stays open while actuality writes to it, carries the
		// caller's signal alone.
		const awaited = envelope.stream !== true;
		// Within the retry interval of a timed-out read, a read fails at once with that timeout. Each of a page's views would
		// otherwise wait out the timeout separately. An act is sent regardless, since a reader requested it. The timer is
		// allocated after this check, so a read that isn't sent doesn't allocate one.
		if (awaited && envelope.asks !== "act" && Date.now() < this.held.unreachableUntil)
			throw new ServerUnreachable(base, new Error("a read of this server timed out within the last interval"));
		const host = this.host();
		const stated = { ...envelope, id: this.nextRpcId() };
		const prove = this.source.prove(method);
		const timeoutMs = this.source.responseTimeoutMs();
		const acting = awaited && envelope.asks === "act";
		// A read fails at the timeout. An act that passes the timeout sends the handshake: a host that responds to it is running
		// the act, which can take longer than a read, so the act continues until it ends or the caller's signal stops it; a host
		// that doesn't respond is unreachable, and the act is stopped.
		const timeout = awaited && !acting ? AbortSignal.timeout(timeoutMs) : undefined;
		const unanswered = acting ? new AbortController() : undefined;
		const signals = [signal, timeout, unanswered?.signal].filter((one): one is AbortSignal => one !== undefined);
		const bounded = signals.length === 0 ? undefined : signals.length === 1 ? signals[0] : AbortSignal.any(signals);
		const check = unanswered === undefined ? undefined : setTimeout(() => void handshakeAt(base, fromThisProcess, timeoutMs, signal).catch(() => unanswered.abort()), timeoutMs);
		try {
			const res = await host.sent(stated, prove, bounded);
			// The timeout bounds the whole response, so an awaited request's body is read here, where a body still arriving at
			// the timeout fails as a failure to reach the host.
			const answered = awaited ? new Response(await res.arrayBuffer(), { status: res.status, statusText: res.statusText, headers: res.headers }) : res;
			this.held.respondedAt = Date.now();
			this.held.unreachableUntil = 0;
			return answered;
		} catch (err) {
			// The caller stopped the request, so the failure doesn't state whether the host is reachable.
			if (signal?.aborted) throw err;
			// The host responded that it is starting, so it isn't unreachable.
			if (err instanceof RefusedCall) throw err;
			// Only a timeout withholds later reads. A request the network refuses fails at once, so the next read doesn't delay
			// the page, and that read finds a host that recovered.
			if (timeout?.aborted === true || unanswered?.signal.aborted === true) this.held.unreachableUntil = Date.now() + UNREACHABLE_RETRY_AFTER_MS;
			throw new ServerUnreachable(host.addressOf(method), err);
		} finally {
			clearTimeout(check);
		}
	}

	/** Returns actuality's response to a call, or throws the refusal it states, after what the page was doing, `why`, so a reader
	 *  of the refusal reads what the page tried as well as why actuality refused it. Authority that actuality refused as failing
	 *  verification, as revoked or lapsed authority is, is let go, so later calls are made without it. */
	private async answerOf(method: string, res: Response, why: string): Promise<unknown> {
		try {
			return await answerBody(method, res);
		} catch (err) {
			const refusal = refusalCarried(err);
			throw this.refusedBy(refusal === undefined ? undefined : { ...refusal, error: `${why}: ${refusal.error}` }) ?? err;
		}
	}

	/** Returns the error of a call actuality refused with `refusal`, or undefined where it states none. The page forgets the authority a refusal states as failing. */
	private refusedBy(refusal: TRpcRefusal | undefined): RefusedCall | undefined {
		if (refusal === undefined) return undefined;
		if (authorityFailed(refusal)) this.source.forgetAuthority();
		return new RefusedCall(refusal);
	}

	private nextRpcId(): string {
		this.held.issued += 1;
		return `rpc-${this.held.issued}-${Date.now().toString(36)}`;
	}
}
