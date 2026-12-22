/**
 * The translation of N3 rule sets into the engine's clauses, and their conformance with EYE. The translation accepts the rule sets
 * whose rules it reads and refuses the others, naming each rule it can't translate. The conformance test records every session the
 * containment and claim cases run on EYE, replays each through the clauses translated from its sources and query, and compares the
 * triples each selects. Each check's time on EYE and on the translated clauses is recorded as an annotation of its test.
 */
import { describe, expect, it } from "vitest";
import type { Quad, Term } from "@rdfjs/types";
import { permissionOf } from "@haibun/core/lib/domains/actions.js";
import { logicEngine, reasoner } from "../root.js";
import { REASONER_BUILTIN, RULE_SET } from "../domains/reasoning.js";
import { CYCLE_THROUGH_NEGATION, undefinedBuiltinReason } from "../domains/translation.js";
import type { TLogicEngine, TReasoner, TReasonerSession } from "../ports.js";
import { startSwipl } from "../adapters/swipl.js";
import { containment } from "./containment.js";
import { instanceChecked, retrievalChecked, subsumptionChecked } from "./claims.js";
import { factsOf, translatedChecks } from "./translated.js";
import { proofOf } from "../derivations/proof.js";
import { quadsOf } from "../derivations/n3.js";
import { GRAMMAR, NOW, UNDER } from "../test/containment-cases.js";
import { NOTE, PERSON, STEP, scopeWith } from "../test/claim-scope.js";

/** The refusals the Prolog translation states, which the translation writes in its own source. */

/** A session EYE ran: its sources, its query, whether it explained, and what EYE derived. */
type TSession = { sources: string; query: string; explained: boolean; derived: string; ms: number };

/** Returns a reasoner over EYE that records each session that ends with a derivation. */
function recording(sessions: TSession[]): TReasoner {
	const base = reasoner();
	return {
		...base,
		session: (run) =>
			base.session((held) => {
				const at = performance.now();
				const recorded: Omit<TSession, "derived" | "ms"> = { sources: "", query: "", explained: false };
				const ended = <S extends Awaited<ReturnType<TReasonerSession["start"]>>>(state: S): S => {
					if ("derived" in state) sessions.push({ ...recorded, derived: state.derived, ms: performance.now() - at });
					return state;
				};
				return run({
					start: async (sources, query, explained) => {
						Object.assign(recorded, { sources, query, explained });
						return ended(await held.start(sources, query, explained));
					},
					resume: async (rows) => ended(await held.resume(rows)),
				});
			}),
	};
}

/** A triple as both sides are compared: each term's type and value, with a blank node by its type alone, since each side labels its own. */
const termKey = (term: Term): string => (term.termType === "BlankNode" ? term.termType : `${term.termType}|${term.value}`);
const triplesOf = (quads: readonly Quad[]): string[] => [...new Set(quads.map(({ subject, predicate, object }) => [subject, predicate, object].map(termKey).join(" ")))].sort();
/** The triples EYE's session selected: an explained session's proof gives them, and an unexplained one derives them. */
const selectedByEye = ({ derived, explained }: TSession): string[] => triplesOf(explained ? proofOf(derived).gives : quadsOf(derived));
const median = (values: readonly number[]): number => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? Number.NaN;

