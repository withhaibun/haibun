/**
 * A line's statement, a call's statement and the canonical line a statement renders as, through the steps actuality holds. A line
 * parses through the one step it resolves to, the outcome of the waypoint it applies or the step's own pattern, and each line it nests
 * parses the same way. A call a transport carries parses through its method's pattern, with each statement it states as a call read
 * as that call's line. A line, a call and a contract's sentence state one step where their statements are equal. A waypoint line reads as
 * the outcome and the proof of the rule it states, through the pattern of the step that states it.
 */
import { Resolver } from "../../actuality/pipelines/resolver.js";
import type { TWorld } from "../../actuality/domains/world.js";
import { statedOptions, type AStepper, type TFeatureStep } from "../domains/stepper.js";
import { valueAt } from "../../domains/item-at.js";
import type { TStatementAst } from "../domains/statement-ast.js";
import { declaredSteps, patternOfStep, predicateOf, provedPattern } from "../derivations/predicate-registry.js";
import { astOfValues, astToLine, sameStatement } from "../derivations/statement-ast.js";
import { phraseMatch } from "../derivations/named-vars.js";
import { WAYPOINT_LABEL_PATTERN, WAYPOINT_PROOF_PART, WAYPOINT_WITH_PROOF_PATTERN, type TWaypointDeclared } from "../domains/waypoint-pattern.js";
import { WAYPOINT_OUTCOME_PARAM } from "../domains/waypoint-call.js";
import { runRegistry } from "./step-registry.js";
import { featureStepOfCall, statedLines } from "./call-step.js";

/** The statement a parsed step states: the predicate its step proves, or the outcome of the waypoint it applies, with each statement it
 *  holds read from the steps that statement parsed to, so a step's line isn't parsed again. */
export function statementOf({ action, statements }: TFeatureStep, domains: TWorld["domains"]): TStatementAst {
	const { rule, compares } = action.step;
	const stated = { functor: rule === undefined ? predicateOf(action) : rule.outcome, values: action.stepValuesMap, options: statedOptions(action), compares };
	const held = (name: string) => valueAt(statements, name, "a statement the step holds").map((step) => statementOf(step, domains));
	return astOfValues(stated, patternOfStep(action, rule), domains, held);
}

/** The statement a line states, through the step that resolves it. Throws where the line, or a line it nests, doesn't resolve to one step. */
export const lineAst = (world: TWorld, steppers: AStepper[], line: string): TStatementAst =>
	statementOf(Resolver.within(steppers, world).parsedStep(line, undefined, [0]), world.domains);

/** The statement a call a transport carries states: its method with its named parameters. A step another host runs proves that
 *  host's predicate, so its call doesn't have a statement here. */
export function callAst(world: TWorld, steppers: AStepper[], method: string, input: Record<string, unknown>): TStatementAst {
	const tool = runRegistry(world).named(method);
	if (tool.stepDef === undefined) throw new Error(`${method} runs at another host, which holds its statement. State a call of a step this process runs.`);
	const stated = statedLines(tool, input, world);
	return statementOf(Resolver.within(steppers, world).withStatements(featureStepOfCall(tool, stated, stated, [0])), world.domains);
}

/** The statements a call and a line state, and whether they are the same, as a model's tool call and the line it stands for are. */
export function callAndLine(
	world: TWorld,
	steppers: AStepper[],
	method: string,
	input: Record<string, unknown>,
	line: string,
): { call: TStatementAst; written: TStatementAst; same: boolean } {
	const [call, written] = [callAst(world, steppers, method, input), lineAst(world, steppers, line)];
	return { call, written, same: sameStatement(call, written) };
}

/** The canonical line a statement renders as, through the pattern of the step or the waypoint that proves each functor it states. */
export function lineOfAst(world: TWorld, steppers: AStepper[], ast: TStatementAst): string {
	return astToLine(ast, provedPattern(declaredSteps(steppers)), world.domains);
}

/** A waypoint line's outcome as the line writes it and the statement of its proof, through the pattern of the step that states a waypoint with a
 *  proof, or its outcome alone where it doesn't state a proof, or undefined where the line doesn't state a waypoint. */
export function waypointDeclared(line: string): TWaypointDeclared | undefined {
	const proved = phraseMatch(WAYPOINT_WITH_PROOF_PATTERN, line)?.written;
	const outcome = proved?.[WAYPOINT_OUTCOME_PARAM];
	const proof = proved?.[WAYPOINT_PROOF_PART];
	if (outcome !== undefined && proof !== undefined) return { outcome: outcome.trim(), proof: proof.trim() };
	const labelled = phraseMatch(WAYPOINT_LABEL_PATTERN, line)?.written[WAYPOINT_OUTCOME_PARAM];
	return labelled === undefined ? undefined : { outcome: labelled.trim() };
}
