/**
 * The default values a repository's source states, read through the TypeScript parser. A value that is absent is refused
 * with a message that names what supplies it, or its type states it as optional and the code reads its absence by name. A
 * default replaces it with another value.
 *
 * A finding in a source file is one of these:
 * - `a ?? b`, `a ??= b`, `a || b` or `a ||= b` where `b` is a constant expression;
 * - a parameter's initializer;
 * - a binding element's initializer, in a destructured parameter or declaration;
 * - a call of a method named `default`, which a zod schema defines.
 *
 * A constant expression is as option-rules.ts states it.
 */
import ts from "typescript";
import type { TFound } from "./baseline.js";
import { constInitializers, lineOf, type TSources } from "./repository-files.js";
import { isConstantExpression } from "./option-rules.js";

export const FILLS_ABSENT = "fills an absent value with a constant through ??";
export const FILLS_FALSY = "fills a falsy value with a constant through ||";
export const PARAMETER_DEFAULT = "states a parameter's default value";
export const DESTRUCTURED_DEFAULT = "states a destructured default value";
export const SCHEMA_DEFAULT = "states a schema's default value through .default()";

const NULLISH_OPERATORS = new Set([ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.QuestionQuestionEqualsToken]);
const FALSY_OPERATORS = new Set([ts.SyntaxKind.BarBarToken, ts.SyntaxKind.BarBarEqualsToken]);
const SCHEMA_DEFAULT_METHOD = "default";

/** The finding a node is, where it is one. */
function findingOf(node: ts.Node, consts: Map<string, ts.Expression>): string | undefined {
	if (ts.isBinaryExpression(node)) {
		const operator = node.operatorToken.kind;
		if (NULLISH_OPERATORS.has(operator) && isConstantExpression(node.right, consts)) return FILLS_ABSENT;
		if (FALSY_OPERATORS.has(operator) && isConstantExpression(node.right, consts)) return FILLS_FALSY;
		return undefined;
	}
	if (ts.isParameter(node)) return node.initializer === undefined ? undefined : PARAMETER_DEFAULT;
	if (ts.isBindingElement(node)) return node.initializer === undefined ? undefined : DESTRUCTURED_DEFAULT;
	if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === SCHEMA_DEFAULT_METHOD) return SCHEMA_DEFAULT;
	return undefined;
}

/** Each default value a source file states, at its line. */
function sourceDefaults(file: string, source: ts.SourceFile): TFound[] {
	const consts = constInitializers(source);
	const found: TFound[] = [];
	const visit = (node: ts.Node): void => {
		const finding = findingOf(node, consts);
		if (finding !== undefined) found.push({ file, finding, line: lineOf(node) });
		ts.forEachChild(node, visit);
	};
	visit(source);
	return found;
}

/** The default values that `sources` state, each at its line. */
export function defaultFindings(sources: TSources): TFound[] {
	return [...sources].flatMap(([file, source]) => sourceDefaults(file, source));
}
