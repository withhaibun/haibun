/**
 * The engine's program in its runtime: it consults with autoload off, it negates only through naf/2, and the proofs of two
 * lines are held apart, so they interleave at each effect. A waypoint line without a proof has the verdict the TypeScript prover
 * states for a waypoint without a proof.
 */
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { VERDICT, type TVerdict } from "@haibun/core/lib/domains/protocol.js";
import { CALL_OUTCOME, EFFECT, REFUSAL_MATCH } from "../domains/logic.js";
import { getDefaultWorld } from "@haibun/core/lib/test/lib.js";
import { proveWaypoint } from "@haibun/core/lib/actuality/pipelines/prove-waypoint.js";
import { StepRegistry } from "@haibun/core/lib/steps/pipelines/step-registry.js";
import type { TFeatureStep, TWaypointRule } from "@haibun/core/lib/steps/domains/stepper.js";
import WayfareStepper from "@haibun/core/steps/wayfare-stepper.js";
import type { TLogicEngine } from "../ports.js";
import { whyText } from "../derivations/terms.js";
import { STEP_PROGRAM_FAILED, startSwipl } from "./swipl.js";

const { passed, failed, refused, contradicted } = CALL_OUTCOME;
/** The outcome of each effect a case doesn't state by position. */
const EFFECTS: Record<string, string> = { [EFFECT.open]: "opened", [EFFECT.close]: "closed", [EFFECT.members]: "rows([a, b])" };
/** A waypoint effect's outcome whose proof is a contradiction. */
const CONTRADICTED = `proved(${VERDICT.contradiction}, [])`;

/** Proves a term with the outcome each position states, and returns its verdict and the position of each call it performed. */
function verdictOf(engine: TLogicEngine, term: string, outcomes: Record<string, string>): { verdict: TVerdict; called: string[] } {
	const called: string[] = [];
	let outcome = engine.prove("verdicts", term);
	while ("need" in outcome) {
		const at = outcome.path.join(".");
		if (outcome.need === EFFECT.call) called.push(at);
		const performed =
			outcome.need === EFFECT.call || outcome.need === EFFECT.waypoint ? outcomes[at] : outcome.need === EFFECT.refusal ? outcomes[EFFECT.refusal] : EFFECTS[outcome.need];
		if (performed === undefined) throw new Error(`the test doesn't state the outcome of ${outcome.need} at ${at}`);
		outcome = engine.resume("verdicts", performed);
	}
	engine.forget("verdicts");
	return { verdict: outcome.verdict, called };
}

