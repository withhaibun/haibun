import { describe, expect, it } from "vitest";
import { VERDICT, verdictOf, type TActionResult, type TVerdict } from "../../domains/protocol.js";
import { REFUSAL_CAUSE } from "../../domains/refusal.js";
import { actionNotOK } from "../../domains/util.js";
import { authorityRefusal, callAgain, callFailed, callRefused, lacksActionCallRefused, RpcRefusalSchema } from "../domains/rpc-wire.js";
import { individualRemedy } from "../../domains/references.js";
import { SEQ_PATH_LABEL } from "../../domains/resources.js";
import { unserved } from "./remote-host.js";
import { Access } from "../../domains/access-levels.js";

const record = { persistedAs: SEQ_PATH_LABEL, id: "0.1" };
/** The result a caller holds for a step whose verdict at the host is `verdict`, sent as a refusal or a failure over the wire's schema. */
const readAt = (verdict: TVerdict, refused: boolean): TActionResult => {
	const sent = refused
		? callRefused("Haibun-statesOutcome", { cause: REFUSAL_CAUSE.lifecycle, record, state: "closed", requires: ["open"] }, individualRemedy(record), undefined, undefined, verdict)
		: callFailed("Haibun-statesOutcome", "said", callAgain("Haibun-statesOutcome"), undefined, undefined, verdict);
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
		expect(result).toMatchObject({ ok: false, refused: { cause: REFUSAL_CAUSE.lifecycle } });
		expect(verdictOf(result)).toBe(verdict);
	});

	it("is unknown where the host refused the call, which it doesn't judge", () => {
		const refusal = lacksActionCallRefused("Haibun-statesOutcome", `Read:${Access.confidential}`);
		expect(verdictOf(unserved({ reason: refusal.error, refusal }))).toBe(VERDICT.unknown);
		const lapsed = authorityRefusal("the delegation lapsed");
		expect(verdictOf(unserved({ reason: lapsed.error, refusal: lapsed }))).toBe(VERDICT.unknown);
	});

	it.each([true, false])("reads a host's unserved response that states proved as unknown (refused: %s)", (refused) => {
		const result = readAt(VERDICT.proved, refused);
		expect(result.ok).toBe(false);
		expect(verdictOf(result)).toBe(VERDICT.unknown);
	});

	it("reads a proved step as the result that passed", () => {
		expect(verdictOf({ ok: true })).toBe(VERDICT.proved);
	});

	it("carries no verdict where the call wasn't served", () => {
		expect(unserved({ reason: "unreachable" })).toEqual(actionNotOK("unreachable"));
	});
});
