import { answeringTheHandshake, HANDSHAKE_PATH, HOST_ACTUALITY, hostHandshake, rpcAnswer } from "../../test/rpc-answer.js";
import { aTurn } from "../../test/lib.js";
import { VERDICT } from "../../domains/protocol.js";
import {
	streamLineNotJsonRefusal,
	UNFITTING_ANSWER_SAID,
	WITH_THE_SITES_SIGN_IN,
	newActualityId,
	notFromActuality,
	provesNothing,
	rpcRefusalSaid,
	unprovenRefusal,
	actualityRefusal,
	hostStarting,
	mayHaveRunRefusal,
	RELOAD,
	REMEDY,
} from "../domains/rpc-wire.js";
import { RETRY_AFTER } from "../../domains/retry-after.js";
import { describe, it, expect, onTestFinished, vi } from "vitest";
import { remoteSteps } from "../root.js";
import { CALL_TIMEOUT_MS, fromThisProcess, getFromSite, HostCalls, postBuilt } from "./rpc-call.js";
import * as z from "zod";
import { definitionLink } from "../../steps/domains/step-discovery.js";
import { HOST_CALL_TIMING, RpcCallFailed, RpcClient, rpcFailedAfterRefusal, streamHttpStatusRefusal, unsignedActionRefusal, type TCallTiming } from "./rpc-client.js";
import type { TOutgoingRequest, TRequestSigner } from "../../domains/authority-types.js";
import { itemAt } from "../../domains/item-at.js";
import { callerAt, runInCall } from "../../domains/capability-context.js";
import { EgressRefused } from "../../adapters/egress-gate.js";
import { NamedActionSchema, readAction } from "../../domains/actions.js";
import { Access, NOTE_LABEL } from "../../domains/resources.js";
import { PRESENTED_ASSERTION_HEADER } from "../../domains/signature-header.js";

/**
 * Builds a fake fetch that records calls and returns scripted responses. Each call takes the next response from the
 * array. The fake throws once the array is exhausted, so an unexpected extra call fails the test.
 */
type Scripted = Partial<Response> & { bodyText?: string; bodyStream?: string[]; throwError?: Error };

function makeFakeFetch(responses: Scripted[]): { fetchImpl: typeof fetch; calls: Array<{ url: string; init?: RequestInit }> } {
	const calls: Array<{ url: string; init?: RequestInit }> = [];
	let idx = 0;
	const fetchImpl: typeof fetch = async (input, init) => {
		await Promise.resolve(); // satisfies lint and runs the handler as a microtask, as a real fetch does
		const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : (input as Request).url;
		calls.push({ url, init });
		if (idx >= responses.length) throw new Error(`fake fetch exhausted after ${idx} calls`);
		const spec = itemAt(responses, idx++);
		if (spec.throwError) throw spec.throwError;
		const status = spec.status ?? (spec.ok === false ? 500 : 200);
		const encoder = new TextEncoder();
		const body = spec.bodyStream
			? new ReadableStream<Uint8Array>({
					start(controller) {
						for (const c of spec.bodyStream ?? []) controller.enqueue(encoder.encode(c));
						controller.close();
					},
				})
			: (spec.bodyText ?? "{}");
		return new Response(body, { status, headers: { "Content-Type": spec.bodyStream ? "application/x-ndjson" : "application/json" } });
	};
	return { fetchImpl: answeringTheHandshake(fetchImpl), calls };
}

