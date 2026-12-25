/**
 * The engine's readings conform to N3: a proof exports as typed N3, each part an EARL assertion of its node's statement, each
 * call's result with its outcome and each node as the rules of its reading, and EYE derives from the export exactly the nodes the
 * engine proved passed, beside the calls the export states passed. A part states the bindings it was proved under, and a statement's
 * value term states its N3 math builtin or the `next` link relation.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { EFFECT, REFUSAL_MATCH } from "../domains/logic.js";
import { EARL, MATH, NAMESPACE, PROOF_NAMESPACE, PROOF_TERMS, RDF, XHV } from "@haibun/core/lib/domains/vocabularies.js";
import { EARL_OUTCOME } from "@haibun/core/lib/domains/earl.js";
import { EXPR, type TStatementAst } from "@haibun/core/lib/steps/domains/statement-ast.js";
import { passedAt, proofN3 } from "../derivations/proof-n3.js";
import { patternText } from "../derivations/n3.js";
import type { Quad } from "@rdfjs/types";
import { quadsOf } from "../derivations/n3.js";
import { neededBy } from "../domains/reasoning.js";
import type { TLogicEngine, TReasoner } from "../ports.js";
import { eyeReasoner } from "./eye.js";
import { workerPool } from "@haibun/core/lib/workers/adapters/piscina-pool.js";
import { startSwipl } from "./swipl.js";

const PASSED = `${NAMESPACE.earl}${EARL_OUTCOME.passed}`;
/** The query that selects every triple that states a part's result passed. */
const PASSED_QUERY = `{ ?result <${EARL.outcome}> <${PASSED}> } => { ?result <${EARL.outcome}> <${PASSED}> } .`;

/** A quad's terms, which two readings of one triple share. */
const keyOf = ({ subject, predicate, object }: Quad): string => `${subject.value} ${predicate.value} ${object.value}`;

/** Runs EYE over N3 text, and returns each triple its query selects, by its terms. */
const eyeDerives = (reasoner: Pick<TReasoner, "session">, n3: string): Promise<string[]> =>
	reasoner.session(async (session) => {
		const state = await session.start(n3, PASSED_QUERY, false);
		if ("need" in state) throw new Error(`the export doesn't read the store, and EYE requested ${neededBy(state)}`);
		return quadsOf(state.derived).map(keyOf);
	});

/** The N3 triple that states the part at a position passed, as the export names it. */
const passedTriple = (path: number[]): string => patternText(passedAt(path));
/** The statement of each node of the proofs: a node `nK` states a step of its own. */
const statementAt = (node: string): TStatementAst => ({ functor: `Test-step${node}`, args: [{ name: "what", expr: { kind: EXPR.literal, text: node } }], options: [] });

/** The outcome of each effect but a call, which each proof states by position. */
const EFFECTS: Record<string, string> = { open: "opened", close: "closed", members: "rows([a, b])", refusal: REFUSAL_MATCH.matched };
/** The prover's proof of a waypoint's outcome in ensure: its first proof refutes the outcome at its first line, its wayfare's call
 *  takes the next position, and its proof after the wayfare proves it, so the prover closes the outcome's record as proved. Each line
 *  reads the waypoint's argument. */
const ARGUMENTS = "[n2-args([who-'Alice'])]";
const ENSURED = `proved(proved, [part([1, 1], proof(1), call(n3, refuted), ${ARGUMENTS}), part([1, 2], wayfare(1), call(n4, proved), ${ARGUMENTS}), part([1, 3], proof(2), call(n5, proved), ${ARGUMENTS})])`;

/** Proves a term with the outcome each call position states, as the pipeline performs effects, and returns the N3 export of
 *  its proof and the triple of each node the engine closed as proved. */
function proved(engine: TLogicEngine, top: string, term: string, calls: Record<string, string>): { n3: string; nodes: string[] } {
	const nodes: string[] = [];
	let outcome = engine.prove(top, term);
	while ("need" in outcome) {
		const { need, path, request } = outcome;
		if ((need === EFFECT.close && "verdict" in request && request.verdict === VERDICT.proved) || need === EFFECT.waypoint) nodes.push(passedTriple(path));
		const performed = need === EFFECT.call ? calls[path.join(".")] : need === EFFECT.waypoint ? ENSURED : EFFECTS[need];
		if (performed === undefined) throw new Error(`the test doesn't state the outcome of ${need} at ${path.join(".")}`);
		outcome = engine.resume(top, performed);
	}
	const exported = engine.exported(top);
	engine.forget(top);
	const n3 = proofN3(exported, new Map(exported.parts.map(({ node }) => [node, statementAt(node)])));
	return { n3, nodes };
}

