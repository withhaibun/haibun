/**
 * The step lines a kireji document writes: each line of a string a variable typed `TKirejiStep` or `TKirejiExport` holds,
 * or a value cast to `TKirejiStep`, holds. A line reads as its run reads it, with each escape of its string as the text the
 * escape states. An empty line and a line that starts with `#` aren't steps.
 * X-DECISION: the language server parses through the module of core's test tooling, so one module reads TypeScript source.
 */
import * as ts from "@haibun/core/lib/test/typescript-source.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { KIREJI_TYPE_NAMES } from "../domains/lsp.js";

/** A step line of a kireji document: its text, and the offsets in the document where the document starts and ends writing it. */
type TKirejiLine = { text: string; offset: number; end: number };

const [STEP_TYPE, EXPORT_TYPE] = KIREJI_TYPE_NAMES;
const COMMENT = "#";
/** A line of a text, without the white space around it. */
const LINE = /\S(?:.*\S)?/g;
/** An escape of a string, or any other character. */
const WRITTEN = /\\(?:u\{[^}]*\}|u.{4}|x.{2}|\r\n|.)|./gs;

type TStringNode = ts.StringLiteral | ts.NoSubstitutionTemplateLiteral | ts.TemplateExpression;
const isStringNode = (node: ts.Node): node is TStringNode => ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateExpression(node);

const scanner = ts.createScanner(false);
/** The text an escape states, such as a quote for `\"`. */
function escapedText(written: string): string {
	scanner.setText(`"${written}"`);
	scanner.scan();
	return scanner.getTokenValue();
}

/** Each step line of a string node: its quotes are left out, and each line break of the text it states ends a line. */
function linesOf(node: TStringNode, source: ts.SourceFile): TKirejiLine[] {
	const opens = node.getStart(source) + 1;
	const stated = [...node.getText(source).slice(1, -1).matchAll(WRITTEN)].flatMap(({ 0: written, index }) =>
		(written.startsWith("\\") ? escapedText(written) : written).split("").map((character) => ({ character, at: opens + index })),
	);
	const text = stated.map(({ character }) => character).join("");
	const writtenAt = [...stated.map(({ at }) => at), node.getEnd() - 1];
	return [...text.matchAll(LINE)]
		.filter(([line]) => !line.startsWith(COMMENT))
		.map(({ 0: line, index }) => ({ text: line, offset: itemAt(writtenAt, index), end: itemAt(writtenAt, index + line.length) }));
}

/** The step lines of a value: a string's lines, or each string's lines in an array. */
function valueLines(node: ts.Node, source: ts.SourceFile): TKirejiLine[] {
	if (ts.isArrayLiteralExpression(node)) return node.elements.filter(isStringNode).flatMap((element) => linesOf(element, source));
	return isStringNode(node) ? linesOf(node, source) : [];
}

/** The step lines of a kireji document, in the order it writes them. */
export function kirejiLines(path: string, text: string): TKirejiLine[] {
	const source = ts.parseSource(path, text);
	const found: TKirejiLine[] = [];
	const visit = (node: ts.Node): void => {
		// A variable typed `TKirejiStep[]` is an array type rather than a type reference, so its declaration isn't read.
		if (ts.isVariableDeclaration(node) && node.type && ts.isTypeReferenceNode(node.type) && node.initializer) {
			const typeName = node.type.typeName.getText(source);
			if (typeName.includes(STEP_TYPE)) found.push(...valueLines(node.initializer, source));
			else if (typeName.endsWith(EXPORT_TYPE) && ts.isObjectLiteralExpression(node.initializer))
				for (const property of node.initializer.properties) if (ts.isPropertyAssignment(property)) found.push(...valueLines(property.initializer, source));
		}
		if (ts.isAsExpression(node) && node.type.getText(source).includes(STEP_TYPE)) found.push(...valueLines(node.expression, source));
		ts.forEachChild(node, visit);
	};
	visit(source);
	return found;
}
