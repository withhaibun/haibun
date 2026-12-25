import { AStepper, TStepperSteps, type TPlaceholderDomain, type TPlaceholderName, type TRequiredTexts, type TOptionalTexts } from "../../lib/steps/domains/stepper.js";
import type {
	DOMAIN_ALTERNATIVES,
	DOMAIN_CLAUSE,
	DOMAIN_CONJUNCTS,
	DOMAIN_READ_STATEMENT,
	DOMAIN_STATEMENT,
	DOMAIN_UNION,
	DomainInputTypes,
	DomainTypes,
} from "../../lib/domains/domains.js";
import { phraseParts } from "../../lib/steps/domains/phrase.js";
import { EXPR, type TExpr, type TStatementAst } from "../../lib/steps/domains/statement-ast.js";
import { astToLine, exprLine } from "../../lib/steps/derivations/statement-ast.js";
import { LIST_CONNECTIVES } from "../../lib/steps/domains/connectives.js";
import { predicateOf } from "../../lib/steps/derivations/predicate-registry.js";
import { constructorName } from "../../lib/domains/constructor-name.js";
import { onOneLine } from "../../lib/steps/domains/quoted-term.js";

type TStepWithGwta = TStepperSteps[keyof TStepperSteps] & { gwta: string };
type TStepWithExact = TStepperSteps[keyof TStepperSteps] & { exact: string };

const isStepWithGwta = (step: unknown): step is TStepWithGwta => {
	return typeof (step as Partial<TStepWithGwta>).gwta === "string";
};

const isStepWithExact = (step: unknown): step is TStepWithExact => {
	return typeof (step as Partial<TStepWithExact>).exact === "string";
};

type TNestedArgValue = string | number | boolean | null | TActionExecutor<string> | TNestedArgValue[] | { [key: string]: TNestedArgValue };

/** A scalar member of a domain's value as a builder takes it, which `resolveArgValue` writes as its text: a text member takes a
 *  number or a boolean too, and a number or a boolean member takes itself. An object or an array member isn't taken. */
type TScalarOf<V> = V extends string ? string | number | boolean : V extends number | boolean ? V : never;
/** A member of a domain's DomainInputTypes entry as a builder takes it: a scalar as `TScalarOf` takes it, and an object as itself,
 *  which `resolveArgValue` writes as JSON text. An array isn't taken, since `resolveArgValue` writes its members separated by
 *  spaces, which isn't the text of the list. */
type TInputMemberOf<V> = V extends readonly unknown[] ? never : V extends object ? V : TScalarOf<V>;
/** What a builder takes for a domain's value. Every domain takes text, which the resolver reads at feature load as it reads a plain
 *  line: a quoted value, a variable's name or JSON text. A domain takes an object where its DomainInputTypes entry states one, and
 *  a scalar of its DomainTypes entry. A domain whose input is `unknown`, and a domain without a DomainTypes entry, take nested JSON. */
type TArgOfDomain<D extends string> = D extends keyof DomainInputTypes
	? unknown extends DomainInputTypes[D]
		? TNestedArgValue
		: string | TInputMemberOf<DomainInputTypes[D]>
	: D extends keyof DomainTypes
		? string | TScalarOf<DomainTypes[D]>
		: TNestedArgValue;
/** What a builder takes for a placeholder. A statement takes its line or a call of a step, and the statements a connective joins take the text that joins them or a
 *  call of a step for each, two or more. A domain stated by a literal key takes what `TArgOfDomain` states. A union domain and a key that isn't a literal type take
 *  nested JSON, which `resolveArgValue` writes as text. */
type TPlaceholderValueType<Domain extends string> = Domain extends typeof DOMAIN_STATEMENT | typeof DOMAIN_CLAUSE | typeof DOMAIN_READ_STATEMENT
	? string | TActionExecutor<string>
	: Domain extends typeof DOMAIN_CONJUNCTS | typeof DOMAIN_ALTERNATIVES
		? string | [TActionExecutor<string>, TActionExecutor<string>, ...TActionExecutor<string>[]]
		: string extends Domain
			? TNestedArgValue
			: Domain extends `${string}${typeof DOMAIN_UNION}${string}`
				? TNestedArgValue
				: TArgOfDomain<Domain>;

/** The arguments a call of a step takes: each placeholder every line of its pattern states, and each placeholder of an optional group,
 *  which a call may leave out, by its name. */
type TActionArgsInput<S extends string> = { [I in TRequiredTexts<S> as TPlaceholderName<I>]: TPlaceholderValueType<TPlaceholderDomain<I>> } & {
	[I in TOptionalTexts<S> as TPlaceholderName<I>]?: TPlaceholderValueType<TPlaceholderDomain<I>>;
};
/** The arguments of a call as its line states them: each as its text. */
type TActionArgsResolved<S extends string> = { [I in TRequiredTexts<S> as TPlaceholderName<I>]: string } & { [I in TOptionalTexts<S> as TPlaceholderName<I>]?: string };

/** A call of a step as a feature states it: the step's name, each argument as its text, the statement the call states, and the
 *  canonical line the statement renders as. */
export type TActionExecutor<S extends string> = () => { actionName: string; args: TActionArgsResolved<S>; statement: TStatementAst; gwta: string };

type TCurriedAction<S extends string> = (args: TActionArgsInput<S>) => TActionExecutor<S>;

// Kireji step: either a string (prose/step) or an action executor function
export type TKirejiStep = string | TActionExecutor<string>;