describe("the translation of N3 rule sets into the engine's clauses", () => {
	const checks = logicEngine().then((engine) => translatedChecks(reasoner(), engine));
	const rules = reasoner().rules;

	it("translates the containment, lint and OWL 2 RL rule sets with their queries", { timeout: 60_000 }, async () => {
		const check = await checks;
		for (const [set, query] of [
			[RULE_SET.containment, RULE_SET.containmentQuery],
			[RULE_SET.lint, RULE_SET.lintQuery],
			[RULE_SET.owlRl, RULE_SET.disjointnessQuery],
		] as const)
			await expect(check(rules(set), rules(query), ""), `${set} with ${query}`).resolves.toBeInstanceOf(Array);
	});

	it("refuses a rule set it can't translate, naming each rule and the reason", { timeout: 60_000 }, async () => {
		const check = await checks;
		await expect(check(rules(RULE_SET.goals), rules(RULE_SET.goalsQuery), "")).rejects.toThrow(CYCLE_THROUGH_NEGATION);
		await expect(check(rules(RULE_SET.waypoints), rules(RULE_SET.goalsQuery), "")).rejects.toThrow(undefinedBuiltinReason(`<${REASONER_BUILTIN.effect}>`));
	});

	it("loads the clauses a rule set translates into each engine of the process, so a second engine derives the clash too", { timeout: 180_000 }, async () => {
		const [rules, query] = [reasoner().rules(RULE_SET.owlRl), reasoner().rules(RULE_SET.disjointnessQuery)];
		// An individual that is a member of two classes an axiom states disjoint: the query selects the memberships with that axiom.
		const clash = `@prefix owl: <http://www.w3.org/2002/07/owl#> .\n@prefix ex: <urn:haibun:test:clash#> .\nex:Activity owl:disjointWith ex:Entity .\nex:h a ex:Activity .\nex:h a ex:Entity .\n`;
		const derivedBy = async (engine: TLogicEngine): Promise<string[]> => triplesOf(await translatedChecks(reasoner(), engine)(rules, query, clash));
		const [first, second] = [await startSwipl(), await startSwipl()];
		const onFirst = await derivedBy(first);
		expect(
			onFirst.some((triple) => triple.includes("disjointWith")),
			"the first engine's check selects the clash",
		).toBe(true);
		const onSecond = await derivedBy(second);
		expect(
			onSecond.some((triple) => triple.includes("disjointWith")),
			"the second engine's check selects the clash too",
		).toBe(true);
		expect(onSecond, "the second engine selects exactly what the first did").toEqual(onFirst);
	});

	it("keeps the facts a caller holds between checks, and each check's own facts for that check alone", { timeout: 60_000 }, async () => {
		const engine = await startSwipl();
		const check = translatedChecks(reasoner(), engine);
		const EX = "urn:haibun:test:held#";
		const [rules, query] = [`{ ?x <${EX}in> ?y . ?y <${EX}in> ?z } => { ?x <${EX}within> ?z } .`, `{ ?x <${EX}within> ?z } => { ?x <${EX}within> ?z } .`];
		const within = (one: string, other: string): string => `<${EX}${one}> <${EX}in> <${EX}${other}> .`;
		const [held, others] = [factsOf(within("b", "c")), factsOf(within("b", "d"))];
		const reached = async (facts: string, keeps?: readonly string[]): Promise<string[]> =>
			(await check(rules, query, facts, keeps)).map(({ object }) => object.value.slice(EX.length));
		expect(await reached(within("a", "b"), held), "a check reads its own facts and the held ones").toEqual(["c"]);
		expect(await reached("", held), "the next check doesn't read the facts of the one before it").toEqual([]);
		expect(await reached(within("a", "b"), held), "the held facts stay, and a fact is read once more").toEqual(["c"]);
		expect(await reached(within("a", "b"), others), "facts held in their place replace them").toEqual(["d"]);
		expect(await reached(within("a", "b")), "a caller that holds none reads its own facts alone").toEqual([]);
	});

	it("selects the triples EYE selects in each session of the containment and claim cases", { timeout: 300_000 }, async ({ annotate }) => {
		const sessions: TSession[] = [];
		const eye = recording(sessions);
		for (const [held, required] of GRAMMAR) await containment(eye, { actions: [required] }, { actions: held });
		for (const [held, required, target] of UNDER) await containment(eye, { actions: [required], target, usedAt: new Date(NOW).toISOString() }, permissionOf(held));
		await instanceChecked(await scopeWith(eye), { persistedAs: NOTE, id: "n1" }, STEP);
		await instanceChecked(await scopeWith(eye), { persistedAs: NOTE, id: "n1" }, PERSON);
		await subsumptionChecked(await scopeWith(eye), NOTE, STEP);
		await retrievalChecked(await scopeWith(eye), STEP);
		const check = await checks;
		const timed: number[] = [];
		for (const session of sessions) {
			await check(session.sources, session.query, session.sources);
			const at = performance.now();
			const selected = triplesOf(await check(session.sources, session.query, session.sources));
			timed.push(performance.now() - at);
			expect(selected, `the session over ${session.query.slice(0, 120)}`).toEqual(selectedByEye(session));
		}
		expect(sessions.length, "the containment and claim cases ran their sessions").toBeGreaterThan(GRAMMAR.length + UNDER.length);
		await annotate(`${sessions.length} sessions; median per check: EYE ${median(sessions.map(({ ms }) => ms)).toFixed(2)} ms, translated clauses ${median(timed).toFixed(2)} ms`);
	});
});