describe("RpcClient.call", () => {
	it("posts a JSON-RPC 2.0 body with the method, its params and the path of the step it acts under", async () => {
		const { fetchImpl, calls } = makeFakeFetch([{ ok: true, bodyText: JSON.stringify({ result: 42 }) }]);
		const client = new RpcClient({ baseUrl: "http://host", timing: HOST_CALL_TIMING, fetchImpl });
		const out = await client.call("Stepper-echo", { message: "hi" }, z.object({ result: z.number() }), [0, 1, 2, 3]);
		expect(out.result).toBe(42);
		const body = JSON.parse(String(itemAt(calls, 0).init?.body));
		expect(body.jsonrpc).toBe("2.0");
		expect(body.method).toBe("Stepper-echo");
		expect(body.params).toEqual({ message: "hi" });
		expect(body.under).toEqual([0, 1, 2, 3]);
	});

	it("calls its fetch without a receiver, as a browser's fetch requires", async () => {
		const { fetchImpl } = makeFakeFetch([{ ok: true, bodyText: JSON.stringify({ result: 1 }) }]);
		// A browser's fetch throws "Illegal invocation" where it is called as another object's method.
		const browserLike: typeof fetch = function (this: unknown, input, init) {
			if (this !== undefined && this !== globalThis) throw new TypeError("Illegal invocation");
			return fetchImpl(input, init);
		};
		const client = new RpcClient({ baseUrl: "http://host", timing: HOST_CALL_TIMING, fetchImpl: browserLike });
		expect((await client.call("Stepper-echo", {}, z.object({ result: z.number() }), [0])).result).toBe(1);
	});

	it("states that a call runs a feature's step, which a remote step's call does and the read of the host's steps doesn't", async () => {
		const { fetchImpl, calls } = makeFakeFetch([
			{ ok: true, bodyText: "{}" },
			{ ok: true, bodyText: "{}" },
		]);
		vi.stubGlobal("fetch", fetchImpl);
		onTestFinished(() => {
			vi.unstubAllGlobals();
		});
		const steps = remoteSteps("http://host", () => Promise.resolve({}));
		await steps.call("Stepper-echo", {}, z.unknown(), [0, 1], undefined);
		await steps.call("Stepper-read", {}, z.unknown(), undefined, undefined);
		expect(JSON.parse(String(itemAt(calls, 0).init?.body)).ofFeature, "a remote step's call").toBe(true);
		expect(JSON.parse(String(itemAt(calls, 1).init?.body)), "the read of the host's steps").not.toHaveProperty("ofFeature");
	});

	it("carries the caller's audience, types and turn, and the actions that a person confirms, which confine the host's reads and posts and hold what its steps do", async () => {
		const CIRCLE = "https://a.example/actors/circle";
		const { fetchImpl, calls } = makeFakeFetch([
			{ ok: true, bodyText: "{}" },
			{ ok: true, bodyText: "{}" },
		]);
		const client = new RpcClient({ baseUrl: "http://host", timing: HOST_CALL_TIMING, fetchImpl });
		const confirming = [NamedActionSchema.parse("Records:delete")];
		const confined = callerAt({
			held: [readAction(Access.confidential)],
			principal: undefined,
			audience: CIRCLE,
			reads: [NOTE_LABEL],
			turn: aTurn(Access.confidential),
			confirming,
		});
		await runInCall(confined, () => client.call("Stepper-read", {}, z.object({}), undefined));
		await runInCall(callerAt({ held: [readAction(Access.confidential)], principal: undefined }), () => client.call("Stepper-read", {}, z.object({}), undefined));
		expect(JSON.parse(String(itemAt(calls, 0).init?.body)), "a model's turn confined to an audience and to a type").toMatchObject({
			readingAt: Access.confidential,
			audience: CIRCLE,
			reads: [NOTE_LABEL],
			turn: aTurn(Access.confidential),
			confirming,
		});
		const unconfined = Object.keys(JSON.parse(String(itemAt(calls, 1).init?.body)));
		expect(
			unconfined.filter((field) => ["audience", "reads", "turn", "confirming"].includes(field)),
			"a caller outside a turn, which nothing confines",
		).toEqual([]);
	});

	it("signs a call that invokes an action over the address, the method and the body it sends", async () => {
		const { fetchImpl, calls } = makeFakeFetch([{ ok: true, bodyText: "{}" }]);
		const signed: Array<{ request: TOutgoingRequest; action: string }> = [];
		const sign: TRequestSigner = (request, action) => {
			signed.push({ request, action });
			return Promise.resolve({ ...request.headers, "capability-invocation": `signed action="${action}"` });
		};
		const client = new RpcClient({ baseUrl: "http://host", sign, timing: HOST_CALL_TIMING, fetchImpl });
		await client.call("m", {}, z.unknown(), [0], { action: "Stepper:act" });
		expect(signed).toEqual([
			{
				request: { method: "POST", url: "http://host/rpc/m", headers: { "content-type": "application/json", host: "host" }, body: itemAt(calls, 0).init?.body },
				action: "Stepper:act",
			},
		]);
		expect(itemAt(calls, 0).init?.headers).toEqual({ "content-type": "application/json", host: "host", "capability-invocation": 'signed action="Stepper:act"' });
	});

	it("proves each send of one call anew, over bytes that state one call id", async () => {
		// A host takes each proof once, so a client that sends a slow call again proves it anew: a repeated proof is the replay
		// its replay protection refuses. The bytes stay one call, since the host reads which call from the id they state.
		const proofs: string[] = [];
		const sign: TRequestSigner = (request, action) => {
			const proof = `keyId="did:key:key-1" signature="proof-${String(proofs.length + 1)}"`;
			proofs.push(proof);
			return Promise.resolve({ ...request.headers, "capability-invocation": `action="${action}" ${proof}` });
		};
		const { fetchImpl, calls } = makeFakeFetch([
			{ throwError: new Error("the call reached no reply within the caller's wait") },
			{ ok: true, bodyText: JSON.stringify({ ok: true }) },
		]);
		const client = new RpcClient({ baseUrl: "http://host", sign, timing: { ...HOST_CALL_TIMING, maxAttempts: 3, baseDelayMs: 0 }, fetchImpl });
		expect((await client.call("m", {}, z.object({ ok: z.boolean() }), [0], { action: "Stepper:act" })).ok).toBe(true);
		expect(calls.length).toBe(2);
		const stated = calls.map((call) => /"id":"([^"]+)"/.exec(String(call.init?.body))?.[1]);
		expect(stated[1], "the second send states the call id its first send stated").toBe(stated[0]);
		expect(new Set(proofs).size, "each send of the call carries a proof of its own").toBe(2);
	});

	it("sends a call that doesn't invoke an action unsigned", async () => {
		const { fetchImpl, calls } = makeFakeFetch([{ ok: true, bodyText: "{}" }]);
		const sign: TRequestSigner = () => Promise.reject(new Error("a call that doesn't invoke an action isn't signed"));
		const client = new RpcClient({ baseUrl: "http://host", sign, timing: HOST_CALL_TIMING, fetchImpl });
		await client.call("m", {}, z.unknown(), [0]);
		expect(itemAt(calls, 0).init?.headers).toEqual({ "content-type": "application/json", host: "host" });
	});

	it("refuses a call invoking an action when it doesn't hold a signer, before sending a request", async () => {
		const { fetchImpl, calls } = makeFakeFetch([{ ok: true, bodyText: "{}" }]);
		const client = new RpcClient({ baseUrl: "http://host", timing: HOST_CALL_TIMING, fetchImpl });
		await expect(client.call("m", {}, z.unknown(), [0], { action: "Stepper:act" })).rejects.toThrow(unsignedActionRefusal("http://host", "Stepper:act"));
		expect(calls).toEqual([]);
	});

	it("refuses a call its signer refuses after one signing attempt and doesn't retry it as a network fault", async () => {
		const { fetchImpl, calls } = makeFakeFetch([{ ok: true, bodyText: "{}" }]);
		let asked = 0;
		const sign: TRequestSigner = () => {
			asked++;
			return Promise.reject(new Error("the signer doesn't hold a delegation that allows Stepper:act"));
		};
		const client = new RpcClient({ baseUrl: "http://host", sign, timing: { ...HOST_CALL_TIMING, maxAttempts: 3, baseDelayMs: 0 }, fetchImpl });
		await expect(client.call("m", {}, z.unknown(), [0], { action: "Stepper:act" })).rejects.toThrow("the signer doesn't hold a delegation that allows Stepper:act");
		expect([asked, calls.length]).toEqual([1, 0]);
	});

	it("refuses the text response a server returns for a path it doesn't serve and names its status and body", async () => {
		const fetchImpl: typeof fetch = () => Promise.resolve(new Response("404 Not Found", { status: 404, headers: { "Content-Type": "text/plain" } }));
		const client = new RpcClient({ baseUrl: "http://host", timing: HOST_CALL_TIMING, fetchImpl: answeringTheHandshake(fetchImpl) });
		const notFound = notFromActuality("Stepper-echo", 404, "text/plain", "404 Not Found");
		await expect(client.call("Stepper-echo", {}, z.unknown(), [0])).rejects.toThrow(new RpcCallFailed("Stepper-echo", "http://host", rpcRefusalSaid(notFound), true, notFound));
	});

	const FOO_REQUIRED = { error: "capability Foo required", remedy: RELOAD.client, verdict: VERDICT.refuted };
	it("throws an application error (HTTP 422 with an error body) unchanged", async () => {
		const { fetchImpl } = makeFakeFetch([{ ok: false, status: 422, bodyText: JSON.stringify(FOO_REQUIRED) }]);
		const client = new RpcClient({ baseUrl: "http://host", timing: { ...HOST_CALL_TIMING, maxAttempts: 1 }, fetchImpl });
		const refused = client.call("m", {}, z.unknown(), [0]);
		await expect(refused).rejects.toThrow(new RpcCallFailed("m", "http://host", rpcRefusalSaid(FOO_REQUIRED), true, FOO_REQUIRED));
		await expect(refused, "the host responded with the refusal").rejects.toMatchObject({ answered: true });
	});

	it("states a refusal's remedy in words beside its cause", async () => {
		const refusal = unprovenRefusal("m");
		const { fetchImpl } = makeFakeFetch([{ ok: false, status: 422, bodyText: JSON.stringify(refusal) }]);
		const client = new RpcClient({ baseUrl: "http://host", timing: { ...HOST_CALL_TIMING, maxAttempts: 1 }, fetchImpl });
		await expect(client.call("m", {}, z.unknown(), [0])).rejects.toMatchObject({ reason: rpcRefusalSaid(refusal) });
	});

	it("retries on network error and succeeds on a later attempt", async () => {
		const { fetchImpl, calls } = makeFakeFetch([{ throwError: new Error("ECONNREFUSED") }, { ok: true, bodyText: JSON.stringify({ ok: true }) }]);
		const client = new RpcClient({ baseUrl: "http://host", timing: { ...HOST_CALL_TIMING, maxAttempts: 3, baseDelayMs: 0 }, fetchImpl });
		const out = await client.call("m", {}, z.object({ ok: z.boolean() }), [0]);
		expect(out.ok).toBe(true);
		expect(calls.length).toBe(2);
	});

	it("throws an RpcCallFailed that names the attempt count once every retry fails", async () => {
		const { fetchImpl, calls } = makeFakeFetch([{ throwError: new Error("boom") }, { throwError: new Error("boom") }]);
		const client = new RpcClient({ baseUrl: "http://host", timing: { ...HOST_CALL_TIMING, maxAttempts: 2, baseDelayMs: 0 }, fetchImpl });
		const failed = client.call("m", {}, z.unknown(), [0]);
		await expect(failed).rejects.toThrow(rpcFailedAfterRefusal(2));
		await expect(failed, "the host didn't respond, so the message names the call and the host").rejects.toMatchObject({ answered: false });
		expect(calls.length).toBe(2);
	});

	it("throws a refusal of its own process as it is, without a second attempt", async () => {
		const refusal = new EgressRefused("host:80", "the exit doesn't list it");
		const { fetchImpl, calls } = makeFakeFetch([{ throwError: refusal }]);
		const client = new RpcClient({ baseUrl: "http://host", timing: { ...HOST_CALL_TIMING, maxAttempts: 2, baseDelayMs: 0 }, fetchImpl });
		await expect(client.call("m", {}, z.unknown(), [0])).rejects.toBe(refusal);
		expect(calls.length).toBe(1);
	});

	it("URL-encodes the method name", async () => {
		const { fetchImpl, calls } = makeFakeFetch([{ ok: true, bodyText: "{}" }]);
		const client = new RpcClient({ baseUrl: "http://host", timing: HOST_CALL_TIMING, fetchImpl });
		await client.call("Stepper/odd name", {}, z.unknown(), [0]);
		expect(itemAt(calls, 0).url).toMatch(/Stepper%2Fodd%20name/);
	});

	it("refuses a value its caller's schema doesn't read, naming the method, the site and the field", async () => {
		const { fetchImpl } = makeFakeFetch([{ ok: true, bodyText: JSON.stringify({ result: "forty-two" }) }]);
		const client = new RpcClient({ baseUrl: "http://host", timing: HOST_CALL_TIMING, fetchImpl });
		await expect(client.call("Stepper-echo", {}, z.object({ result: z.number() }), [0])).rejects.toThrow(new RegExp(`${UNFITTING_ANSWER_SAID}[\\s\\S]*result`));
	});

	it("removes a trailing slash from baseUrl", async () => {
		const { fetchImpl, calls } = makeFakeFetch([{ ok: true, bodyText: "{}" }]);
		const client = new RpcClient({ baseUrl: "http://host/", timing: HOST_CALL_TIMING, fetchImpl });
		await client.call("m", {}, z.unknown(), [0]);
		expect(itemAt(calls, 0).url).toBe("http://host/rpc/m");
	});
});

