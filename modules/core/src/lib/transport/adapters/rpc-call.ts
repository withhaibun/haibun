/**
 * The calls a process sends to the `/rpc` of a haibun host: each call built over the wire's envelope with the proof its
 * sender computes, the sign-ins this process holds for the sites it calls, and the handshake that begins every surface.
 */
import { MEDIA_TYPE } from "../../domains/media-types.js";
import { stripTrailingSlash } from "../../domains/local-origin.js";
import { basicAuthorization, type TBasicAuthUser } from "../../domains/basic-auth.js";
import {
	ACTION_BEGIN,
	answerBody,
	HandshakeSchema,
	protocolRefusal,
	provesNothing,
	RefusedCall,
	hostStarting,
	RPC_PROTOCOL,
	readRpcAnswer,
	RPC_ROUTE,
	rpcEnvelope,
	StatedProtocolSchema,
	WITH_THE_SITES_SIGN_IN,
	type TActualityId,
	type THandshake,
	type TRpcCall,
	type TRpcAnswer,
	type TRpcEnvelope,
} from "../domains/rpc-wire.js";
import { readStepDefinitions, SHOW_STEP_DEFINITIONS_METHOD, SHOW_STEPS_ACTION, type TStepDescriptor } from "../../steps/domains/step-discovery.js";
import { VERDICT } from "../../domains/protocol.js";
import type { TRequestSigner } from "../../domains/authority-types.js";
import type { TProveRequest } from "../ports.js";
import { RETRY_AFTER, retryAfter } from "../../domains/retry-after.js";
import { RefusalError } from "../../domains/refusal-terms.js";
import { LONGEST_TIMER_MS } from "../../domains/timers.js";

/** The sign-ins this process holds by origin, as a browser holds a sign-in for a site. Every call to an origin carries
 *  its sign-in beside the call's own proof. The `Signature` header carries the proof. */
const heldSignIns = new Map<string, Record<string, string>>();

/** Holds a basic-auth sign-in for `origin`. Each later call this process makes to `origin` carries it. */
export function holdSignIn(origin: string, user: TBasicAuthUser): void {
	heldSignIns.set(new URL(origin).origin, { authorization: basicAuthorization(user) });
}

/** Removes the sign-in held for `origin`. Call it once the server at `origin` has stopped. */
export function releaseSignIn(origin: string): void {
	heldSignIns.delete(new URL(origin).origin);
}

/** The address and the bytes of a call to the `/rpc` of the host at `base`. One call states one id in these bytes, and a client
 *  that sends it again proves each send anew over them, so every sender addresses and writes the call the same way. */
export function rpcTargetOf(base: string, envelope: TRpcEnvelope): { url: string; body: string } {
	return { url: `${stripTrailingSlash(base)}${RPC_ROUTE}${encodeURIComponent(envelope.method)}`, body: rpcEnvelope(envelope) };
}

/**
 * Builds one proved send of a call to the `/rpc` of the host at `base`. The call holds its URL, its envelope, and the headers
 * that `prove` computes over the request. Those headers include `host` as the host receives it. A sign-in held for the origin is
 * added after the proof, so the proof doesn't cover it. Every caller builds its calls here, so a signature covers the
 * same fields for every sender. A caller selects only how to send the call: once, with retries, or held open.
 */
export async function buildRpcCall(base: string, envelope: TRpcEnvelope, prove: TProveRequest): Promise<TRpcCall> {
	const { url, body } = rpcTargetOf(base, envelope);
	return await provedPost(url, body, prove);
}

/** A POST of the JSON `body` to `url`, with the headers that `prove` computes over it, which include `host` as the host receives it,
 *  and a sign-in held for the origin after the proof. Each proved POST is built here, so a signature covers the same fields for every
 *  sender. */
export async function provedPost(url: string, body: string, prove: TProveRequest): Promise<TRpcCall> {
	const headers = { "content-type": MEDIA_TYPE.json, host: new URL(url).host };
	const signedIn = heldSignIns.get(new URL(url).origin);
	return { url, init: { method: "POST", headers: { ...(await prove({ url, method: "POST", headers, body })), ...signedIn }, body, credentials: WITH_THE_SITES_SIGN_IN } };
}

/** The status of a response a host doesn't serve while it can't, such as while it starts. */
const SERVICE_UNAVAILABLE = 503;
/** The least wait before a call is sent again, whatever its host states, so a host that states none isn't sent to without pause. */
const LEAST_WAIT_MS = 250;

/** Whether `ms` passed before `signal` aborted. */
const waited = (ms: number, signal: AbortSignal | undefined): Promise<boolean> =>
	new Promise((resolve) => {
		if (signal?.aborted) return resolve(false);
		const aborted = () => {
			clearTimeout(timer);
			resolve(false);
		};
		const timer = setTimeout(() => {
			signal?.removeEventListener("abort", aborted);
			resolve(true);
		}, ms);
		signal?.addEventListener("abort", aborted, { once: true });
	});

/**
 * Sends a call of `method` and returns the response of a host that serves it. A 503 that states Retry-After is the response of a host
 * that isn't serving yet, such as a stopped space that the request starts: the call is sent again after the stated time, and so is one
 * whose connection then fails, until `signal` aborts. Then the call is refused as a call to a host that is starting. `proved` gives each
 * send its proof, since a host takes a proof once. Every send of one call states one call id, so a host serves it once.
 */
