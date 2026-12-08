import { describe, expect, it } from "vitest";
import { VERDICT, verdictOf, type TActionResult, type TVerdict } from "../../domains/protocol.js";
import { REFUSAL_CAUSE } from "../../domains/refusal.js";
import { actionNotOK } from "../../domains/util.js";
import { callFailed, callRefused, RpcRefusalSchema, PROVE_KEY } from "../domains/rpc-wire.js";
import { unserved } from "./remote-host.js";

/** The result a caller holds for a step whose verdict at the host is `verdict`, sent as a refusal or a failure over the wire's schema. */
const readAt = (verdict: TVerdict, refused: boolean): TActionResult => {
	const sent = refused
		? callRefused("Haibun-statesOutcome", { cause: REFUSAL_CAUSE.unproven }, PROVE_KEY, undefined, undefined, verdict)
		: callFailed("Haibun-statesOutcome", "said", undefined, undefined, undefined, verdict);
	const refusal = RpcRefusalSchema.parse(JSON.parse(JSON.stringify(sent)));
	return unserved({ reason: refusal.error, refusal });
};

describe("a step's result from another host", () => {
	it.each([VERDICT.unknown, VERDICT.refuted, VERDICT.contradiction])("states the verdict %s the host holds, as a failure", (verdict) => {
		const result = readAt(verdict, false);
		expect(result.ok).toBe(false);
		expect(verdictOf(result)).toBe(verdict);
	});

	it.each([VERDICT.unknown, VERDICT.refuted])("states the verdict %s the host holds, as a refusal", (verdict) => {
		const result = readAt(verdict, true);
		expect(result).toMatchObject({ ok: false, refused: { cause: REFUSAL_CAUSE.unproven } });
		expect(verdictOf(result)).toBe(verdict);
	});

	it.each([true, false])("reads a host's unserved response that states proved as refuted (refused: %s)", (refused) => {
		const result = readAt(VERDICT.proved, refused);
		expect(result.ok).toBe(false);
		expect(verdictOf(result)).toBe(VERDICT.refuted);
	});

	it("reads a proved step as the result that passed", () => {
		expect(verdictOf({ ok: true })).toBe(VERDICT.proved);
	});

	it("carries no verdict where the call wasn't served", () => {
		expect(unserved({ reason: "unreachable" })).toEqual(actionNotOK("unreachable"));
	});
});
