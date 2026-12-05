/**
 * A line's proof as typed N3, in EARL 1.0's terms. Each part of the proof is an `earl:Assertion` whose `earl:test` is its node's
 * statement and whose `earl:result` is an `earl:TestResult`. A statement is an `earl:TestCase` that relates, by its functor's
 * predicate, to the list of its arguments in its pattern's order, as a contract statement's triple relates its arguments. A call's
 * result states the EARL outcome of its verdict, and each rule derives a node's result `earl:passed` from the conditions of its
 * reading, so a reasoner derives the outcome of each node the engine proved. A part states each binding it was proved under: a
 * quantifier's member, and each argument of a waypoint.
 */
import { DataFactory, type NamedNode, type Quad } from "n3";
import { OUTCOME_OF_VERDICT } from "@haibun/core/lib/domains/earl.js";
import { COMPARISON_NAMESPACE, EARL, LOG, MATH, NAMESPACE, PREDICATE_NAMESPACE, PROOF_NAMESPACE, PROOF_TERMS, RDF, XHV } from "@haibun/core/lib/domains/vocabularies.js";
import { EXPR, type TExpr, type TStatementAst } from "@haibun/core/lib/steps/domains/statement-ast.js";
import type { TBinding, TProofExport } from "../domains/logic.js";
import { pattern, patternText, quadsText, ruleText, type TN3List, type TN3Part, type TN3Pattern } from "./n3.js";

const { namedNode, literal, blankNode, quad } = DataFactory;

/** The individual of a part's assertion or result, by its position. */
/** The individuals a part names by its position: its assertion and its result. */
const POSITIONED = { assertion: "assertion", result: "result" } as const;
const positioned = (kind: keyof typeof POSITIONED, path: readonly number[]): NamedNode => namedNode(`${PROOF_NAMESPACE}${kind}${["", ...path].join("_")}`);
/** The individual of a node's statement. */
export const statementOf = (node: string): NamedNode => namedNode(`${PROOF_NAMESPACE}${node}`);
/** The predicate a statement's functor names. */
const predicateOf = (functor: string): NamedNode => namedNode(`${PREDICATE_NAMESPACE}${encodeURIComponent(functor)}`);
/** The IRI of an EARL outcome. */
const outcomeIri = (outcome: string): NamedNode => namedNode(`${NAMESPACE.earl}${outcome}`);
const PASSED = outcomeIri(OUTCOME_OF_VERDICT.proved);
/** The EARL outcome of each verdict that has one in EARL. */
const OUTCOMES: Readonly<Record<string, string>> = OUTCOME_OF_VERDICT;
/** The pattern that states the part at a position passed. */
export const passedAt = (path: readonly number[]): TN3Pattern => pattern(positioned(POSITIONED.result, path), EARL.outcome, PASSED);

// U-DECISION: a term and a literal argument both state their text, since a term's value is read as its node opens and the part's
// bindings state the values it read.
/** An argument as N3: a literal or a term as its text, a nested statement as the list of its predicate and its arguments, a list of
 *  statements as the list of each, a comparison as the list of its operator and its value, an arithmetic term as the list of its N3
 *  math builtin and its operands, and the value after a term as the list of the `next` link relation and the term. */
function exprPart(expr: TExpr): TN3Part {
	if (expr.kind === EXPR.literal || expr.kind === EXPR.term) return literal(expr.text);
	if (expr.kind === EXPR.statement) return { list: [predicateOf(expr.statement.functor), argumentsOf(expr.statement)] };
	if (expr.kind === EXPR.statements) return { list: expr.statements.map((one) => ({ list: [predicateOf(one.functor), argumentsOf(one)] })) };
	if (expr.kind === EXPR.arithmetic) return { list: [namedNode(MATH[expr.operator]), exprPart(expr.left), exprPart(expr.right)] };
	if (expr.kind === EXPR.next) return { list: [namedNode(XHV.next), exprPart(expr.value)] };
	return { list: [namedNode(`${COMPARISON_NAMESPACE}${expr.operator}`), exprPart(expr.value)] };
}

const argumentsOf = ({ args }: TStatementAst): TN3List => ({ list: args.map(({ expr }) => exprPart(expr)) });

/** The quads of a binding a part was proved under: a member of a quantifier's node, or each argument of a waypoint's node. The
 *  context a node opened isn't a value, so it isn't stated. */
function bindingQuads(assertion: NamedNode, binding: TBinding): Quad[] {
	if ("within" in binding) return [];
	const values = "member" in binding ? [{ value: binding.member }] : binding.args;
	return values.flatMap((value) => {
		const bound = blankNode();
		return [
			quad(assertion, namedNode(PROOF_TERMS.binding), bound),
			quad(bound, namedNode(PROOF_TERMS.node), statementOf(binding.node)),
			...("name" in value ? [quad(bound, namedNode(PROOF_TERMS.argument), literal(value.name))] : []),
			quad(bound, namedNode(RDF.value), literal(value.value)),
		];
	});
}

/** A line's proof as typed N3: the facts of each part, the statement of each node a part names, and the rules of each node's
 *  reading. `statements` holds the statement of each node. Throws where a part names a node without one. */
export function proofN3({ parts, rules }: TProofExport, statements: ReadonlyMap<string, TStatementAst>): string {
	const facts = parts.flatMap(({ path, node, verdict, reading, bindings }) => {
		const [assertion, result] = [positioned(POSITIONED.assertion, path), positioned(POSITIONED.result, path)];
		// U-DECISION: a contradiction doesn't have an EARL outcome, since EARL's outcomes don't state a test both passed and failed, so
		// its result states its type alone. A node's outcome is derived by its rules, so only a call states its outcome as a fact.
		const outcome = reading === undefined ? OUTCOMES[verdict] : undefined;
		return [
			quad(assertion, namedNode(RDF.type), namedNode(EARL.Assertion)),
			quad(assertion, namedNode(EARL.test), statementOf(node)),
			quad(assertion, namedNode(EARL.result), result),
			quad(result, namedNode(RDF.type), namedNode(EARL.TestResult)),
			...(outcome === undefined ? [] : [quad(result, namedNode(EARL.outcome), outcomeIri(outcome))]),
			...bindings.flatMap((binding) => bindingQuads(assertion, binding)),
		];
	});
	const nodes = [...new Set(parts.map(({ node }) => node))];
	const statementAt = (node: string): TStatementAst => {
		const statement = statements.get(node);
		if (statement === undefined) throw new Error(`the proof's part names the node ${node}, whose statement the export isn't given. Give the statement of each node of the proof.`);
		return statement;
	};
	const stated = nodes.map((node) => patternText(pattern(statementOf(node), predicateOf(statementAt(node).functor), argumentsOf(statementAt(node)))));
	const testCases = nodes.map((node) => quad(statementOf(node), namedNode(RDF.type), namedNode(EARL.TestCase)));
	const ruleLines = rules.map(({ head, body }) =>
		ruleText(
			body.map((condition) => ("path" in condition ? passedAt(condition.path) : pattern("?scope", LOG.notIncludes, { formula: condition.notIncludes.map(passedAt) }))),
			[passedAt(head)],
		),
	);
	return [quadsText([...facts, ...testCases]), ...stated, ...ruleLines].join("\n");
}
