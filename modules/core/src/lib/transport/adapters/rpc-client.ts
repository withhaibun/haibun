import * as z from "zod";
import { stripTrailingSlash } from "../../domains/local-origin.js";
import { RefusalError } from "../../domains/refusal-terms.js";
import { errorDetail } from "../../domains/util.js";
import { backoffMs } from "../../domains/pacing.js";
import { callArgumentsAt, callBounds, callConfinement, callWriteLevel, readingAt } from "../../domains/capability-context.js";
import {
	parsedAnswer,
	RPC_CALL_FAILED,
	ACTION_BEGIN,
	isConnectionRefused,
	mayHaveRunRefusal,
	RefusedCall,
	provesNothing,
	readNdjson,
	readRpcAnswer,
	rpcRefusalSaid,
	type TActualityId,
	type TRpcRefusal,
	type THandshake,
	type TRpcCall,
} from "../domains/rpc-wire.js";
import type { TProveRequest } from "../ports.js";
import { RELOAD } from "../../domains/refusal-terms.js";
import { CALL_TIMEOUT_MS, handshakeAt, HostCalls, rpcCallId, sendToHost, type TStatedCall } from "./rpc-call.js";
import type { TRequestSigner } from "../../domains/authority-types.js";

/**
 * rpc-client is the client for a haibun host's RPC transport (web-server-hono's event stream adapter).
 *
 * It centralises signed invocation, the path a call acts under, timeouts, retry with backoff and streaming NDJSON parsing.
 * A call that invokes an action is signed over the request it sends, and each send of one call is signed anew over the same
 * bytes, which state one call id. A call that doesn't invoke one is sent unsigned. A
 * caller in a feature step passes that step's path. An external caller passes undefined, and the server dispatches the
 * call at a path rooted at its own hostId, as the MCP dispatch path does.
 */

type RpcClientConfig = {
	/** Base URL of the main host (e.g. "http://localhost:8223"). */
	baseUrl: string;
	/** Signs a call that invokes an action with the authority this process holds at the host. */
	sign?: TRequestSigner;
	/** How long a call waits, how often it is sent, and the delay before its first retry. */
	timing: TCallTiming;
	/** The fetch a call is sent through: the composition root's, or a test's. A client is given one, so the caller chooses the path of
	 *  its requests (review C13). */
	fetchImpl: typeof fetch;
};

/** How long a call waits, in ms, before it aborts; how often a call is sent; and the delay, in ms, before its first retry, which
 *  each later retry doubles up to `RETRY_MOST_MS`. */
export type TCallTiming = { timeoutMs: number; maxAttempts: number; baseDelayMs: number };
/** The timing of a call to a host: `CALL_TIMEOUT_MS` before it aborts, and three attempts, the first retry 250 ms after the first. */
export const HOST_CALL_TIMING: TCallTiming = { timeoutMs: CALL_TIMEOUT_MS, maxAttempts: 3, baseDelayMs: 250 };
const RETRY_MOST_MS = 30_000;

type RpcCallOptions = {
	/** Abort signal from the caller. It aborts the call before the per-call timeout where it aborts first. */
	signal?: AbortSignal;
	/** The action the call invokes at the host. The call's signature names it. A call that doesn't name an action isn't signed. */
	action?: string;
	/** The call runs a step of the caller's feature, so the host logs it as one. */
	ofFeature?: true;
};

/** The reason a call failed, whether the host returned that reason, and the refusal the host returned. A reason the host
 *  returned names the method it refused. A failure without a response doesn't name the method. */
type RpcError = { error: string; answered: boolean; refusal?: TRpcRefusal };

/** The refusal of a call that must be signed, from a client that holds no signer to sign it with. */
export const unsignedActionRefusal = (baseUrl: string, action: string): string =>
	`rpc ${baseUrl}: a call invoking ${action} must be signed, and this client has no signer. Pass sign to RpcClient.`;
/** The refusal of reading the site's principal before the handshake, naming the connection and the call that completes it. */
export const siteNotConnectedRefusal = (url: string): string =>
	`the connection to ${url} hasn't completed its handshake, so the site's principal isn't available yet. Call connect() first.`;