describe("RpcClient.stream", () => {
	it("yields one parsed object per NDJSON line", async () => {
		const { fetchImpl } = makeFakeFetch([{ ok: true, bodyStream: ['{"chunk":1}\n', '{"chunk":2}\n{"chunk":3}\n'] }]);
		const client = new RpcClient({ baseUrl: "http://host", timing: HOST_CALL_TIMING, fetchImpl });
		const out: unknown[] = [];
		for await (const chunk of client.stream<{ chunk: number }>("m", {}, [0])) out.push(chunk);
		expect(out).toEqual([{ chunk: 1 }, { chunk: 2 }, { chunk: 3 }]);
	});

	it("yields a final chunk that doesn't end in a newline", async () => {
		const { fetchImpl } = makeFakeFetch([{ ok: true, bodyStream: ['{"a":1}\n{"b":2}'] }]);
		const client = new RpcClient({ baseUrl: "http://host", timing: HOST_CALL_TIMING, fetchImpl });
		const out: unknown[] = [];
		for await (const chunk of client.stream("m", {}, [0])) out.push(chunk);
		expect(out).toEqual([{ a: 1 }, { b: 2 }]);
	});

	it("sets stream:true in the request body", async () => {
		const { fetchImpl, calls } = makeFakeFetch([{ ok: true, bodyStream: [] }]);
		const client = new RpcClient({ baseUrl: "http://host", timing: HOST_CALL_TIMING, fetchImpl });
		for await (const _ of client.stream("m", {}, [0])) {
			/* empty */
		}
		const body = JSON.parse(String(itemAt(calls, 0).init?.body));
		expect(body.stream).toBe(true);
	});

	it("throws with the response status when the server returns a non-OK status", async () => {
		const { fetchImpl } = makeFakeFetch([{ ok: false, status: 500, bodyStream: [] }]);
		const client = new RpcClient({ baseUrl: "http://host", timing: HOST_CALL_TIMING, fetchImpl });
		await expect(async () => {
			for await (const _ of client.stream("m", {}, [0])) {
				/* empty */
			}
		}).rejects.toThrow(streamHttpStatusRefusal("m", 500, ""));
	});

	// JSON.stringify writes every line on this wire, so a line that doesn't parse comes from another writer. Skipping it
	// would drop part of a response without an error, so the stream throws instead.
	it("throws on a malformed line and names the line it read", async () => {
		const { fetchImpl } = makeFakeFetch([{ ok: true, bodyStream: ['{"ok":1}\n', "not-json\n", '{"ok":2}\n'] }]);
		const client = new RpcClient({ baseUrl: "http://host", timing: HOST_CALL_TIMING, fetchImpl });
		const out: unknown[] = [];
		await expect(async () => {
			for await (const chunk of client.stream("m", {}, [0])) out.push(chunk);
		}).rejects.toThrow(streamLineNotJsonRefusal("not-json"));
		expect(out).toEqual([{ ok: 1 }]);
	});
});