/** Terms of each reading, with the outcome of each call by its position. */
const PROOFS: [string, string, Record<string, string>][] = [
	["negation of a refuted call", "not(n1, [call(n2)])", { "1": "failed" }],
	["negation of a proved call", "not(n1, [call(n2)])", { "1": "passed" }],
	["double negation", "not(n1, [not(n2, [call(n3)])])", { "1.1": "passed" }],
	["implication with a proved condition", "if_then(n1, [call(n2)], [call(n3)])", { "1": "passed", "2": "passed" }],
	["implication with a refuted condition", "if_then(n1, [call(n2)], [call(n3)])", { "1": "failed" }],
	["disjunction", "any_of(n1, [[call(n2)], [call(n3)]])", { "1": "failed", "2": "passed" }],
	["existence", "some(n1, [call(n2)])", { "1": "failed", "2": "passed" }],
	["universal over proved members", "every(n1, [call(n2)])", { "1": "passed", "2": "passed" }],
	["universal over a refuted member", "every(n1, [call(n2)])", { "1": "passed", "2": "failed" }],
	["negation of a refused call", "not(n1, [call(n2)])", { "1": "refused" }],
	["the refusal of a refused call", "refused(n1, [call(n2)])", { "1": "refused" }],
	["the refusal of a proved call", "refused(n1, [call(n2)])", { "1": "passed" }],
	["the unknown of a refused call", "unknown_whether(n1, [call(n2)])", { "1": "refused" }],
	["the unknown of a refuted call", "unknown_whether(n1, [call(n2)])", { "1": "failed" }],
	["ensure that runs its wayfare", "ensure(n1, [apply(n2)])", {}],
];

describe("the engine's readings in N3", () => {
	let engine: TLogicEngine;
	let reasoner: Pick<TReasoner, "session">;
	beforeAll(async () => {
		engine = await startSwipl();
		reasoner = eyeReasoner(workerPool());
	});

	it.each(PROOFS)("EYE derives the nodes the engine proves: %s", { timeout: 30_000 }, async (_, term, calls) => {
		const { n3, nodes } = proved(engine, "conformance", term, calls);
		const stated = quadsOf(n3).filter(({ graph, predicate, object }) => graph.termType === "DefaultGraph" && predicate.value === EARL.outcome && object.value === PASSED);
		expect((await eyeDerives(reasoner, n3)).sort()).toEqual([...new Set([...stated.map(keyOf), ...quadsOf(nodes.join("\n")).map(keyOf)])].sort());
	});

	it("states each part an assertion of its node's statement, with the bindings it was proved under", () => {
		const quads = quadsOf(proved(engine, "typed", "ensure(n1, [apply(n2)])", {}).n3);
		const objectsOf = (subject: string, predicate: string) =>
			quads.filter((one) => one.subject.value === subject && one.predicate.value === predicate).map(({ object }) => object.value);
		const assertion = `${PROOF_NAMESPACE}assertion_1_1`;
		expect(objectsOf(assertion, RDF.type)).toEqual([EARL.Assertion]);
		expect(objectsOf(assertion, EARL.test)).toEqual([`${PROOF_NAMESPACE}n3`]);
		expect(objectsOf(`${PROOF_NAMESPACE}result_1_1`, EARL.outcome)).toEqual([`${NAMESPACE.earl}${EARL_OUTCOME.failed}`]);
		expect(objectsOf(`${PROOF_NAMESPACE}n3`, RDF.type)).toEqual([EARL.TestCase]);
		const [binding] = objectsOf(assertion, PROOF_TERMS.binding);
		expect(binding === undefined ? [] : [...objectsOf(binding, PROOF_TERMS.node), ...objectsOf(binding, PROOF_TERMS.argument), ...objectsOf(binding, RDF.value)]).toEqual([
			`${PROOF_NAMESPACE}n2`,
			"who",
			"Alice",
		]);
	});

	it("states a value term as the list of its N3 math builtin or the next link relation and its operands", () => {
		const phase = { kind: EXPR.term, text: "phase" } as const;
		const statement: TStatementAst = {
			functor: "Test-stepn1",
			args: [
				{ name: "sum", expr: { kind: EXPR.arithmetic, operator: "sum", left: { kind: EXPR.term, text: "bound" }, right: { kind: EXPR.literal, text: "2" } } },
				{ name: "after", expr: { kind: EXPR.next, value: phase } },
			],
			options: [],
		};
		const n3 = proofN3({ parts: [{ path: [1], node: "n1", verdict: VERDICT.proved, bindings: [] }], rules: [] }, new Map([["n1", statement]]));
		const firsts = quadsOf(n3).flatMap(({ predicate, object }) => (predicate.value === RDF.first ? [object.value] : []));
		expect(firsts).toEqual(expect.arrayContaining([MATH.sum, XHV.next, "bound", "2", "phase"]));
	});
});
