/**
 * The step lines a kireji feature writes as text. A line a feature writes as text is parsed again by the resolver, which restores
 * the quotes of a quoted statement it holds (`withStatementsAsWritten`), where a step's action from withAction states its statement
 * and renders it as its canonical line. A baseline records today's lines, which shrink as each feature states its steps through
 * their actions as it is touched.
 */
import ts from "typescript";
import type { TFound } from "./baseline.js";
import { lineOf, type TSources } from "./repository-files.js";

/** The finding of a feature that writes a step's line as text. */
export const STATEMENT_AS_TEXT = "writes a step's line as text in place of its statement from withAction";

/** A step's line as text: it starts with a lowercase letter and holds a word after it, where a sentence of prose starts with a capital
 *  and a value such as an address holds one word. */
const STEP_LINE = /^[a-z][^\s]*\s/;

/** The text a string or a template starts with, before its first substitution. */
const leadingText = (node: ts.Node): string | undefined => {
	if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
	if (ts.isTemplateExpression(node)) return node.head.text;
	return undefined;
};

/** Returns each step line the kireji features `sources` write as text: a string or a template of a list that starts as a step's line. */
export function statementsAsWrittenFindings(sources: TSources): TFound[] {
	return [...sources].flatMap(([file, source]): TFound[] => {
		const found: TFound[] = [];
		const visit = (node: ts.Node): void => {
			if (ts.isArrayLiteralExpression(node))
				for (const element of node.elements) {
					const text = leadingText(element);
					if (text !== undefined && STEP_LINE.test(text)) found.push({ file, finding: STATEMENT_AS_TEXT, line: lineOf(element) });
				}
			ts.forEachChild(node, visit);
		};
		visit(source);
		return found;
	});
}