describe("the refusal of a call whose response didn't come from actuality", () => {
	it("names the status a server in front of actuality returned and offers a sign-in at the site on a 401", () => {
		expect(notFromActuality("Stepper-echo", 401, "text/plain", "401 Unauthorized\n", "https://site.example")).toEqual({
			error: "Stepper-echo: this call didn't reach actuality. A proxy or server in front of actuality responded with 401 (text/plain): 401 Unauthorized.",
			remedy: { do: "sign-in", at: "https://site.example" },
			verdict: VERDICT.unknown,
		});
		expect(notFromActuality("Stepper-echo", 401, "text/plain", "401 Unauthorized").remedy, "the sign-in isn't offered where the caller doesn't pass the site").toMatchObject({
			do: REMEDY.instruct,
		});
		expect(notFromActuality("Stepper-echo", 502, "text/html", "Bad Gateway", "https://site.example")).toEqual({
			error: "Stepper-echo: this call didn't reach actuality. A proxy or server in front of actuality responded with 502 (text/html): Bad Gateway.",
			remedy: { do: REMEDY.instruct, instruction: expect.stringContaining("the instance runs") },
			verdict: VERDICT.unknown,
		});
	});
});

/** A fetch that rejects each request with the reason of its signal, once the signal aborts. */
const unanswered: typeof fetch = (_input, init) =>
	new Promise((_resolve, reject) => {
		const signal = init?.signal;
		if (signal?.aborted) reject(signal.reason);
		else signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
	});