/** The reason of a call that failed after every attempt, naming the attempts it made. */
export const rpcFailedAfterRefusal = (attempts: number): string => `rpc failed after ${attempts} attempts`;
/** The refusal of a stream whose request answered with a non-OK status, naming the method and what the body states. */
export const streamHttpStatusRefusal = (method: string, status: number, text: string): string => `stream ${method}: HTTP ${status}${text ? `, ${text}` : ""}`;
/** A call that another instance refused or that didn't reach the instance after every attempt. `answered` is true when
 *  the instance returned the reason, which names the method. A reason the instance didn't return doesn't name the method
 *  or the host, so the message states both. `refusal` is the refusal the instance returned, with its cause and remedy. */
export class RpcCallFailed extends Error {
	constructor(
		readonly method: string,
		readonly url: string,
		readonly reason: string,
		readonly answered: boolean,
		readonly refusal?: TRpcRefusal,
	) {
		super(`${method} at ${url}: ${reason}`);
		this.name = RPC_CALL_FAILED;
	}
}

/** Whether a host refused a call because it restarted after the handshake whose actualityId the call states. */
const refusedByRestart = (refusal: TRpcRefusal | undefined): boolean => refusal?.remedy?.do === RELOAD.actuality.do && refusal.remedy.what === RELOAD.actuality.what;

/** The event an AbortSignal dispatches as it aborts. */
const ABORT = "abort";

/** Returns what `pending` settles to, or rejects with the reason of `signal` once it aborts first. */
function untilAborted<T>(pending: Promise<T>, signal: AbortSignal): Promise<T> {
	if (signal.aborted) return Promise.reject(signal.reason);
	return new Promise<T>((resolve, reject) => {
		const aborted = () => reject(signal.reason);
		signal.addEventListener(ABORT, aborted, { once: true });
		pending.then(resolve, reject).finally(() => signal.removeEventListener(ABORT, aborted));
	});
}

/**
 * A call states the path of the step it acts under, such as the caller's feature step, and the target host dispatches its
 * step under that path, so the records it writes link back to the step that called it. A call that doesn't act under a step
 * doesn't state one, and the host dispatches it at a path of its own.
 */
export class RpcClient {
	private readonly baseUrl: string;
	private readonly sign?: TRequestSigner;
	private readonly timeoutMs: number;
	private readonly maxAttempts: number;
	private readonly baseDelayMs: number;
	private readonly fetchImpl: typeof fetch;
	private actuality?: Promise<TActualityId>;

	constructor(config: RpcClientConfig) {
		this.baseUrl = stripTrailingSlash(config.baseUrl);
		this.sign = config.sign;
		({ timeoutMs: this.timeoutMs, maxAttempts: this.maxAttempts, baseDelayMs: this.baseDelayMs } = config.timing);
		this.fetchImpl = config.fetchImpl;
	}

	/** Sends a request through the fetch this client was given, called without a receiver, since a browser's fetch refuses one. */
	private readonly send: typeof fetch = (input, init) => {
		const { fetchImpl } = this;
		return fetchImpl(input, init);
	};

	/** Sends a non-streaming JSON-RPC call and returns the instance's result. A call that the instance refuses or that
	 *  doesn't reach it after every attempt throws `RpcCallFailed`, whose reason states a refusal's cause and its remedy. A host
	 *  that restarted since the handshake refuses the call before its step runs, so the client handshakes again and sends it once more,
	 *  except where an earlier send may have run the step before the restart. */
	async call<S extends z.ZodType>(method: string, params: Record<string, unknown>, schema: S, under: number[] | undefined, opts?: RpcCallOptions): Promise<z.output<S>> {
		let outcome = await this.sent(method, params, under, opts);
		if ("error" in outcome && refusedByRestart(outcome.refusal)) outcome = await this.sent(method, params, under, opts);
		if ("error" in outcome) throw new RpcCallFailed(method, this.baseUrl, outcome.error, outcome.answered, outcome.refusal);
		return parsedAnswer(method, this.baseUrl, schema, outcome.answered);
	}