/** A term, the outcome of each call or waypoint by position, the verdict of its proof, and the positions of the calls performed. */
const VERDICTS: [string, string, Record<string, string>, TVerdict, string[]][] = [
	["a refused call whose refusal the prover matches is refused", "refused(n1, [call(n2)])", { "1": refused, [EFFECT.refusal]: REFUSAL_MATCH.matched }, VERDICT.proved, ["1"]],
	[
		"a refused call whose refusal the prover doesn't match isn't refused",
		"refused(n1, [call(n2)])",
		{ "1": refused, [EFFECT.refusal]: REFUSAL_MATCH.unmatched },
		VERDICT.refuted,
		["1"],
	],
	["a proved call isn't refused, and the prover isn't asked", "refused(n1, [call(n2)])", { "1": passed }, VERDICT.refuted, ["1"]],
	["a refuted call isn't refused, and the prover isn't asked", "refused(n1, [call(n2)])", { "1": failed }, VERDICT.refuted, ["1"]],
	["a refusal passes a contradiction through", "refused(n1, [apply(n2)])", { "1": CONTRADICTED }, VERDICT.contradiction, []],
	["a call that read its statement both holds and doesn't is a contradiction", "all([call(n1), call(n2)])", { "1": contradicted }, VERDICT.contradiction, ["1"]],
	["a negation passes a contradicted call through", "not(n1, [call(n2)])", { "1": contradicted }, VERDICT.contradiction, ["1"]],
	["a conjunction past an unknown read ends at a contradicted read", "all([read(n1), read(n2)])", { "1": refused, "2": contradicted }, VERDICT.contradiction, ["1", "2"]],
	["an implication whose condition is refuted holds", "where(n1, [call(n2)], [call(n3)])", { "1": failed }, VERDICT.proved, ["1"]],
	["an implication whose condition is unknown is unknown", "where(n1, [call(n2)], [call(n3)])", { "1": refused }, VERDICT.unknown, ["1"]],
	["an implication whose condition is a contradiction is one", "where(n1, [apply(n2)], [call(n3)])", { "1": CONTRADICTED }, VERDICT.contradiction, []],
	["a repetition whose condition is refuted holds", "whenever(n1, [call(n2)], [call(n3)])", { "1": failed }, VERDICT.proved, ["1"]],
	["a repetition whose condition is unknown is unknown", "whenever(n1, [call(n2)], [call(n3)])", { "1": refused }, VERDICT.unknown, ["1"]],
	["a repetition whose condition is a contradiction is one", "whenever(n1, [apply(n2)], [call(n3)])", { "1": CONTRADICTED }, VERDICT.contradiction, []],
	["a disjunction keeps unknown ahead of a later refuted", "any_of(n1, [[call(n2)], [call(n3)]])", { "1": refused, "2": failed }, VERDICT.unknown, ["1", "2"]],
	["a disjunction keeps unknown ahead of an earlier refuted", "any_of(n1, [[call(n2)], [call(n3)]])", { "1": failed, "2": refused }, VERDICT.unknown, ["1", "2"]],
	["a disjunction keeps a contradiction ahead of a later unknown", "any_of(n1, [[apply(n2)], [call(n3)]])", { "1": CONTRADICTED, "2": refused }, VERDICT.contradiction, ["2"]],
	["a disjunction keeps a contradiction ahead of an earlier unknown", "any_of(n1, [[call(n2)], [apply(n3)]])", { "1": refused, "2": CONTRADICTED }, VERDICT.contradiction, ["1"]],
	["a disjunction keeps a contradiction ahead of a later refuted", "any_of(n1, [[apply(n2)], [call(n3)]])", { "1": CONTRADICTED, "2": failed }, VERDICT.contradiction, ["2"]],
	["a disjunction keeps a contradiction ahead of an earlier refuted", "any_of(n1, [[call(n2)], [apply(n3)]])", { "1": failed, "2": CONTRADICTED }, VERDICT.contradiction, ["1"]],
	["a search keeps unknown ahead of a later refuted", "some(n1, [call(n2)])", { "1": refused, "2": failed }, VERDICT.unknown, ["1", "2"]],
	["a search keeps a contradiction ahead of a later unknown", "some(n1, [apply(n2)])", { "1": CONTRADICTED, "2": `proved(${VERDICT.unknown}, [])` }, VERDICT.contradiction, []],
	["a search keeps a contradiction ahead of an earlier refuted", "some(n1, [apply(n2)])", { "1": `proved(${VERDICT.refuted}, [])`, "2": CONTRADICTED }, VERDICT.contradiction, []],
	["a conjunction proves a read after an unknown, and a refuted read refutes it", "all([call(n1), read(n2)])", { "1": refused, "2": failed }, VERDICT.refuted, ["1", "2"]],
	["a conjunction stays unknown where each read after an unknown is proved", "all([call(n1), read(n2)])", { "1": refused, "2": passed }, VERDICT.unknown, ["1", "2"]],
	["a conjunction doesn't run an action after an unknown", "all([call(n1), call(n2), read(n3)])", { "1": refused }, VERDICT.unknown, ["1"]],
	["a conjunction ends at the first action after an unknown", "all([read(n1), read(n2), call(n3), read(n4)])", { "1": refused, "2": passed }, VERDICT.unknown, ["1", "2"]],
	["a conjunction proves a reading over reads after an unknown", "all([call(n1), not(n2, [read(n3)])])", { "1": refused, "2.1": passed }, VERDICT.refuted, ["1", "2.1"]],
	["a conjunction doesn't prove a reading over an action after an unknown", "all([call(n1), not(n2, [call(n3)])])", { "1": refused }, VERDICT.unknown, ["1"]],
	["a conjunction doesn't wait after an unknown", "all([call(n1), until(n2, [read(n3)])])", { "1": refused }, VERDICT.unknown, ["1"]],
	["a conjunction stops at its first refuted statement", "all([read(n1), read(n2)])", { "1": failed }, VERDICT.refuted, ["1"]],
];