// Kireji export structure: keys are feature/background names, values are arrays of steps or a multi-line string
export type TKirejiExport = { [featureName: string]: TKirejiStep[] | string };

/** A step's pattern as `declareSteps` types it: its gwta or its exact line, which share the pattern's type. */
type TPatternOf<S> = S extends { gwta?: infer L } ? Exclude<L, undefined> : never;
/** The action of each step `declareSteps` declares with a literal pattern, by the step's name. A step whose pattern isn't a
 *  literal type, or that doesn't state a pattern, doesn't have one. */
type TActionsFromStepper<T extends AStepper> = {
	[K in keyof T["steps"] & string]: TPatternOf<T["steps"][K]> extends infer L extends string ? (string extends L ? never : TCurriedAction<L>) : never;
};

type TActionFactory = (args: Record<string, TNestedArgValue>) => TActionExecutor<string>;

// U-DECISION: the patterns of the steps whose actions withAction made are held by functor as their actions are made, so a
// statement renders the statements it nests through their own steps' patterns without a world.
/** The pattern of each functor a call of `stepActions` states, which renders a statement and the statements it nests as their lines. */
const PATTERNS = new Map<string, string>();
const patternOf = (functor: string): string => {
	const pattern = PATTERNS.get(functor);
	if (pattern === undefined)
		throw new Error(`no step ${functor} was made with withAction or stepActions, so its line can't be rendered. Make the step's actions with withAction or stepActions.`);
	return pattern;
};

/** The expression of an argument a call is given for a part of `domain`: the statement of a nested call, the statement of each call a connective joins, and the text
 *  of any other value as written. */
const exprOfArg = (value: TNestedArgValue, domain: string): TExpr => {
	if (typeof value === "function") return { kind: EXPR.statement, statement: value().statement };
	if (!Array.isArray(value) || !LIST_CONNECTIVES.has(domain)) return { kind: EXPR.term, text: resolveArgValue(value) };
	return { kind: EXPR.statements, statements: value.flatMap((call) => (typeof call === "function" ? [call().statement] : [])) };
};

const resolveArgValue = (value: TNestedArgValue): string => {
	if (value === null) {
		return "null";
	}

	if (typeof value === "function") {
		const executed = value();
		return executed.gwta;
	}

	if (Array.isArray(value)) {
		return value.map(resolveArgValue).join(" ");
	}

	// JSON, not haibun composite-literal form, Zod-validated step inputs expect JSON.
	if (typeof value === "object") return onOneLine(JSON.stringify(value));

	return onOneLine(String(value));
};

/** Why a step action doesn't convert to text: it is a function, whose text would be its source rather than a step line. */
export const ACTION_WITHOUT_LINE_FORM =
	"a step action can't be converted to text, so it can't be interpolated into a template literal or a string. Compose it with limitedTo({ count, statement }), or write its line directly";

/** The message for an action called without a required argument, which names the argument and the action. */
export const missingArgumentRefusal = (name: string, actionName: string): string => `Missing argument "${name}" for action "${actionName}"`;

/** Returns an action whose conversion to text throws, so an action interpolated into a feature's line fails as the feature is built. */
function withoutLineForm<S extends string>(action: TActionExecutor<S>): TActionExecutor<S> {
	const refused = () => {
		throw new Error(ACTION_WITHOUT_LINE_FORM);
	};
	return Object.defineProperties(action, { toString: { value: refused }, [Symbol.toPrimitive]: { value: refused } });
}

export const withAction = <T extends AStepper>(stepper: T): TActionsFromStepper<T> => stepActions(stepper) as TActionsFromStepper<T>;

/** The action of each of a stepper's steps that declares a gwta or an exact line, by the step's name. An exact line doesn't take
 *  arguments, so its action is called with `{}`, as a gwta without placeholders is. */
export const stepActions = (stepper: AStepper): Record<string, TActionFactory> => {
	const actions: Record<string, TActionFactory> = {};

	const stepperName = constructorName(stepper);
	for (const actionName in stepper.steps) {
		const step = stepper.steps[actionName];

		if (isStepWithGwta(step)) {
			const functor = predicateOf({ stepperName, actionName, step });
			PATTERNS.set(functor, step.gwta);
			// A line states each optional group whose placeholders an action is given, so an action takes them, as TActionArgsInput types it.
			const parts = phraseParts(step.gwta);

			actions[actionName] = (args: Record<string, TNestedArgValue>) => {
				const normalizedArgs: Record<string, string> = {};
				const stated: TStatementAst["args"] = [];
				for (const { name, domain, optional } of parts) {
					const value = args[name];
					if (value === undefined && !optional) throw new Error(missingArgumentRefusal(name, actionName));
					if (value === undefined) continue;
					const expr = exprOfArg(value, domain);
					normalizedArgs[name] = exprLine(expr, domain, patternOf, {});
					stated.push({ name, expr });
				}
				const statement: TStatementAst = { functor, args: stated, options: [] };
				return withoutLineForm(() => ({ actionName, args: normalizedArgs, statement, gwta: astToLine(statement, patternOf, {}) }));
			};
		} else if (isStepWithExact(step)) {
			const functor = predicateOf({ stepperName, actionName, step });
			PATTERNS.set(functor, step.exact);
			const statement: TStatementAst = { functor, args: [], options: [] };
			actions[actionName] = () => withoutLineForm(() => ({ actionName, args: {}, statement, gwta: astToLine(statement, patternOf, {}) }));
		}
	}

	return actions;
};
