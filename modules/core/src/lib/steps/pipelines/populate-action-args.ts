/**
 * A step's arguments: each parameter resolved from its term and coerced to its domain. A term that doesn't resolve, or a
 * value its domain refuses, is a refusal that names the step, the parameter and the cause.
 */
import { statedOptions, type TFeatureStep } from "../domains/stepper.js";
import type { TWorld } from "../../actuality/domains/world.js";
import { casedAction, undeclaredCase } from "../domains/step-cases.js";
import { Origin, productData, type TStepArgs, type TStepValue, type TStepValueValue } from "../../domains/protocol.js";
import {
	DOMAIN_BACKGROUND_NAMES,
	DOMAIN_FIELD_COMPARISON,
	DOMAIN_STATEMENT,
	DOMAIN_STRING,
	DOMAIN_VALUE_TERM,
	STATEMENT_STEPS_DOMAINS,
	STEP_VALUE_DOMAINS,
	domainParts,
	isPrimitiveDomain,
	paramDomainKey,
	registeredDomain,
} from "../../domains/domains.js";
import type { TRegisteredDomain } from "../../domains/resources.js";
import { lineOfStatementValue, StatementValueSchema } from "../domains/statement-value.js";
import { errorDetail, isRefusal } from "../../domains/util.js";
import { EXPR, valueTerm, whoseComparison } from "../domains/statement-ast.js";
import * as z from "zod";
import { REFUSAL_CAUSE } from "../../domains/refusal.js";
import { fieldRefusal, type TFieldRefusal } from "../../domains/refusal-terms.js";
import { carriedRefusal, parseRefused, refusalError } from "../../transport/domains/rpc-wire.js";
import { valueOfTerm } from "./value-terms.js";
import { patternOfStep } from "../derivations/predicate-registry.js";
import { literalTerm, renderStepLine, statesText } from "../derivations/named-vars.js";
import { STATEMENT_SEPARATOR, statementListTerm } from "../derivations/statement-ast.js";

/** One parameter read: its name, the domain it takes, and its resolved value coerced to that domain. */
type TParam = { name: string; takes: string; read: TStepValue };
/** What a read of a step's parameters returns: each parameter, or the refusal of the first that doesn't read. */
type TParamsRead = { params: TParam[] } | TParamRefused;
/** The refusal of a parameter that doesn't read: its text, and, where its domain's schema or its domain's coercion refused the value, the
 *  cause, which states the field and the issue, with its remedy. */
type TParamRefused = { refused: string; invalid?: TFieldRefusal };
/** What a read of a step's arguments returns: the arguments, or the refusal of the first parameter that doesn't read. */
type TArgumentsRead = { args: TStepArgs } | TParamRefused;

/** The label of a parameter in a message: the step, and the `{param}` a term is read for. */
export const paramStepLabel = (stepperName: string, actionName: string, param: string): string => `step ${stepperName}.${actionName}: {${param}}`;

/** The refusal of a term a step's parameter reads, with the detail of why the term is refused. */
export const termRefusal = (inStep: string, term: string, detail: string): string => `${inStep} refuses ${term}: ${detail}`;

/** The refusal of a parameter that `takes` a domain, where the term holds another domain, `holds`. */
export const domainMismatchRefusal = (inStep: string, takes: string, term: string, holds: string): string => `${inStep} takes ${takes}, and ${term} holds ${holds}`;

/** The cause and the remedy of a value a domain refused: those its coercion's refusal carries, or, where its schema refused the value,
 *  those of the field its first issue is at, under the parameter. */
function invalidOf(name: string, e: unknown): { invalid?: TFieldRefusal } {
	const { refused, remedy } = carriedRefusal(e instanceof z.ZodError ? parseRefused(e, [name]) : e);
	return refused?.cause === REFUSAL_CAUSE.invalid && remedy !== undefined ? { invalid: { refused, remedy } } : {};
}

/** Resolves a term's value, or states why it doesn't resolve, with the field and the issue where a domain's schema refused it. An unquoted value of a value term's domain that states a value term is
 *  the value the term computes. */