describe("the engine's verdicts", () => {
	let engine: TLogicEngine;
	beforeAll(async () => {
		engine = await startSwipl();
	});

	it.each(VERDICTS)("%s", (_, term, outcomes, verdict, called) => {
		expect(verdictOf(engine, term, outcomes)).toEqual({ verdict, called });
	});
});

describe("the engine's program", () => {
	it("doesn't negate with a bare \\+, since negation reads only the results of its line through naf/2", () => {
		const program = readFileSync(new URL("./haibun.pl", import.meta.url), "utf8");
		const bare = program.split("\n").filter((line) => line.includes("\\+") && !line.trimStart().startsWith("naf("));
		expect(bare).toEqual([]);
	});

	it("consults with autoload off, and holds two lines' proofs apart while both are open", async () => {
		const engine = await startSwipl();
		expect(engine.prove("first", "call(n1)")).toMatchObject({ need: "call", path: [] });
		expect(engine.prove("second", "not(n1, [call(n2)])")).toMatchObject({ need: "open", path: [] });
		expect(engine.resume("second", "opened")).toMatchObject({ need: "call", path: [1] });
		expect(engine.resume("first", "passed")).toEqual({ verdict: "proved" });
		expect(engine.resume("second", "failed")).toMatchObject({ need: "close", request: { verdict: "proved", why: "none" } });
		expect(engine.resume("second", "closed")).toEqual({ verdict: "proved" });
		engine.forget("first");
		engine.forget("second");
		expect(() => engine.resume("first", "passed"), "a line's proof goes once it completes").toThrow(STEP_PROGRAM_FAILED);
	});
});

describe("a waypoint without a proof", () => {
	it("is unknown on the engine, with the reason its close states, as the TypeScript prover states it", async () => {
		const engine = await startSwipl();
		const outcome = "Made";
		expect(engine.prove("proof-less", "waypoint(n1)")).toMatchObject({ need: EFFECT.open, path: [] });
		expect(engine.resume("proof-less", "opened")).toMatchObject({ need: EFFECT.close, request: { verdict: VERDICT.unknown, why: "no_proof" } });
		expect(engine.resume("proof-less", "closed")).toEqual({ verdict: VERDICT.unknown });
		engine.forget("proof-less");
		expect(whyText(`waypoint ${outcome}`, VERDICT.unknown, "no_proof")).toBe(`\`waypoint ${outcome}\` is unknown: its waypoint doesn't have a proof`);

		const wayfare = new WayfareStepper();
		const line: TFeatureStep = {
			in: `waypoint ${outcome}`,
			seqPath: [0, 1],
			action: { stepperName: "WayfareStepper", actionName: "waypointLabel", step: wayfare.steps.waypointLabel },
			statements: new Map(),
		};
		const rule: TWaypointRule = { outcome, description: outcome, pattern: outcome, proof: [], wayfare: [], source: { path: "/proof-less.feature" }, library: "proof-less" };
		const world = getDefaultWorld();
		const { verdict } = await proveWaypoint({ registry: new StepRegistry([], world), world, steppers: [] }, line, rule);
		expect(verdict).toBe(VERDICT.unknown);
	});
});
