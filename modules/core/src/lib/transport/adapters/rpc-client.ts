import * as z from "zod";
import { stripTrailingSlash } from "../../domains/local-origin.js";
import { errorDetail } from "../../domains/util.js";
import { backoffMs } from "../../domains/pacing.js";
import { callAsk, callAudience, callWriteLevel, readingAt } from "../../domains/capability-context.js";
import {
	parsedAnswer,
	RPC_CALL_FAILED,
	provesNothing,
	readNdjson,
	readRpcAnswer,
	rpcRefusalSaid,
	type TActualityId,
	type TRpcRefusal,
	type THandshake,
} from "../domains/rpc-wire.js";
import type { TProveRequest } from "../ports.js";
import { buildRpcCall, CALL_TIMEOUT_MS, handshakeAt } from "./rpc-call.js";
import type { TRequestSigner } from "../../domains/authority-types.js";

/**
 * rpc-client is the client for a haibun host's RPC transport (web-server-hono's event stream adapter).
 *
 * It centralises signed invocation, the path a call acts under, timeouts, retry with backoff and streaming NDJSON parsing.
 * A call that invokes an action is signed over the request it sends. A call that doesn't invoke one is sent unsigned. A
 * caller in a feature step passes that step's path. An external caller passes undefined, and the server dispatches the
 * call at a path rooted at its own hostId, as the MCP dispatch path does.
 */

type RpcClientConfig = {
	/** Base URL of the main host (e.g. "http://localhost:8223"). */
	baseUrl: string;
	/** Signs a call that invokes an action with the authority this process holds at the host. */
	sign?: TRequestSigner;
	/** How long a call waits, in ms, before it aborts. A client that doesn't state it waits `CALL_TIMEOUT_MS`. */
	timeoutMs?: number;
	/** How often a call is sent, and the delay before the first retry. A client that doesn't state them sends a call
	 *  `CALL_ATTEMPTS` times, `RETRY_DELAY_MS` apart at first. */
	retry?: { maxAttempts?: number; baseDelayMs?: number };
	/** The fetch a call is sent through: the composition root's, or a test's. A client is given one, so the caller chooses the path of
	 *  its requests (review C13). */
	fetchImpl: typeof fetch;
};