describe("RpcClient's handshake", () => {
	it("aborts after the client's timeout where its caller states a signal that doesn't abort", async () => {
		const client = new RpcClient({ baseUrl: "http://host", timing: { ...HOST_CALL_TIMING, timeoutMs: 20 }, fetchImpl: unanswered });
		await expect(client.handshake(new AbortController().signal)).rejects.toThrow(/timeout/);
	});

	it("aborts once its caller's signal aborts, before the client's timeout", async () => {
		const client = new RpcClient({ baseUrl: "http://host", timing: { ...HOST_CALL_TIMING, timeoutMs: CALL_TIMEOUT_MS }, fetchImpl: unanswered });
		const caller = new AbortController();
		const handshake = client.handshake(caller.signal);
		caller.abort(new Error("the caller stopped"));
		await expect(handshake).rejects.toThrow("the caller stopped");
	});

	it("is shared by the calls that wait for it, and one call's abort ends that call's wait alone", async () => {
		let answerHandshake = (): void => undefined;
		const handshook = new Promise<void>((resolve) => {
			answerHandshake = resolve;
		});
		const fetchImpl: typeof fetch = async (input) => {
			if (String(input).endsWith(HANDSHAKE_PATH)) {
				await handshook;
				return rpcAnswer(hostHandshake(0, "did:site:0"), 200);
			}
			return rpcAnswer({ result: 1 }, 200);
		};
		const client = new RpcClient({ baseUrl: "http://host", timing: HOST_CALL_TIMING, fetchImpl });
		const first = new AbortController();
		const aborted = client.call("Stepper-one", {}, z.object({ result: z.number() }), undefined, { signal: first.signal });
		const waiting = client.call("Stepper-two", {}, z.object({ result: z.number() }), undefined);
		first.abort(new Error("the first caller stopped"));
		await expect(aborted).rejects.toThrow("the first caller stopped");
		answerHandshake();
		expect(await waiting).toEqual({ result: 1 });
	});
});

