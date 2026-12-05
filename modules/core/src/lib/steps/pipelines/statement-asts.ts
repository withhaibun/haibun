/**
 * A line's statement, a call's statement and the canonical line a statement renders as, through the steps actuality holds. A line
 * parses through the one step it resolves to, the outcome of the waypoint it applies or the step's own pattern, and each line it nests
 * parses the same way. A call a transport carries parses through its method's pattern, with each statement it states as a call read
 * as that call's line. A line, a call and a contract's sentence state one step where their statements are equal. A waypoint line and
 * a universal rule's line read as the outcome and the proof of the rule they state, through the patterns of the steps that state them.
 */
import { Resolver } from "../../actuality/pipelines/resolver.js";
import type { TWorld } from "../../actuality/domains/world.js";
import { statedOptions, type AStepper, type TParsedStep } from "../domains/stepper.js";
import { valueAt } from "../../domains/item-at.js";
import type { TStatementAst } from "../domains/statement-ast.js";
import { declaredSteps, patternOfStep, predicateOf, predicatePatterns } from "../derivations/predicate-registry.js";
import { astOfValues, astToLine, sameStatement, universalOf } from "../derivations/statement-ast.js";
import { phraseMatch } from "../derivations/named-vars.js";
import {
	UNIVERSAL_PART,
	UNIVERSAL_PATTERN,
	WAYPOINT_LABEL_PATTERN,
	WAYPOINT_PROOF_PART,
	WAYPOINT_WITH_PROOF_PATTERN,
	type TWaypointDeclared,
} from "../domains/waypoint-pattern.js";
import { WAYPOINT_OUTCOME_PARAM } from "../domains/waypoint-call.js";
import { mapInputToStepValues } from "../derivations/named-vars.js";
import { runRegistry } from "./step-registry.js";
import { statedLines } from "./call-step.js";

/** The statement a parsed step states: the predicate its step proves, or the outcome of the waypoint it applies, with each statement it
 *  holds read from the steps that statement parsed to, so a step's line isn't parsed again. */
export function statementOf({ action, statements }: TParsedStep, domains: TWorld["domains"]): TStatementAst {
	const { rule, compares } = action.step;
	const byLine = new Map([...statements.values()].flat().map((step) => [step.in, step]));
	const stated = { functor: rule === undefined ? predicateOf(action) : rule.outcome, values: action.stepValuesMap, options: statedOptions(action), compares };
	return astOfValues(stated, patternOfStep(action, rule), domains, (line) => statementOf(valueAt(byLine, line, "a statement the step holds"), domains));
}

/** Parses lines through the steps of `steppers`, each through the one step that resolves it. */
function lineParser(world: TWorld, steppers: AStepper[]): (line: string) => TStatementAst {
	const resolver = new Resolver(steppers, []);
	return (line) => statementOf(resolver.parsedStep(line, undefined, [0]), world.domains);
}

/** The statement a line states, through the step that resolves it. Throws where the line, or a line it nests, doesn't resolve to one step. */
export const lineAst = (world: TWorld, steppers: AStepper[], line: string): TStatementAst => lineParser(world, steppers)(line);

/** The statement a call a transport carries states: its method with its named parameters. A step another host runs proves that
 *  host's predicate, so its call doesn't have a statement here. */
export function callAst(world: TWorld, steppers: AStepper[], method: string, input: Record<string, unknown>): TStatementAst {
	const tool = runRegistry(world).named(method);
	const { descriptor, stepDef } = tool;
	if (stepDef === undefined) throw new Error(`${method} runs at another host, which holds its statement. State a call of a step this process runs.`);
	const stated = statedLines(tool, input, world);
	const functor = predicateOf({ stepperName: descriptor.stepperName, actionName: descriptor.stepName, step: stepDef });
	const values = mapInputToStepValues(stated, stated, descriptor.pattern);
	return astOfValues({ functor, values, options: [], compares: stepDef.compares }, descriptor.pattern, world.domains, lineParser(world, steppers));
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
	const patterns = predicatePatterns(declaredSteps(steppers));
	const patternOf = (functor: string): string => {
		const pattern = patterns.get(functor);
		if (pattern === undefined) throw new Error(`${functor} isn't a predicate the steps or the waypoints in scope prove. State a statement of a step that holds.`);
		return pattern;
	};
	return astToLine(ast, patternOf, world.domains);
}

/** A waypoint line's outcome and its proof as the line writes them, through the pattern of the step that states a waypoint with a proof,
 *  or its outcome alone where it doesn't state a proof, or undefined where the line doesn't state a waypoint. */
export function waypointDeclared(line: string): TWaypointDeclared | undefined {
	const proved = phraseMatch(WAYPOINT_WITH_PROOF_PATTERN, line)?.written;
	const outcome = proved?.[WAYPOINT_OUTCOME_PARAM];
	const proof = proved?.[WAYPOINT_PROOF_PART];
	if (outcome !== undefined && proof !== undefined) return { outcome: outcome.trim(), proof: proof.trim() };
	const labelled = phraseMatch(WAYPOINT_LABEL_PATTERN, line)?.written[WAYPOINT_OUTCOME_PARAM];
	return labelled === undefined ? undefined : { outcome: labelled.trim() };
}

/** The rule a universal rule's line states, `for every {x: D} where B, H`, through the pattern of the step that states it: the outcome H,
 *  whose variable x ranges over the domain D, and the body B as its proof. Undefined where the line doesn't state a universal rule. */
export function universalDeclared(line: string): TWaypointDeclared | undefined {
	const written = phraseMatch(UNIVERSAL_PATTERN, line)?.written[UNIVERSAL_PART];
	const universal = written === undefined ? undefined : universalOf(written);
	if (universal === undefined) return undefined;
	const { variable, domain, body, outcome } = universal;
	return { outcome: outcome.replaceAll(`{${variable}}`, `{${variable}: ${domain}}`), proof: body };
}
