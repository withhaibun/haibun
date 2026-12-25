/**
 * The predicate registry: each predicate a line names, derived from the steppers' declarations. A step proves the
 * predicate its method names, or the one it declares, such as member_of for a domain's membership; its parts are its pattern's
 * placeholders in order, each with its domain, and its pattern is the line that states it. A step that holds rules proves the
 * predicate of each rule's outcome, named by the outcome as written, with the library that states the rule. precedes(D, A, B) holds where the order of the domain D puts A
 * before B, as `declare ordered set` declares it, and a line doesn't state it.
 *
 * A contract statement's statement (`StatementAst`) is its relation's name, with `¬` before a negation, and each argument by its
 * term, and its sentence is the relation's phrase for a statement that holds or one that doesn't.
 */
import { DOMAIN_DOMAIN_KEY, DOMAIN_VARIABLE_VALUE } from "../../domains/domains.js";
import { stepForms } from "../domains/step-cases.js";
import type { TRegisteredDomain } from "../../domains/resources.js";
import { itemAt } from "../../domains/item-at.js";
import { constructorName } from "../../domains/constructor-name.js";
import { PREDICATE, type AStepper, type TStepAction } from "../domains/stepper.js";
import { stepMethodName } from "../domains/step-method.js";
import { phraseParts, stepParts, type TPart } from "../domains/phrase.js";
import type { TPredicate } from "../domains/step-discovery.js";
import { argumentTerm, NEGATED_PLACE, NOT_THAT_GWTA, type TRelation, type TStatement } from "../domains/contract.js";
import { phraseMatch, renderStepLine } from "./named-vars.js";
import { EXPR, type TStatementAst } from "../domains/statement-ast.js";
import { astOfValues, astToLine, type THeldStatements, type TPatternOf } from "./statement-ast.js";

/** A part that takes a member of a domain. */
const member = (name: string): TPart => ({ name, domain: DOMAIN_VARIABLE_VALUE, optional: false });
const PRECEDES: TPredicate = { name: PREDICATE.precedes, parts: [{ name: "domain", domain: DOMAIN_DOMAIN_KEY, optional: false }, member("before"), member("after")] };

/** Each step of the steppers, by its stepper's name and its own name. */
export const declaredSteps = (steppers: readonly AStepper[]): TStepAction[] =>
	steppers.flatMap((stepper) => Object.entries(stepper.steps).map(([actionName, step]) => ({ stepperName: constructorName(stepper), actionName, step })));

/** Each form a call of the steppers' steps takes: each step without cases, and each case of a step with cases as the case's step, so a
 *  reader of what a call requires, takes and may change reads each case. */
export const declaredForms = (steppers: readonly AStepper[]): TStepAction[] =>
	declaredSteps(steppers).flatMap((declared) =>
		stepForms(declared.stepperName, declared.actionName, declared.step).map((form) => ({ ...declared, step: form.step, ...(form.case === undefined ? {} : { case: form.case }) })),
	);

/** The method of a step, which names it in the registry. */
const methodOf = ({ stepperName, actionName }: TStepAction): string => stepMethodName(stepperName, actionName);

/** The name of the predicate a step proves: the predicate it declares, or its method. */
export const predicateOf = (declared: TStepAction): string => (declared.step.predicate === undefined ? methodOf(declared) : declared.step.predicate);

/** The predicates a step proves: the outcome of each rule it holds, or its own where it declares a pattern or an exact line. */
function stepPredicates(declared: TStepAction): TPredicate[] {
	const { step } = declared;
	const method = methodOf(declared);
	if (step.rules !== undefined)
		return step
			.rules()
			.map(({ outcome, pattern, library, description }) => ({ name: outcome, parts: phraseParts(pattern), line: outcome, method, waypoint: library, description }));
	const line = step.gwta === undefined ? step.exact : step.gwta;
	return line === undefined ? [] : [{ name: predicateOf(declared), parts: stepParts(step), line, method }];
}

/** The message for steps that declare one predicate: it names the steps and the predicate. */
export const predicateDeclaredTwiceRefusal = (methods: readonly string[], predicate: string): string =>
	`${methods.join(" and ")} each declare the predicate ${predicate}; declare it on one step`;

/** The predicates of the registry: each step's and each rule outcome's, and precedes. Throws where two steps declare one predicate,
 *  such as member_of, and names both. */
