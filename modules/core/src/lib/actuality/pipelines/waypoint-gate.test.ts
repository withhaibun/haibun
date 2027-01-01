import { describe, it, expect } from "vitest";
import { VERDICT } from "../../domains/protocol.js";
import { gatedRules, gateOf } from "./waypoint-gate.js";
import { UNRESOLVED_STEP, type TFeatureStep, type TWaypointRule } from "../../steps/domains/stepper.js";
import type { DispatchContext } from "./step-dispatch.js";

const rule = (outcome: string, over: Record<string, unknown> = {}) => ({ outcome, pattern: outcome, proof: [{}], wayfare: [], ...over });
const applying = (stated: { outcome: string }) => ({ in: `ensure ${stated.outcome}`, seqPath: [0, 1], action: { step: { rule: stated } } }) as unknown as TFeatureStep;

describe("a feature's gate", () => {
	/** What the gate returns for a waypoint whose proof ends with `result`. */
	const gated = (result: object, proof: object[] = [applying(rule("Read"))]) => {
		const ctx = { steppers: [], world: { runtime: { prover: { proveStatements: () => Promise.resolve(result) } } } } as unknown as DispatchContext;
		return gateOf(ctx, applying(rule("Outside")), [rule("Outside", { proof }) as unknown as TWaypointRule], "/f.feature");
	};
	it("fails the feature for a proof with any verdict but proved, and for one that states none, with that verdict", async () => {
		for (const verdict of [VERDICT.refuted, VERDICT.contradiction, VERDICT.unknown])
			expect(await gated({ ok: false, verdict, errorMessage: "" }), verdict).toEqual({ failed: expect.stringContaining(verdict), verdict });
		expect(await gated({ ok: false, errorMessage: "" })).toMatchObject({ verdict: VERDICT.unknown });
	});
	it("runs the feature for a proved waypoint, and for one whose proof the loaded steppers don't resolve", async () => {
		expect(await gated({ ok: true })).toBeUndefined();
		expect(await gated({ ok: false, errorMessage: "" }, [{ action: UNRESOLVED_STEP }])).toBeUndefined();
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
	it("doesn't read a rule that a line judges, since the line states the waypoint's verdict whatever it is", () => {
		const line = applying(rule("Outside"));
		expect(gatedRules([{ ...line, action: { step: { ...line.action.step, judges: true } } } as unknown as TFeatureStep])).toEqual([]);
	});
	it("doesn't read a rule whose outcome takes an argument", () => {
		expect(gatedRules([applying(rule("{item} is ready", { pattern: "{item} is ready" }))])).toEqual([]);
	});
	it("doesn't read a rule that a feature states in itself, one with a wayfare, or one with no proof", () => {
		const steps = [rule("In feature", { scope: "/f.feature" }), rule("With wayfare", { wayfare: [{}] }), rule("No proof", { proof: [] })].map(applying);
		expect(gatedRules(steps)).toEqual([]);
	});
});