async function resolvedOf(inStep: string, name: string, actionVal: TStepValue, featureStep: TFeatureStep, world: TWorld): Promise<TStepValue | TParamRefused> {
	if (actionVal.value !== undefined) return actionVal;
	const computes = paramDomainKey(actionVal.domain) === DOMAIN_VALUE_TERM && actionVal.origin === Origin.defined ? valueTerm(actionVal.term) : undefined;
	try {
		if (computes !== undefined) {
			const computed = await valueOfTerm(computes, actionVal.term, { world, featureStep });
			return isRefusal(computed) ? { refused: termRefusal(inStep, actionVal.term, computed.refused) } : computed;
		}
		return await world.shared.resolveVariable(actionVal, featureStep, { secure: true });
	} catch (e) {
		return { refused: termRefusal(inStep, actionVal.term, errorDetail(e)), ...invalidOf(name, e) };
	}
}

/** Resolves each parameter of a step and coerces it to the parameter's domain. A line's terms are resolved here, and a
 *  transport's call supplies values that are already coerced. */
async function readParams(featureStep: TFeatureStep, world: TWorld): Promise<TParamsRead> {
	const { stepperName, actionName, stepValuesMap } = featureStep.action;
	const entries = stepValuesMap === undefined ? [] : Object.entries(stepValuesMap);
	const params: TParam[] = [];
	for (const [name, actionVal] of entries) {
		const inStep = paramStepLabel(stepperName, actionName, name);
		const resolved = await resolvedOf(inStep, name, actionVal, featureStep, world);
		if ("refused" in resolved) return resolved;
		if (resolved.value === undefined) {
			const reason = (await world.shared.namesAMissingField(actionVal.term)) ? await world.shared.unsetReason(actionVal.term) : namesNothingRefusal(actionVal.term);
			return { refused: unresolvedArgumentRefusal(inStep, reason) };
		}
		const takes = paramDomainKey(actionVal.domain);
		const coerced = readInDomain(inStep, name, takes, resolved, world);
		if ("refused" in coerced) return coerced;
		params.push({ name, takes, read: { ...resolved, value: coerced.value } });
	}
	return { params };
}

/** The steps the statement of `featureStep`'s parameter `name` parsed to where it arrived. Throws where the step doesn't hold them: a
 *  line's statements are parsed as its feature loads, and a call's, a record's and a typed command's as they arrive. */
export function parsedStatement(featureStep: TFeatureStep, name: string): TFeatureStep[] {
	const steps = featureStep.statements.get(name);
	if (steps === undefined)
		throw new Error(
			`\`${featureStep.in}\` holds a statement in {${name}} that wasn't parsed where it arrived; build a call that states one with validatedFeatureStep, which parses it as the call arrives`,
		);
	return [...steps];
}

/**
 * A step's arguments, or the refusal of the first parameter that doesn't read. A statement parameter receives the steps its statement
 * parsed to where it arrived. A parameter whose domain is a union, or `variable-value`, receives the resolved TStepValue: its value, its
 * domain and its secret flag, since the step selects its behaviour by that domain. Every other parameter receives the coerced value.
 */
export async function argumentsOf(featureStep: TFeatureStep, world: TWorld): Promise<TArgumentsRead> {
	const read = await readParams(featureStep, world);
	if ("refused" in read) return read;
	const argument = ({ name, takes, read: value }: TParam): unknown =>
		STATEMENT_STEPS_DOMAINS.includes(takes) ? parsedStatement(featureStep, name) : domainParts(takes).length > 1 || STEP_VALUE_DOMAINS.includes(takes) ? value : value.value;
	return { args: Object.fromEntries(read.params.map((param) => [param.name, argument(param)])) };
}

/**
 * Returns the step a call of a step with cases runs: the call as the call of the case its parameter states (`casedAction`), where the line
 * states the case by a variable, since a line that states it literally resolved to its case. Returns the call as it is where its step doesn't declare cases, and a
 * refusal where the parameter doesn't read or states a case the step doesn't declare. Its dispatch reads the case before the gate,
 * so the gate, the contract's checks and the call's records read the case's step.
 */
