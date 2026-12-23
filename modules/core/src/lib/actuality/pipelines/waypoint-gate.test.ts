import { describe, it, expect } from "vitest";
import { VERDICT, type TVerdict } from "../../domains/protocol.js";
import { gatedRules, gateOf } from "./waypoint-gate.js";
import type { TFeatureStep, TWaypointRule } from "../../steps/domains/stepper.js";
import type { DispatchContext } from "./step-dispatch.js";

const rule = (outcome: string, over: Record<string, unknown> = {}) => ({ outcome, pattern: outcome, proof: [{}], wayfare: [], ...over });
const applying = (stated: { outcome: string }) => ({ in: `ensure ${stated.outcome}`, seqPath: [0, 1], action: { step: { rule: stated } } }) as unknown as TFeatureStep;

describe("a feature's gate", () => {
	/** What the gate returns for a waypoint whose proof ends with `verdict`, where a service it read doesn't respond as `untested` states. */
	const gated = (verdict: TVerdict, untested: boolean) => {
		const proveStatements = () => Promise.resolve(verdict === VERDICT.proved ? { ok: true } : { ok: false, verdict, errorMessage: "what the proof read" });
		const ctx = { steppers: [], world: { runtime: { prover: { proveStatements } } } } as unknown as DispatchContext;
		return gateOf(ctx, applying(rule("Outside")), [rule("Outside", { proof: [applying(rule("Read"))] }) as unknown as TWaypointRule], "/f.feature", () => untested);
	};
	it("fails the feature for a proof that is refuted, or both proved and refuted", async () => {
		for (const verdict of [VERDICT.refuted, VERDICT.contradiction]) expect(await gated(verdict, false), verdict).toEqual({ failed: expect.stringContaining(verdict) });
	});
	it("leaves the feature untested for an unknown proof whose service doesn't respond, and runs it for any other unknown or a proved one", async () => {
		expect(await gated(VERDICT.unknown, true)).toMatchObject({ verdict: VERDICT.unknown });
		expect(await gated(VERDICT.unknown, false)).toBeUndefined();
		expect(await gated(VERDICT.proved, true)).toBeUndefined();
	});
});

describe("the rules a feature's gate reads", () => {
	it("states no rule for a feature that applies no waypoint", () => {
		expect(gatedRules([])).toEqual([]);
	});
	it("reads a rule stated outside the feature once, however many lines apply it", () => {
		const stated = rule("Outside");
		expect(gatedRules([applying(stated), applying(stated)])).toEqual([stated]);
	});
	it("doesn't read a rule whose outcome takes an argument", () => {
		expect(gatedRules([applying(rule("{item} is ready", { pattern: "{item} is ready" }))])).toEqual([]);
	});
	it("doesn't read a rule that a feature states in itself, one with a wayfare, or one with no proof", () => {
		const steps = [rule("In feature", { scope: "/f.feature" }), rule("With wayfare", { wayfare: [{}] }), rule("No proof", { proof: [] })].map(applying);
		expect(gatedRules(steps)).toEqual([]);
	});
});
