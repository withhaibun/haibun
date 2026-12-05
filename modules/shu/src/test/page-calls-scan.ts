/**
 * The step each call of a view names (A1). A view calls a step through `callStep`, and names the step by a method a domain
 * declares, such as `RPC_METHOD`'s, which the step catalog resolves to the step's declaration. The scan reads each call of
 * `callStep` in shu's views, and finds each call that names its step by a string the view writes: a literal, or a const of the
 * view that holds one.
 */
import ts from "typescript";
import type { TFound } from "@haibun/core/lib/test/baseline.js";
import { constInitializers, lineOf, parsedSource } from "@haibun/core/lib/test/repository-files.js";

/** The function through which a view calls a step. */
const STEP_CALL = "callStep";

/** The string an expression writes, where it is a literal, through an `as` assertion. */
function literalOf(expression: ts.Expression): string | undefined {
	const value = ts.isAsExpression(expression) ? expression.expression : expression;
	return ts.isStringLiteralLike(value) ? value.text : undefined;
}

/** The step name a call's argument writes: the literal, or the literal a const of the same file holds. */
function writtenStep(argument: ts.Expression, consts: ReadonlyMap<string, ts.Expression>): string | undefined {
	const literal = literalOf(argument);
	if (literal !== undefined) return literal;
	const held = ts.isIdentifier(argument) ? consts.get(argument.text) : undefined;
	return held === undefined ? undefined : literalOf(held);
}

/** Each call of `callStep` in `files` that names its step by a string the file writes, at its line. */
export function pageCallFindings(repository: string, files: readonly string[]): TFound[] {
	return files.flatMap((file) => {
		const source = parsedSource(repository, file);
		const consts = constInitializers(source);
		const found: TFound[] = [];
		const visit = (node: ts.Node): void => {
			if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === STEP_CALL) {
				const [argument] = node.arguments;
				const written = argument === undefined ? undefined : writtenStep(argument, consts);
				if (written !== undefined) found.push({ file, finding: `calls the step ${written} by a name the view writes`, line: lineOf(node) });
			}
			ts.forEachChild(node, visit);
		};
		visit(source);
		return found;
	});
}