export async function casedStep(featureStep: TFeatureStep, world: TWorld): Promise<TFeatureStep | { refused: string }> {
	const { action } = featureStep;
	const { cases } = action.step;
	if (cases === undefined || action.case !== undefined) return featureStep;
	const inStep = paramStepLabel(action.stepperName, action.actionName, cases.by);
	const stated = action.stepValuesMap?.[cases.by];
	if (stated === undefined) return { refused: `${inStep}: the call doesn't state its case` };
	const resolved = await resolvedOf(inStep, cases.by, stated, featureStep, world);
	if ("refused" in resolved) return { refused: resolved.refused };
	const cased = typeof resolved.value === "string" ? casedAction(action, resolved.value) : undefined;
	return cased === undefined ? { refused: undeclaredCase(action, stated.term) } : { ...featureStep, action: cased };
}

/** The refusal of a term that names neither a variable nor an environment variable. */
export const namesNothingRefusal = (term: string): string => `${term} doesn't name a variable or an environment variable`;

/** The refusal of the argument `inStep` whose term has no value, with the reason it has none, and the quote that passes it as a literal. */
export const unresolvedArgumentRefusal = (inStep: string, reason: string): string => `${inStep}: ${reason}. Quote it to pass it as a literal.`;

/** The issue of a value whose line would state another value than it. */
export const MISSTATED = "misstated";

/** A value as a line states it literally: a structured value as the JSON of its own data, as an interpolation fills it. Throws the refusal of the parameter `name`
 *  where its value is a text that no line states for the domain `reads`, such as a name in braces, which the host would read as a variable of its own. */
function literalOf(name: string, value: unknown, takes: string, reads: TRegisteredDomain | undefined): string {
	if (typeof value === "string" && !statesText(value, reads)) throw refusalError(fieldRefusal(name, MISSTATED));
	return literalTerm(typeof value === "object" && value !== null && !Array.isArray(value) ? productData(value as Record<string, unknown>) : value, takes);
}

/** A term of a statement a host runs, with the variable it references replaced by its value as a literal. A term that isn't a reference,
 *  or that a variable at the host binds, such as a quantifier's member, stays as written, since the host resolves it. The host reads the
 *  term by the domain `reads`: the term's own, or the one whose term holds it. */
async function literalTermOf(inStep: string, name: string, stated: TStepValue, featureStep: TFeatureStep, world: TWorld, reads = paramDomainKey(stated.domain)): Promise<string> {
	const takes = paramDomainKey(stated.domain);
	if (takes === DOMAIN_FIELD_COMPARISON) return literalComparison(inStep, name, stated, featureStep, world);
	const asWritten = stated.origin === Origin.quoted ? literalTerm(stated.term, takes) : stated.term;
	if ((stated.origin === Origin.quoted && !stated.term.includes("{")) || world.domains[takes]?.written === true) return asWritten;
	const resolved = await resolvedOf(inStep, name, stated, featureStep, world);
	if ("refused" in resolved || resolved.value === undefined || resolved.value === stated.term) return asWritten;
	return literalOf(name, resolved.value, takes, world.domains[reads]);
}

/** A comparison `whose` states, with the variable it compares by replaced by its value, and its phrase as written. */
async function literalComparison(inStep: string, name: string, stated: TStepValue, featureStep: TFeatureStep, world: TWorld): Promise<string> {
	const compared = whoseComparison(stated.term);
	if (compared?.value.kind !== EXPR.term) return stated.term;
	const phrase = stated.term.trim().slice(0, -compared.value.text.length);
	const value = { term: compared.value.text, domain: DOMAIN_STRING, origin: Origin.defined };
	return `${phrase}${await literalTermOf(inStep, name, value, featureStep, world, DOMAIN_FIELD_COMPARISON)}`;
}