/** How often a call is sent, where its client doesn't state it. */
const CALL_ATTEMPTS = 3;
/** The delay before a call's first retry, where its client doesn't state it; each later retry waits twice as long, up to the longest. */
const RETRY_DELAY_MS = 250;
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
		const { timeoutMs, retry, fetchImpl } = config;
		this.timeoutMs = timeoutMs === undefined ? CALL_TIMEOUT_MS : timeoutMs;
		this.maxAttempts = retry?.maxAttempts === undefined ? CALL_ATTEMPTS : retry.maxAttempts;
		this.baseDelayMs = retry?.baseDelayMs === undefined ? RETRY_DELAY_MS : retry.baseDelayMs;
		this.fetchImpl = fetchImpl;
	}

	/** Sends a request through the fetch this client was given, called without a receiver, since a browser's fetch refuses one. */
	private readonly send: typeof fetch = (input, init) => {
		const { fetchImpl } = this;
		return fetchImpl(input, init);
	};

	/** Sends a non-streaming JSON-RPC call and returns the instance's result. A call that the instance refuses or that
	 *  doesn't reach it after every attempt throws `RpcCallFailed`, whose reason states a refusal's cause and its remedy. */
	async call<S extends z.ZodType>(method: string, params: Record<string, unknown>, schema: S, under: number[] | undefined, opts?: RpcCallOptions): Promise<z.output<S>> {
		// The envelope carries the caller's read ceiling (`readingAt`) and audience. The host reads at the narrower of this ceiling and its
		// own, within the audience, so its response stays within what the caller reads. The call is signed once before the first send. A
		// signing refusal comes from this process and isn't a network fault, so only the send is retried.
		const call = await buildRpcCall(
			this.baseUrl,
			{ ...(await this.envelopeOf("rpc", method, params, under, opts?.signal)), ...(opts?.ofFeature ? { ofFeature: true } : {}) },
			this.proving(opts?.action),
		);
		const outcome = await this.withRetry(async (signal): Promise<{ answered: unknown } | RpcError> => {
			const res = await this.send(call.url, { ...call.init, signal });
			const answer = await readRpcAnswer(method, res);
			// A refusal's remedy is stated in words beside its cause, since the error of a call doesn't offer it as a control.
			if (answer.kind === "answered") return { answered: answer.body };
			const { kind: _refused, ...refusal } = answer;
			return { error: rpcRefusalSaid(refusal), answered: true, refusal };
		}, opts?.signal);
		if ("error" in outcome) throw new RpcCallFailed(method, this.baseUrl, outcome.error, outcome.answered, outcome.refusal);
		return parsedAnswer(method, this.baseUrl, schema, outcome.answered);
	}

	/** Returns the envelope of a call to `method`: its id under `idPrefix`, its params, the caller's read and write levels and
	 *  audience, and the actualityId the instance holds. */
	private async envelopeOf(idPrefix: string, method: string, params: Record<string, unknown>, under: number[] | undefined, signal: AbortSignal | undefined) {
		return {
			id: `${idPrefix}-${Date.now()}`,
			method,
			params,
			under,
			readingAt: readingAt(),
			writingAt: callWriteLevel(),
			...callAudience(),
			...callAsk(),
			actualityId: await this.actualityId(signal),
		};
	}

	/** Performs the instance's handshake and returns its hostId, site principal and actualityId. Every later call states that
	 *  actualityId. The handshake aborts after the client's timeout, or once `signal` aborts first. */
	async handshake(signal?: AbortSignal): Promise<THandshake> {
		const answered = await handshakeAt(this.baseUrl, this.send, this.timeoutMs, signal);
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
			const call = await buildRpcCall(this.baseUrl, { ...(await this.envelopeOf("rpc-stream", method, params, under, undefined)), stream: true }, prove);
			const res = await this.send(call.url, { ...call.init, signal: controller.signal });
			if (!res.ok || !res.body) {
				const text = res.body ? await res.text().catch((unread: unknown) => `its body didn't read: ${errorDetail(unread)}`) : "";
				throw new Error(`stream ${method}: HTTP ${res.status}${text ? `, ${text}` : ""}`);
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
		if (!sign) throw new Error(`rpc ${this.baseUrl}: a call invoking ${action} must be signed, and this client doesn't hold a signer. Pass sign to RpcClient.`);
		return (request) => sign(request, action);
	}

	/**
	 * Retries `operation` with exponential backoff and jitter. Returns the last error as an RpcError when `maxAttempts` is
	 * exhausted. A thrown fetch network error is retried. A returned RpcError with an `error` string isn't retried, because
	 * it is the server's response.
	 */
	private async withRetry<T>(operation: (signal: AbortSignal) => Promise<T | RpcError>, outerSignal?: AbortSignal): Promise<T | RpcError> {
		let lastErr: unknown;
		for (let attempt = 0; attempt < this.maxAttempts; attempt++) {
			const controller = new AbortController();
			const abortFromOuter = () => controller.abort();
			if (outerSignal) {
				if (outerSignal.aborted) {
					controller.abort();
				} else {
					outerSignal.addEventListener(ABORT, abortFromOuter, { once: true });
				}
			}
			const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
			try {
				return await operation(controller.signal);
			} catch (err) {
				lastErr = err;
				if (outerSignal?.aborted) throw err;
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
		return { error: `rpc failed after ${this.maxAttempts} attempts: ${errorDetail(lastErr)}`, answered: false };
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
		this.rpc = new RpcClient({ baseUrl: url, sign, fetchImpl });
	}

	/** Performs the handshake and returns the site principal the instance reports. Calls through this connection address that site. */
	async connect(): Promise<string> {
		this.reported = (await this.rpc.handshake()).site;
		return this.reported;
	}

	get site(): string {
		if (!this.reported) throw new Error(`the connection to ${this.url} hasn't completed its handshake, so it doesn't hold the site's principal. Call connect() first.`);
		return this.reported;
	}
}