	/** Sends one call, and returns the instance's result or why there is none. Where the host restarted since the handshake, the next call
	 *  handshakes again. */
	private async sent(method: string, params: Record<string, unknown>, under: number[] | undefined, opts: RpcCallOptions | undefined): Promise<{ answered: unknown } | RpcError> {
		try {
			// The envelope carries the caller's read ceiling (`readingAt`) and audience. The host reads at the narrower of this ceiling and its
			// own, within the audience, so its response stays within what the caller reads. The envelope states one call id, which every send of
			// this call carries, and a send that fails is proved anew over those same bytes: the host verifies each proof it receives and reads
			// the one call those bytes state. A signing refusal comes from this process and isn't a network fault, so the first send is proved
			// before the retry loop.
			const stated: TStatedCall = { ...this.statedCall("rpc", method, params, under), ...(opts?.ofFeature ? { ofFeature: true } : {}) };
			const host = await this.hostCalls(opts?.signal);
			const prove = this.proving(opts?.action);
			let unsent: TRpcCall | undefined = await host.built(stated, prove);
			const proved = async () => {
				const call = unsent ?? (await host.built(stated, prove));
				unsent = undefined;
				return call;
			};
			// Whether a send ended without a whole response from a host that may have taken it. A restarted host doesn't hold what that send did.
			let mayHaveRun = false;
			const noting = async <T>(part: Promise<T>): Promise<T> => {
				try {
					return await part;
				} catch (err) {
					mayHaveRun ||= !isConnectionRefused(err);
					throw err;
				}
			};
			const send: typeof fetch = (input, init) => noting(this.send(input, init));
			return await this.withRetry(async (signal): Promise<{ answered: unknown } | RpcError> => {
				const answer = await noting(readRpcAnswer(method, await sendToHost(method, proved, send, signal)));
				// A refusal's remedy is stated in words beside its cause, since the error of a call doesn't offer it as a control.
				if (answer.kind === "answered") return { answered: answer.body };
				const { kind: _refused, ...said } = answer;
				const restarted = refusedByRestart(said);
				if (restarted) this.actuality = undefined;
				const refusal = restarted && mayHaveRun ? mayHaveRunRefusal(method) : said;
				return { error: rpcRefusalSaid(refusal), answered: true, refusal };
			}, opts?.signal);
		} catch (err) {
			if (err instanceof RefusedCall) return { error: err.message, answered: true, refusal: err.refusal };
			throw err;
		}
	}

	/** The calls of the instance under the actuality this client's calls state. */
	private async hostCalls(signal: AbortSignal | undefined): Promise<HostCalls> {
		return new HostCalls(this.baseUrl, await this.actualityId(signal), this.send);
	}

	/** Returns what a call to `method` states: its call id under `idPrefix`, its params, the caller's read and write levels, the level its arguments were
	 *  read at, the audience and the types that confine its confidential reads, and what bounds it here (`callBounds`). */
	private statedCall(idPrefix: string, method: string, params: Record<string, unknown>, under: number[] | undefined): TStatedCall {
		return {
			id: rpcCallId(idPrefix),
			method,
			params,
			under,
			readingAt: readingAt(),
			writingAt: callWriteLevel(),
			argumentsAt: callArgumentsAt(),
			...callConfinement(),
			...callBounds(),
		};
	}

	/** Performs the instance's handshake and returns its hostId, site principal and actualityId. Every later call states that
	 *  actualityId. The handshake aborts after the client's timeout, or once `signal` aborts first. */
	async handshake(signal?: AbortSignal): Promise<THandshake> {
		const answered = await this.withRetry((attempt) => handshakeAt(this.baseUrl, this.send, this.timeoutMs, attempt), signal);
		if ("error" in answered) throw new RpcCallFailed(ACTION_BEGIN, this.baseUrl, answered.error, answered.answered);
		this.actuality = Promise.resolve(answered.actualityId);
		return answered;
	}

	/** Returns the actualityId this client's calls state. It reads the instance's last handshake and performs a handshake
	 *  when one hasn't completed. The calls that wait for one handshake share it under the client's timeout, and each call's
	 *  `signal` ends that call's wait alone. A failed handshake clears it, so the next call performs another. */
	private actualityId(signal?: AbortSignal): Promise<TActualityId> {
		this.actuality ??= this.handshake().then(
			({ actualityId }) => actualityId,
			(err: unknown) => {
				this.actuality = undefined;
				throw err;
			},
		);
		return signal === undefined ? this.actuality : untilAborted(this.actuality, signal);
	}

