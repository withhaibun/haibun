/**
 * A line's statement, a call's statement and the canonical line a statement renders as, through the steps actuality holds. A line
 * parses through the one step it resolves to, the head of the waypoint it applies or the step's own pattern, and each line it nests
 * parses the same way. A call a transport carries parses through its method's pattern, with each statement it states as a call read
 * as that call's line. A line, a call and a contract's sentence state one step where their statements are equal.
 */
import { Resolver } from "../../actuality/pipelines/resolver.js";
import type { TWorld } from "../../actuality/domains/world.js";
import type { AStepper } from "../domains/stepper.js";
import type { TStatementAst } from "../domains/statement-ast.js";
import { declaredSteps, patternOfStep, predicateOf, predicatePatterns } from "../derivations/predicate-registry.js";
import { astOfValues, astToLine, sameStatement } from "../derivations/statement-ast.js";
import { mapInputToStepValues } from "../derivations/named-vars.js";
import { runRegistry } from "./step-registry.js";
import { statedLines } from "./call-step.js";

/** Parses lines through the steps of `steppers`, each through the one step that resolves it. */
function lineParser(world: TWorld, steppers: AStepper[]): (line: string) => TStatementAst {
	const resolver = new Resolver(steppers, []);
	const parse = (line: string): TStatementAst => {
		const resolved = resolver.findSingleStepAction(line);
		const { rule } = resolved.step;
		const functor = rule === undefined ? predicateOf(resolved) : rule.head;
		return astOfValues(functor, resolved.stepValuesMap, patternOfStep(resolved, rule), world.domains, parse);
	};
	return parse;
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
	return astOfValues(functor, mapInputToStepValues(stated, stated, descriptor.pattern), descriptor.pattern, world.domains, lineParser(world, steppers));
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