/** A host's response while it starts, which states when to send again, as the listener at a stopped space's port responds. */
const starting = (retryAfterSeconds: number): Response => new Response(null, { status: 503, headers: { [RETRY_AFTER]: String(retryAfterSeconds) } });

/** A fetch that runs one step of `script` for each request, the handshake's included, and records each request's address. */
function scripted(script: ((url: string) => Response)[]) {
	const urls: string[] = [];
	const fetchImpl: typeof fetch = async (input) => {
		await Promise.resolve();
		const url = String(input instanceof Request ? input.url : input);
		urls.push(url);
		const step = script[urls.length - 1];
		if (step === undefined) throw new Error(`no response is scripted for request ${urls.length}, to ${url}`);
		return step(url);
	};
	return { fetchImpl, urls };
}

const dropped = (): Response => {
	throw new TypeError("fetch failed");
};
const refusedConnection = (): Response => {
	throw new TypeError("fetch failed", { cause: Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }) });
};
/** A response whose body ends before its text does. */
const brokenOff = (): Response =>
	new Response(new ReadableStream({ start: (controller) => controller.error(new TypeError("terminated")) }), { status: 200, headers: { "Content-Type": "application/json" } });
const handshakeAnswer = (): Response => rpcAnswer(hostHandshake(0, "did:site:0"), 200);
const result = (): Response => rpcAnswer({ result: 1 }, 200);
const RESULT = z.object({ result: z.number() });
/** A client that retries at once. */
const clientOver = (fetchImpl: typeof fetch, timing: Partial<TCallTiming> = {}) =>
	new RpcClient({ baseUrl: "http://host", timing: { ...HOST_CALL_TIMING, baseDelayMs: 0, ...timing }, fetchImpl });

