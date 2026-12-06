/**
 * A step's arguments: each parameter resolved from its term and coerced to its domain. A term that doesn't resolve, or a
 * value its domain refuses, is a refusal that names the step, the parameter and the cause.
 */
import type { TFeatureStep } from "../domains/stepper.js";
import type { TWorld } from "../../actuality/domains/world.js";
import { Origin, type TStepArgs, type TStepValue } from "../../domains/protocol.js";
import {
	DOMAIN_STATEMENT,
	DOMAIN_VALUE_TERM,
	STATEMENT_STEPS_DOMAINS,
	STEP_VALUE_DOMAINS,
	domainParts,
	isPrimitiveDomain,
	paramDomainKey,
	registeredDomain,
} from "../../domains/domains.js";
import { lineOfStatementValue, StatementValueSchema } from "../domains/statement-value.js";
import { errorDetail, isRefusal } from "../../domains/util.js";
import { valueTerm } from "../domains/statement-ast.js";
import * as z from "zod";
import { REFUSAL_CAUSE, type TRefusalCause } from "../../domains/refusal.js";
import { carriedRefusal, parseRefused, type TRemedy } from "../../transport/domains/rpc-wire.js";
import { valueOfTerm } from "./value-terms.js";

/** One parameter read: its name, the domain it takes, and its resolved value coerced to that domain. */
type TParam = { name: string; takes: string; read: TStepValue };
/** What a read of a step's parameters returns: each parameter, or the refusal of the first that doesn't read. */
type TParamsRead = { params: TParam[] } | TParamRefused;
/** The refusal of a parameter that doesn't read: its text, and, where its domain's schema or its domain's coercion refused the value, the
 *  cause, which states the field and the issue, with its remedy. */
type TParamRefused = { refused: string; invalid?: TInvalid };
type TInvalidCause = Extract<TRefusalCause, { cause: typeof REFUSAL_CAUSE.invalid }>;
type TInvalid = { cause: TInvalidCause; remedy: TRemedy };
/** What a read of a step's arguments returns: the arguments, or the refusal of the first parameter that doesn't read. */
type TArgumentsRead = { args: TStepArgs } | TParamRefused;

/** The cause and the remedy of a value a domain refused: those its coercion's refusal carries, or, where its schema refused the value,
 *  those of the field its first issue is at, under the parameter. */
function invalidOf(name: string, e: unknown): { invalid?: TInvalid } {
	const { refused, remedy } = carriedRefusal(e instanceof z.ZodError ? parseRefused(e, [name]) : e);
	return refused?.cause === REFUSAL_CAUSE.invalid && remedy !== undefined ? { invalid: { cause: refused, remedy } } : {};
}

/** Resolves a term's value, or states why it doesn't resolve, with the field and the issue where a domain's schema refused it. An unquoted value of a value term's domain that states a value term is
 *  the value the term computes. */
async function resolvedOf(inStep: string, name: string, actionVal: TStepValue, featureStep: TFeatureStep, world: TWorld): Promise<TStepValue | TParamRefused> {
	if (actionVal.value !== undefined) return actionVal;
	const computes = paramDomainKey(actionVal.domain) === DOMAIN_VALUE_TERM && actionVal.origin === Origin.defined ? valueTerm(actionVal.term) : undefined;
	if (computes !== undefined) {
		const computed = await valueOfTerm(computes, actionVal.term, { world, featureStep });
		return isRefusal(computed) ? { refused: `${inStep} refuses ${actionVal.term}: ${computed.refused}` } : computed;
	}
	try {
		return await world.shared.resolveVariable(actionVal, featureStep, { secure: true });
	} catch (e) {
		return { refused: `${inStep} refuses ${actionVal.term}: ${errorDetail(e)}`, ...invalidOf(name, e) };
	}
}

/** Resolves each parameter of a step and coerces it to the parameter's domain. A line's terms are resolved here, and a
 *  transport's call supplies values that are already coerced. */
async function readParams(featureStep: TFeatureStep, world: TWorld): Promise<TParamsRead> {
	const { stepperName, actionName, stepValuesMap } = featureStep.action;
	const entries = stepValuesMap === undefined ? [] : Object.entries(stepValuesMap);
	const params: TParam[] = [];
	for (const [name, actionVal] of entries) {
		const inStep = `step ${stepperName}.${actionName}: {${name}}`;
		const resolved = await resolvedOf(inStep, name, actionVal, featureStep, world);
		if ("refused" in resolved) return resolved;
		if (resolved.value === undefined) {
			const reason = (await world.shared.namesAMissingField(actionVal.term))
				? await world.shared.unsetReason(actionVal.term)
				: `${actionVal.term} doesn't name a variable or an environment variable`;
			return { refused: `${inStep}: ${reason}. Quote it to pass it as a literal.` };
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
		throw new Error(`\`${featureStep.in}\` holds a statement in {${name}} that wasn't parsed where it arrived; parse a call's statements with callStatements as the call arrives`);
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

/** A step's arguments. Throws the refusal of the first parameter that doesn't read. */
export async function populateActionArgs(featureStep: TFeatureStep, world: TWorld): Promise<TStepArgs> {
	const read = await argumentsOf(featureStep, world);
	if ("refused" in read) throw new Error(read.refused);
	return read.args;
}

/** The input a transport sends for a call: each parameter's coerced value, a statement as its line. The receiving host resolves each
 *  value again against the step's parameter domains, and parses each statement as the call arrives. Throws the refusal of the first
 *  parameter that doesn't read. */
export async function callInput(featureStep: TFeatureStep, world: TWorld): Promise<TStepArgs> {
	const read = await readParams(featureStep, world);
	if ("refused" in read) throw new Error(read.refused);
	return Object.fromEntries(
		read.params.map(({ name, takes, read: value }) => [name, takes === DOMAIN_STATEMENT ? lineOfStatementValue(StatementValueSchema.parse(value.value)) : value.value]),
	);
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
	if (!isPrimitiveDomain(holds) && domain.topology?.ranges?.id !== holds) return { refused: `${inStep} takes ${takes}, and ${resolved.term} holds ${holds}` };
	try {
		return { value: domain.coerce({ ...resolved, domain: takes }) };
	} catch (e) {
		return { refused: `${inStep} takes ${takes}, and refuses ${resolved.term}: ${errorDetail(e)}`, ...invalidOf(name, e) };
	}
}