	/**
	 * Sends a streaming JSON-RPC call. Yields each chunk as it arrives over NDJSON, one JSON object per line. Completes
	 * when the stream closes. A consumer may `break` early, and the connection is then aborted.
	 */
	async *stream<TChunk = unknown>(method: string, params: Record<string, unknown>, under: number[] | undefined, opts?: RpcCallOptions): AsyncGenerator<TChunk, void, unknown> {
		const prove = this.proving(opts?.action);
		const controller = new AbortController();
		const outer = opts?.signal;
		if (outer) {
			if (outer.aborted) controller.abort();
			else outer.addEventListener(ABORT, () => controller.abort(), { once: true });
		}
		const timeoutHandle = setTimeout(() => controller.abort(), this.timeoutMs);
		try {
			const stated = { ...this.statedCall("rpc-stream", method, params, under), stream: true };
			const res = await (await this.hostCalls(undefined)).sent(stated, prove, controller.signal);
			if (!res.ok || !res.body) {
				const text = res.body ? await res.text().catch((unread: unknown) => `its body didn't read: ${errorDetail(unread)}`) : "";
				throw new Error(streamHttpStatusRefusal(method, res.status, text));
			}
			yield* readNdjson<TChunk>(res.body);
		} finally {
			clearTimeout(timeoutHandle);
			// Abort the connection so it doesn't stay open after the consumer stops. An abort after close doesn't have an effect.
			controller.abort();
		}
	}

	/** Returns how a call invoking `action` is proven. A client without a signer refuses such a call because the host
	 *  would refuse it unsigned. */
	private proving(action: string | undefined): TProveRequest {
		if (!action) return provesNothing;
		const sign = this.sign;
		if (!sign) throw new Error(unsignedActionRefusal(this.baseUrl, action));
		return (request) => sign(request, action);
	}

	/**
	 * Retries `operation` with exponential backoff and jitter, stating which send of the call it is, so the caller proves a
	 * later send anew. Returns the last error as an RpcError when `maxAttempts` is exhausted. A thrown fetch network error is
	 * retried. A refusal isn't retried and is thrown as it is, one of this process, such as the egress gate's, and one a call to a
	 * starting host ends with. A returned RpcError with an `error` string isn't retried, because it is the server's response.
	 */
	private async withRetry<T>(operation: (signal: AbortSignal) => Promise<T | RpcError>, outerSignal?: AbortSignal): Promise<T | RpcError> {
		let lastErr: unknown;
		for (let attempt = 0; attempt < this.maxAttempts; attempt++) {
			const controller = new AbortController();
			const abortFromOuter = () => controller.abort(outerSignal?.reason);
			if (outerSignal) {
				if (outerSignal.aborted) {
					abortFromOuter();
				} else {
					outerSignal.addEventListener(ABORT, abortFromOuter, { once: true });
				}
			}
			const timeout = setTimeout(() => controller.abort(new DOMException(`no response within ${this.timeoutMs} ms, the call's timeout`, "TimeoutError")), this.timeoutMs);
			try {
				return await operation(controller.signal);
			} catch (err) {
				lastErr = err;
				// C-DECISION: a refusal is thrown at once, since a second attempt has the same result.
				if (outerSignal?.aborted || err instanceof RefusalError || err instanceof RefusedCall) throw err;
			} finally {
				clearTimeout(timeout);
				outerSignal?.removeEventListener(ABORT, abortFromOuter);
			}
			if (attempt + 1 < this.maxAttempts) {
				const backoff = backoffMs({ firstMs: this.baseDelayMs, mostMs: RETRY_MOST_MS }, attempt + 1);
				const jitter = Math.floor(Math.random() * this.baseDelayMs);
				await new Promise((r) => setTimeout(r, backoff + jitter));
			}
		}
		return { error: `${rpcFailedAfterRefusal(this.maxAttempts)}: ${errorDetail(lastErr)}`, answered: false };
	}
}

/** A connection to another instance. It holds the client that signs each call to the instance and the site principal
 *  the instance reports when the connection is made. Reading `site` before `connect` completes throws. */
export class RemoteInstance {
	readonly rpc: RpcClient;
	private reported?: string;

	constructor(
		readonly url: string,
		sign: TRequestSigner,
		fetchImpl: typeof fetch,
	) {
		this.rpc = new RpcClient({ baseUrl: url, sign, timing: HOST_CALL_TIMING, fetchImpl });
	}

	/** Performs the handshake and returns the site principal the instance reports. Calls through this connection address that site. */
	async connect(): Promise<string> {
		this.reported = (await this.rpc.handshake()).site;
		return this.reported;
	}

	get site(): string {
		if (!this.reported) throw new Error(siteNotConnectedRefusal(this.url));
		return this.reported;
	}
}