describe("a call to a host that doesn't serve yet", () => {
	it("performs its handshake again where the connection drops", async () => {
		const { fetchImpl, urls } = scripted([dropped, handshakeAnswer, result]);
		expect(await clientOver(fetchImpl).call("Stepper-one", {}, RESULT, undefined)).toEqual({ result: 1 });
		expect(urls).toHaveLength(3);
	});

	it("is sent again after the time a 503 states, and after it where the connection is then refused, until the host serves", async () => {
		const { fetchImpl, urls } = scripted([() => starting(0), dropped, dropped, dropped, handshakeAnswer, () => starting(0), dropped, result]);
		expect(await clientOver(fetchImpl, { maxAttempts: 1 }).call("Stepper-one", {}, RESULT, undefined)).toEqual({ result: 1 });
		expect(urls).toHaveLength(8);
	});

	it("is refused once its time ends while the host still starts, saying when the host said to send it again", async () => {
		const { fetchImpl, urls } = scripted([handshakeAnswer, () => starting(60)]);
		const refused = clientOver(fetchImpl, { timeoutMs: 20 }).call("Stepper-one", {}, RESULT, undefined);
		await expect(refused).rejects.toMatchObject({ answered: true, refusal: hostStarting("Stepper-one", 60) });
		expect(urls, "the stated time isn't over, so the call isn't sent again").toHaveLength(2);
	});

	it("handshakes again where the host restarted after the handshake, and sends the call once more", async () => {
		const restarted = () => rpcAnswer(actualityRefusal(HOST_ACTUALITY, newActualityId()), 422);
		const { fetchImpl, urls } = scripted([handshakeAnswer, result, restarted, handshakeAnswer, result]);
		const client = clientOver(fetchImpl);
		await client.call("Stepper-one", {}, RESULT, undefined);
		expect(await client.call("Stepper-one", {}, RESULT, undefined)).toEqual({ result: 1 });
		expect(urls).toHaveLength(5);
	});

	const restarted = () => rpcAnswer(actualityRefusal(HOST_ACTUALITY, newActualityId()), 422);

	it("sends the call to the restarted host where each earlier send was refused its connection, so none reached a step", async () => {
		const { fetchImpl, urls } = scripted([handshakeAnswer, () => starting(0), refusedConnection, restarted, handshakeAnswer, result]);
		expect(await clientOver(fetchImpl).call("Stepper-one", {}, RESULT, undefined)).toEqual({ result: 1 });
		expect(urls).toHaveLength(6);
	});

	it.each([
		["the connection broke", [dropped]],
		["the connection broke after a 503", [() => starting(0), dropped]],
		["the response broke off", [brokenOff]],
	])("doesn't send the call to the restarted host where %s, since the step may have run before the restart", async (_what, sends) => {
		const { fetchImpl, urls } = scripted([handshakeAnswer, ...sends, restarted, handshakeAnswer, result]);
		const client = clientOver(fetchImpl);
		const sent = 1 + sends.length + 1;
		await expect(client.call("Stepper-one", {}, RESULT, undefined)).rejects.toMatchObject({ answered: true, refusal: mayHaveRunRefusal("Stepper-one") });
		expect(urls).toHaveLength(sent);
		expect(await client.call("Stepper-one", {}, RESULT, undefined), "the next call reads the restarted host's actuality").toEqual({ result: 1 });
	});
});

