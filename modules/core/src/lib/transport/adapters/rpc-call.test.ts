import { afterEach, describe, expect, it, vi } from "vitest";
import { REFUSAL_CAUSE, REMEDY, RefusalError } from "../../domains/refusal-terms.js";
import { RefusedCall, WITH_THE_SITES_SIGN_IN, type TRpcCall } from "../domains/rpc-wire.js";
import { sendToHost } from "./rpc-call.js";

const WITHIN_MS = 1_000;
const call: TRpcCall = { url: "http://host.example/rpc/x", init: { method: "POST", headers: {}, body: "{}", credentials: WITH_THE_SITES_SIGN_IN } };
const proved = () => Promise.resolve(call);
const starting = (retryAfter: string) => new Response(null, { status: 503, headers: { "retry-after": retryAfter } });

/** What a call that is aborted just before `WITHIN_MS` passes ends with: its response, or what it threw. */
async function endedWithin(send: typeof fetch): Promise<unknown> {
	const abort = new AbortController();
	const ended = sendToHost("x", proved, send, abort.signal).catch((err: unknown) => err);
	await vi.advanceTimersByTimeAsync(WITHIN_MS - 1);
	abort.abort();
	return await ended;
}

describe("a call to a host that is starting", () => {
	afterEach(() => void vi.useRealTimers());

	it.each([
		["0", 4],
		["9999999", 1],
	])("is sent a bounded number of times where the host states Retry-After: %s", async (stated, sends) => {
		vi.useFakeTimers();
		const send = vi.fn<typeof fetch>(() => Promise.resolve(starting(stated)));
		expect(await endedWithin(send)).toBeInstanceOf(RefusedCall);
		expect(send).toHaveBeenCalledTimes(sends);
	});

	it("throws a refusal this process makes, without sending again", async () => {
		vi.useFakeTimers();
		const refusal = new RefusalError({ cause: REFUSAL_CAUSE.unproven }, { do: REMEDY.edit, field: "x" }, "this process doesn't send there");
		const send = vi.fn<typeof fetch>().mockResolvedValueOnce(starting("0")).mockRejectedValue(refusal);
		expect(await endedWithin(send)).toBe(refusal);
		expect(send).toHaveBeenCalledTimes(2);
	});
});