/** The line of a step of a statement a host runs, where the launcher states each variable it holds as the value it holds, as the host
 *  doesn't hold the launcher's variables. Each statement the step holds is stated the same way, at any depth, and a background as its name. */
async function literalLine(featureStep: TFeatureStep, world: TWorld): Promise<string> {
	const { action, statements } = featureStep;
	const { stepperName, actionName, stepValuesMap } = action;
	const terms = await Promise.all(
		Object.entries(stepValuesMap === undefined ? {} : stepValuesMap).map(async ([name, stated]): Promise<[string, string]> => {
			const nested = await literalStatements(statements.get(name), paramDomainKey(stated.domain), world);
			return [name, nested === undefined ? await literalTermOf(`step ${stepperName}.${actionName}: {${name}}`, name, stated, featureStep, world) : nested];
		}),
	);
	return renderStepLine(patternOfStep(action, action.step.rule), Object.fromEntries(terms), statedOptions(action));
}

/** The term of a parameter of the domain `takes` that states the statement, or the list of them, that `steps` holds, each line stated by its values. Undefined where the
 *  parameter doesn't hold a statement, or names backgrounds. */
async function literalStatements(steps: readonly TFeatureStep[] | undefined, takes: string, world: TWorld): Promise<string | undefined> {
	if (steps === undefined || takes === DOMAIN_BACKGROUND_NAMES) return undefined;
	const lines = await Promise.all(steps.map((step) => literalLine(step, world)));
	return world.domains[takes]?.statements === true ? statementListTerm(lines) : lines.join(STATEMENT_SEPARATOR);
}

/** The input a transport sends for a call: each parameter's coerced value, a statement as its line with each variable it references
 *  stated as its value, since the receiving host holds none of this process's variables. The receiving host resolves each value again
 *  against the step's parameter domains, and parses each statement as the call arrives. Throws the refusal of the first parameter that
 *  doesn't read. */
export async function callInput(featureStep: TFeatureStep, world: TWorld): Promise<TStepArgs> {
	const read = await readParams(featureStep, world);
	if ("refused" in read) throw read.invalid === undefined ? new Error(read.refused) : refusalError(read.invalid, read.refused);
	const sent = await Promise.all(
		read.params.map(async ({ name, takes, read: value }): Promise<[string, TStepValueValue]> => {
			const nested = await literalStatements(featureStep.statements.get(name), takes, world);
			if (nested !== undefined) return [name, nested];
			return [name, takes === DOMAIN_STATEMENT ? lineOfStatementValue(StatementValueSchema.parse(value.value)) : value.value];
		}),
	);
	return Object.fromEntries(sent);
}

/**
 * Coerces a resolved value to a parameter's domain. A value whose domain is the parameter's domain, or a member of its
 * union, passes unchanged, as does any value for a parameter whose domain states `takesAny`: a `string` doesn't name a domain of a value, the step
 * graph's baseline records each such parameter, and a waypoint's argument is the value of the variable an unquoted name
 * references, of whatever domain, which the waypoint's statements read in theirs. The parameter domain's schema coerces a
 * primitive value, and a record reference domain reads the record that the value names. Any other value is refused,
 * naming both domains.
 */
function readInDomain(inStep: string, name: string, takes: string, resolved: TStepValue, world: TWorld): { value: unknown } | TParamRefused {
	const holds = resolved.domain;
	const parts = domainParts(takes);
	if (holds === takes || parts.includes(holds) || parts.some((part) => world.domains[part]?.takesAny === true)) return { value: resolved.value };
	const domain = registeredDomain(world.domains, takes, inStep);
	if (!isPrimitiveDomain(holds) && domain.topology?.ranges?.id !== holds) return { refused: domainMismatchRefusal(inStep, takes, resolved.term, holds) };
	try {
		return { value: domain.coerce({ ...resolved, domain: takes }) };
	} catch (e) {
		return { refused: `${inStep} takes ${takes}, and refuses ${resolved.term}: ${errorDetail(e)}`, ...invalidOf(name, e) };
	}
}
