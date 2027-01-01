/**
 * The stepper option contract: an option whose value is present where a configuration leaves it unset states that value in its
 * declaration's `default`, which `getStepperOption` returns, and nothing else supplies it. A stepper's code doesn't state a fallback
 * for a value `getStepperOption` reads, and an option's description doesn't restate a default, so the value is stated once. An option
 * whose value is a credential or holds one declares the `secrets` of the value, by which every text that states the value obscures them.
 *
 * A fallback in code is a constant expression that `??`, `||` or a comparison with `undefined` substitutes for a value read through
 * `getStepperOption`, directly or through a const that holds the read in the same function, apart from an empty collection or an
 * empty text, which an option that states a list reads where it is unset. A constant expression is a string,
 * number, bigint, boolean or regular expression literal, a template, an array or object literal, a `new` expression, an upper-case
 * name (`MAX_PAGE_ROWS`), a property of a name that starts with an upper-case letter (`Access.unrestricted`), a const of the same file
 * whose initializer is a constant expression, or a conditional whose two branches are constant expressions. `null` and `undefined`
 * aren't constant expressions, since each states the absence.
 */
import * as ts from "../adapters/typescript-source.js";
import type { TFound } from "./baseline.js";
import { constInitializers, lineOf, nodesOf, unwrapped, type TSources } from "./repository-files.js";
import type { AStepper, IHasOptions, TStepperOption } from "../steps/domains/stepper.js";
import { constructorName } from "../domains/constructor-name.js";
import { isSecretName } from "../steps/domains/secrets.js";

export const OPTION_FALLBACK = "states a fallback for a value getStepperOption reads, which the option's `default` declares";
export const DEFAULT_REFUSED = "declares a `default` that its own parse refuses";
export const DEFAULT_RESTATED = "restates its `default` in its description";
export const DEFAULT_UNDECLARED = "states a default in its description, which its declaration's `default` states";
export const SECRETS_UNDECLARED = "names a credential and doesn't declare the `secrets` its value holds";
export const OPTION_READ_BY_NAME = "reads a module option by its name in the environment, which getStepperOption alone reads";
export const OPERATOR_OPTION = "declares an option an operator sets";
export const INTERNAL_OPTION = "declares an internal option";
/** The file a repository's counts of declared options are recorded under: the repository itself. */
const REPOSITORY_FILE = ".";
export const SECRET_REFUSED_IN_CLEAR = "states a secret in the refusal of its own parse";

/** The call that reads a stepper option. */
const OPTION_READ = "getStepperOption";
const FALLBACK_OPERATORS = new Set([ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.QuestionQuestionEqualsToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.BarBarEqualsToken]);
const EQUALS = new Set([ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken]);
const NOT_EQUALS = new Set([ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken]);
const LITERAL_KINDS = new Set([
	ts.SyntaxKind.StringLiteral,
	ts.SyntaxKind.NoSubstitutionTemplateLiteral,
	ts.SyntaxKind.TemplateExpression,
	ts.SyntaxKind.NumericLiteral,
	ts.SyntaxKind.BigIntLiteral,
	ts.SyntaxKind.TrueKeyword,
	ts.SyntaxKind.FalseKeyword,
	ts.SyntaxKind.RegularExpressionLiteral,
	ts.SyntaxKind.ArrayLiteralExpression,
	ts.SyntaxKind.ObjectLiteralExpression,
	ts.SyntaxKind.NewExpression,
]);
const SIGNS = new Set([ts.SyntaxKind.MinusToken, ts.SyntaxKind.PlusToken]);
/** A name that holds a constant by convention: upper-case words joined by underscores. */
const CONSTANT_NAME = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/;
const UPPER_INITIAL = /^[A-Z]/;
const NUMBER_NAMES = new Set(["Infinity", "NaN"]);
/** An empty set of const names. A read of an expression starts with it, and adds the name of each const it reads. */
const NOT_READING: ReadonlySet<string> = new Set();
/** A description that states a default where its option doesn't declare one: `(default …`, `default: …`, `defaults to …` or
 *  `(unset, <number>…`. */