export async function sendToHost(method: string, proved: () => Promise<TRpcCall>, send: typeof fetch, signal: AbortSignal | undefined): Promise<Response> {
	let waitMs: number | undefined;
	for (;;) {
		const { url, init } = await proved();
		try {
			const res = await send(url, { ...init, signal });
			const at = res.status === SERVICE_UNAVAILABLE ? retryAfter(res.headers.get(RETRY_AFTER), new Date()) : undefined;
			if (at === undefined) return res;
			waitMs = Math.min(Math.max(LEAST_WAIT_MS, at.getTime() - Date.now()), LONGEST_TIMER_MS);
		} catch (err) {
			// A refusal this process makes states its own reason, which a host that is starting doesn't change.
			if (waitMs === undefined || err instanceof RefusalError) throw err;
		}
		if (!(await waited(waitMs, signal))) throw new RefusedCall(hostStarting(method, Math.ceil(waitMs / 1000)));
	}
}

/** Sends each request through the process's fetch, read at each request, and without a receiver, since a browser's fetch refuses one. */
const fromThisProcess: typeof fetch = (input, init) => fetch(input, init);

/** How long a call to a host's `/rpc` waits before it aborts, where its caller doesn't state it. */
export const CALL_TIMEOUT_MS = 30_000;

/** The id one call states in the bytes it sends. Every send of that call carries this id and no other call states it, so a host
 *  that serves the call again reads which call it is. */
export const rpcCallId = (prefix: string): string => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

/** Posts one call to `method` at the `/rpc` of the host at `base`. `prove` computes the call's proof headers. The host
 *  responds to a streamed call with NDJSON. A streamed call ends when its `signal` aborts, and any other call aborts after
 *  `CALL_TIMEOUT_MS`. */
export async function postRpc(
	base: string,
	actualityId: TActualityId,
	method: string,
	params: Record<string, unknown>,
	prove: TProveRequest,
	stream?: { signal: AbortSignal },
): Promise<Response> {
	const envelope = { id: rpcCallId(method), method, params, actualityId, ...(stream ? { stream: true } : {}) };
	return await sendToHost(method, () => buildRpcCall(base, envelope, prove), fromThisProcess, stream === undefined ? AbortSignal.timeout(CALL_TIMEOUT_MS) : stream.signal);
}

/** Posts a call `buildRpcCall` built, unchanged, with `beside`: headers its proof doesn't cover, such as a person's assertion of the whole
 *  signed request, whose challenge binds the call as it was built. Aborts once `signal` does, after `CALL_TIMEOUT_MS` where it isn't stated. */
export const postBuilt = (call: TRpcCall, beside: Record<string, string>, signal = AbortSignal.timeout(CALL_TIMEOUT_MS)): Promise<Response> =>
	sendToHost(call.url, () => Promise.resolve({ ...call, init: { ...call.init, headers: { ...call.init.headers, ...beside } } }), fromThisProcess, signal);

/** Reads `url` from the site that served the page, with `headers` and the site's sign-in, and aborts after `CALL_TIMEOUT_MS`. A page reads each address that isn't a call
 *  here, so a read states its time limit and the page's one egress carries it. */
export const getFromSite = (url: string, headers: Record<string, string>): Promise<Response> =>
	fromThisProcess(url, { headers, credentials: WITH_THE_SITES_SIGN_IN, signal: AbortSignal.timeout(CALL_TIMEOUT_MS) });

/** How long `actualityAt` waits for a host's handshake before it aborts. */
export const HANDSHAKE_TIMEOUT_MS = 5_000;

/** Sends the handshake to the host at `base` and returns the host's response. The handshake aborts after `timeoutMs`, or once
 *  `signal` aborts first. */
export async function handshakeAt(base: string, send: typeof fetch, timeoutMs: number, signal?: AbortSignal): Promise<THandshake> {
	const call = await buildRpcCall(base, { id: rpcCallId(ACTION_BEGIN), method: ACTION_BEGIN, params: {} }, provesNothing);
	const bounded = AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(signal === undefined ? [] : [signal])]);
	const answered = await answerBody(ACTION_BEGIN, await sendToHost(ACTION_BEGIN, () => Promise.resolve(call), send, bounded));
	// A response at another protocol version is refused for its version before the rest of the response is parsed.
	const otherProtocol = protocolRefusal(RPC_PROTOCOL, StatedProtocolSchema.safeParse(answered).data?.protocol);
	if (otherProtocol) throw new RefusedCall(otherProtocol);
	return HandshakeSchema.parse(answered);
}

/** Returns the actualityId of the records the host at `base` holds. */
export const actualityAt = async (base: string): Promise<TActualityId> => (await handshakeAt(base, fromThisProcess, HANDSHAKE_TIMEOUT_MS)).actualityId;

/** Calls, at the host at `base`, the step `pick` chooses among the steps the host shows, proved by `sign` for the action the step requires:
 *  the handshake, the host's step definitions, then the call. Where the host shows no such step, the call is refused as the step `wanted`. */
export async function callShownStep(
	base: string,
	wanted: string,
	pick: (steps: readonly TStepDescriptor[]) => TStepDescriptor | undefined,
	params: Record<string, unknown>,
	sign: TRequestSigner,
): Promise<TRpcAnswer> {
	const actualityId = await actualityAt(base);
	const shown = await readRpcAnswer(
		SHOW_STEP_DEFINITIONS_METHOD,
		await postRpc(base, actualityId, SHOW_STEP_DEFINITIONS_METHOD, {}, (request) => sign(request, SHOW_STEPS_ACTION)),
	);
	if (shown.kind === "refused") return shown;
	const step = pick(readStepDefinitions(shown.body).steps);
	if (step === undefined) return { kind: "refused", error: `${base} shows no step ${wanted} to the key that signed the call`, verdict: VERDICT.refuted };
	return readRpcAnswer(step.method, await postRpc(base, actualityId, step.method, params, (request) => sign(request, step.capability)));
}