export function predicatesOf(steps: readonly TStepAction[]): TPredicate[] {
	const declaring = steps.filter(({ step }) => step.predicate !== undefined);
	for (const [name, both] of Map.groupBy(declaring, predicateOf)) if (both.length > 1) throw new Error(predicateDeclaredTwiceRefusal(both.map(methodOf), name));
	return [...steps.flatMap(stepPredicates), PRECEDES];
}

/** The pattern a step parses its lines by and renders its statements through: a rule's pattern, or the step's own pattern or exact
 *  line. Throws for a step that doesn't state a line, such as a prose step. */
export function patternOfStep({ step, stepperName, actionName }: TStepAction, rule?: { pattern: string }): string {
	const pattern = rule !== undefined ? rule.pattern : step.gwta !== undefined ? step.gwta : step.exact;
	if (pattern === undefined) throw new Error(`${stepMethodName(stepperName, actionName)} doesn't state a line to parse or render. Give the step a pattern.`);
	return pattern;
}

/** The pattern of each predicate a line states, by its name: each rule's outcome with the rule's pattern, and each other step's own. */
export function predicatePatterns(steps: readonly TStepAction[]): Map<string, string> {
	return new Map(
		steps.flatMap((declared): [string, string][] => {
			const { step } = declared;
			if (step.rules !== undefined) return step.rules().map((rule) => [rule.outcome, patternOfStep(declared, rule)]);
			return step.gwta === undefined && step.exact === undefined ? [] : [[predicateOf(declared), patternOfStep(declared)]];
		}),
	);
}

/** Returns the pattern of the step or the waypoint among `steps` that proves a functor. Throws for a functor none of them proves. */
export function provedPattern(steps: readonly TStepAction[]): TPatternOf {
	const patterns = predicatePatterns(steps);
	return (functor) => {
		const pattern = patterns.get(functor);
		if (pattern === undefined) throw new Error(`${functor} isn't a predicate the steps or the waypoints in scope prove. State a statement of a step that holds.`);
		return pattern;
	};
}

type TDomains = Readonly<Record<string, TRegisteredDomain>>;

/** The mark before the functor of a negated statement's term. */
const NEGATION = "¬";
/** A statement's sentence states its arguments as the terms a declaration names them by, so it doesn't read a domain's form. */
const SENTENCE_DOMAINS: TDomains = {};

/** A relation's phrase doesn't take a statement, so a sentence's statement doesn't nest one. */
const unnested: THeldStatements = (_name, line) => {
	throw new Error(`A relation's phrase states \`${line}\` as a statement. Give the relation's places values that aren't statements.`);
};

/** A contract statement as a statement: its relation's name, with `¬` before a negation, and each argument's term by the place of
 *  the relation's phrase it fills. */
export function statementTerm({ relation, args, negated }: TStatement): TStatementAst {
	const places = phraseParts(relation.phrase);
	if (places.length !== args.length) throw new Error(`${relation.name} takes ${places.length} arguments, and the statement gives ${args.length}`);
	return {
		functor: `${negated ? NEGATION : ""}${relation.name}`,
		options: [],
		args: places.map(({ name }, at) => ({ name, expr: { kind: EXPR.term, text: argumentTerm(itemAt(args, at)) } })),
	};
}

/** The sentence a statement renders as: its relation's phrase, inside the `not that` combinator where the statement is negated. */
export function statementSentence(statement: TStatement): string {
	const held = astToLine(statementTerm(statement), () => statement.relation.phrase, SENTENCE_DOMAINS);
	return statement.negated ? renderStepLine(NOT_THAT_GWTA, { [NEGATED_PLACE]: held }, []) : held;
}

/** The statement a sentence states through the first of `relations`' phrases that parses it, read inside the `not that` combinator
 *  where the sentence states a negation, or undefined where each phrase refuses it. */
export function sentenceTerm(relations: Iterable<TRelation>, sentence: string): TStatementAst | undefined {
	const negated = phraseMatch(NOT_THAT_GWTA, sentence)?.values[NEGATED_PLACE];
	const stated = negated === undefined ? sentence : negated.term;
	for (const { name, phrase } of relations) {
		const matched = phraseMatch(phrase, stated);
		const functor = `${negated === undefined ? "" : NEGATION}${name}`;
		if (matched !== undefined) return astOfValues({ functor, values: matched.values, options: matched.options, compares: undefined }, phrase, SENTENCE_DOMAINS, unnested);
	}
	return undefined;
}