describe("HostCalls", () => {
	it("aborts a call that doesn't stream after CALL_TIMEOUT_MS", async () => {
		const sent: Array<AbortSignal | null | undefined> = [];
		vi.stubGlobal("fetch", (_input: unknown, init?: RequestInit) => (sent.push(init?.signal), Promise.resolve(rpcAnswer({}, 200))));
		try {
			await new HostCalls("http://host", newActualityId(), fromThisProcess).post("Stepper-one", {}, provesNothing);
		} finally {
			vi.unstubAllGlobals();
		}
		expect(sent).toHaveLength(1);
		expect(itemAt(sent, 0)).toBeInstanceOf(AbortSignal);
	});
});

describe("HostCalls.shownStep", () => {
	it("reads the definitions of the steps that hold the step's name alone, and refuses a call of a step the host doesn't show", async () => {
		const none = { version: "none", steps: [], steppers: [], domains: {}, concerns: { persisted: {}, references: {} }, predicates: [], total: 0, saturated: false };
		const { fetchImpl, calls } = makeFakeFetch([{ bodyText: JSON.stringify(none) }]);
		const signs: TRequestSigner = () => Promise.resolve({});
		const answer = await new HostCalls("http://host", newActualityId(), fetchImpl).shownStep("Stepper-one", ([step]) => step, {}, signs);
		expect(answer).toMatchObject({ kind: "refused", error: expect.stringContaining("Stepper-one") });
		expect(calls.map(({ init }) => JSON.parse(String(init?.body)))).toMatchObject([definitionLink("Stepper-one")]);
	});
});

describe("getFromSite", () => {
	it("sends the headers and the site's sign-in, and aborts after CALL_TIMEOUT_MS", async () => {
		const sent: Array<RequestInit | undefined> = [];
		vi.stubGlobal("fetch", (_input: unknown, init?: RequestInit) => (sent.push(init), Promise.resolve(rpcAnswer({}, 200))));
		try {
			await getFromSite("http://host/artifact", { accept: "image/png" });
		} finally {
			vi.unstubAllGlobals();
		}
		const [init] = sent;
		expect(init?.headers).toEqual({ accept: "image/png" });
		expect(init?.credentials).toBe(WITH_THE_SITES_SIGN_IN);
		expect(init?.signal).toBeInstanceOf(AbortSignal);
	});
});

describe("postBuilt", () => {
	it("sends a built call unchanged, with the headers beside its proof, and aborts after CALL_TIMEOUT_MS", async () => {
		const sent: Array<{ url: unknown; init?: RequestInit }> = [];
		vi.stubGlobal("fetch", (url: unknown, init?: RequestInit) => (sent.push({ url, init }), Promise.resolve(rpcAnswer({}, 200))));
		const call = { url: "http://host/rpc/S-step", init: { method: "POST", headers: { signature: "signed" }, body: "{}", credentials: WITH_THE_SITES_SIGN_IN } } as const;
		try {
			await postBuilt(call, { [PRESENTED_ASSERTION_HEADER]: "{}" });
		} finally {
			vi.unstubAllGlobals();
		}
		const [{ url, init } = { url: undefined }] = sent;
		expect(url).toBe(call.url);
		expect(init).toMatchObject({ method: "POST", body: "{}", credentials: WITH_THE_SITES_SIGN_IN, headers: { signature: "signed", [PRESENTED_ASSERTION_HEADER]: "{}" } });
		expect(init?.signal).toBeInstanceOf(AbortSignal);
	});
});