const STATED_DEFAULT = /\(default\b|\bdefault:|\bdefaults to\b|\(unset, \d/i;
/** A description of an option whose value holds a credential among other things. */
const HOLDS_A_CREDENTIAL = /connection string/i;
/** Whether an option's value is a credential or holds one, by its name or by a name its description states, read up to each of its words. */
const namesACredential = (name: string, desc: string): boolean =>
	isSecretName(name) || HOLDS_A_CREDENTIAL.test(desc) || [...desc.matchAll(/\w+/g)].some(({ 0: word, index }) => isSecretName(desc.slice(0, index + word.length)));
/** A value no option takes, which a parse that states its value back would state in its refusal. */
const PROBE = "a value that no option takes";

/** Whether a property access is a chain of names whose first name starts with an upper-case letter. */
function constantProperty(node: ts.PropertyAccessExpression): boolean {
	const { expression } = node;
	if (ts.isIdentifier(expression)) return UPPER_INITIAL.test(expression.text);
	return ts.isPropertyAccessExpression(expression) && constantProperty(expression);
}

/** Returns whether an expression is a constant expression, reading a name through the file's consts, apart from those in `reading`. */
function constantReading(node: ts.Expression, consts: Map<string, ts.Expression>, reading: ReadonlySet<string>): boolean {
	if (LITERAL_KINDS.has(node.kind)) return true;
	if (unwrapped(node) !== node) return constantReading(unwrapped(node), consts, reading);
	if (ts.isPrefixUnaryExpression(node)) return SIGNS.has(node.operator) && constantReading(node.operand, consts, reading);
	if (ts.isConditionalExpression(node)) return constantReading(node.whenTrue, consts, reading) && constantReading(node.whenFalse, consts, reading);
	if (ts.isPropertyAccessExpression(node)) return constantProperty(node) || CONSTANT_NAME.test(node.name.text);
	if (!ts.isIdentifier(node)) return false;
	if (CONSTANT_NAME.test(node.text) || NUMBER_NAMES.has(node.text)) return true;
	const initializer = consts.get(node.text);
	return initializer !== undefined && !reading.has(node.text) && constantReading(initializer, consts, new Set([...reading, node.text]));
}

/** Returns whether an expression is a constant expression, reading a name through the file's consts. */
export const isConstantExpression = (node: ts.Expression, consts: Map<string, ts.Expression>): boolean => constantReading(node, consts, NOT_READING);

const isOptionRead = (node: ts.Expression): boolean => {
	const inner = unwrapped(node);
	return ts.isCallExpression(inner) && ts.isIdentifier(inner.expression) && inner.expression.text === OPTION_READ;
};

/** Whether an expression is an empty array, an empty object or an empty text: the value of an unset option that states a list. */
const isEmpty = (node: ts.Expression): boolean => {
	const inner = unwrapped(node);
	if (ts.isArrayLiteralExpression(inner)) return inner.elements.length === 0;
	if (ts.isObjectLiteralExpression(inner)) return inner.properties.length === 0;
	return (ts.isStringLiteral(inner) || ts.isNoSubstitutionTemplateLiteral(inner)) && inner.text === "";
};

const isUndefined = (node: ts.Expression): boolean => (ts.isIdentifier(node) && node.text === "undefined") || node.kind === ts.SyntaxKind.NullKeyword;

/** The function that holds a node, or the file where no function holds it. */
function containerOf(node: ts.Node): ts.Node {
	return ts.findAncestor(node.parent, (at) => ts.isFunctionLike(at)) ?? node.getSourceFile();
}

/** The fallback branch of a conditional that compares `read` with `undefined` or `null`, where `read` is its kept branch. */
function fallbackOf(node: ts.ConditionalExpression, reads: (expression: ts.Expression) => boolean): ts.Expression | undefined {
	const condition = unwrapped(node.condition);
	if (!ts.isBinaryExpression(condition)) return undefined;
	const [compared, other] = isUndefined(condition.right) ? [condition.left, condition.right] : [condition.right, condition.left];
	if (!isUndefined(other) || !reads(compared)) return undefined;
	if (EQUALS.has(condition.operatorToken.kind)) return node.whenTrue;
	return NOT_EQUALS.has(condition.operatorToken.kind) ? node.whenFalse : undefined;
}

/** Each fallback a source file states for a value `getStepperOption` reads, at its line. */
function sourceFallbacks(file: string, source: ts.SourceFile): TFound[] {
	const consts = constInitializers(source);
	const held = new Map<ts.Node, Set<string>>();
	for (const node of nodesOf(source)) {
		if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer !== undefined && isOptionRead(node.initializer)) {
			const container = containerOf(node);
			const names = held.get(container);
			if (names === undefined) held.set(container, new Set([node.name.text]));
			else names.add(node.name.text);
		}
	}
	const found: TFound[] = [];
	for (const node of nodesOf(source)) {
		const names = held.get(containerOf(node));
		const reads = (expression: ts.Expression): boolean => {
			const inner = unwrapped(expression);
			return isOptionRead(inner) || (ts.isIdentifier(inner) && names?.has(inner.text) === true);
		};
		const fallback =
			ts.isBinaryExpression(node) && FALLBACK_OPERATORS.has(node.operatorToken.kind) && reads(node.left)
				? node.right
				: ts.isConditionalExpression(node)
					? fallbackOf(node, reads)
					: undefined;
		if (fallback !== undefined && !isEmpty(fallback) && isConstantExpression(fallback, consts)) found.push({ file, finding: OPTION_FALLBACK, line: lineOf(node) });
	}
	return found;
}

/** The fallbacks `sources` state for values `getStepperOption` reads, each at its line. */
export function optionFallbackFindings(sources: TSources): TFound[] {
	return [...sources].flatMap(([file, source]) => sourceFallbacks(file, source));
}

/** Each option of `steppers` whose declaration breaks the contract: a `default` its parse refuses, a description that restates its
 *  `default` or states one its declaration doesn't, a credential whose declaration doesn't name its secrets, or a secret its parse states back. */
export function optionDeclarationFindings(steppers: readonly { file: string; stepper: AStepper }[]): TFound[] {
	return steppers.flatMap(({ file, stepper }) => {
		const { options } = stepper as IHasOptions;
		if (options === undefined) return [];
		return Object.entries(options).flatMap(([name, option]): TFound[] => {
			const at = `${constructorName(stepper)}.${name}`;
			if (option.secrets === undefined && namesACredential(name, option.desc)) return [{ file, finding: `${at} ${SECRETS_UNDECLARED}` }];
			if (option.secrets !== undefined && option.parse(PROBE).parseError?.includes(PROBE)) return [{ file, finding: `${at} ${SECRET_REFUSED_IN_CLEAR}` }];
			if (option.default === undefined) return STATED_DEFAULT.test(option.desc) ? [{ file, finding: `${at} ${DEFAULT_UNDECLARED}` }] : [];
			const restated = new RegExp(`(\\bdefault:?|\\bdefaults to|\\bunset,( it is)?)\\s*"?${RegExp.escape(option.default)}`, "i");
			return [
				...(option.parse(option.default).parseError === undefined ? [] : [{ file, finding: `${at} ${DEFAULT_REFUSED}` }]),
				...(restated.test(option.desc) ? [{ file, finding: `${at} ${DEFAULT_RESTATED}` }] : []),
			];
		});
	});
}

/** One finding for each declared option, by whether an operator sets it, so the counts of declared options only fall: a change that adds an option removes one it replaces. */
export const optionCount = (options: readonly Pick<TStepperOption, "internal" | "desc">[]): TFound[] =>
	options.map(({ internal }) => ({ file: REPOSITORY_FILE, finding: internal === true ? INTERNAL_OPTION : OPERATOR_OPTION }));

/** The object that holds the module options, by the name every holder gives it. */
const MODULE_OPTIONS = "moduleOptions";
/** A test file, whose fixtures state module options by name. */
const TEST_FILE = /\.test\.ts$|\/test\//;
const namesModuleOptions = (node: ts.Expression): boolean =>
	(ts.isIdentifier(node) && node.text === MODULE_OPTIONS) || (ts.isPropertyAccessExpression(node) && node.name.text === MODULE_OPTIONS);

/** Each place outside `readers` and the tests where a source file reads or writes a module option by its name in the environment. The one read, `getStepperOption`, returns an
 *  option's set value, else its base option's, else its default, so a read beside it would return another value for the same option. */
export function optionReadsByName(sources: TSources, readers: readonly string[]): TFound[] {
	const allowed = new Set(readers);
	return [...sources].flatMap(([file, source]) =>
		allowed.has(file) || TEST_FILE.test(file)
			? []
			: nodesOf(source).flatMap((node) =>
					ts.isElementAccessExpression(node) && namesModuleOptions(node.expression) ? [{ file, finding: OPTION_READ_BY_NAME, line: lineOf(node) }] : [],
				),
	);
}
