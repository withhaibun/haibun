/**
 * A step's arguments: each parameter resolved from its term and coerced to its domain. A term that doesn't resolve, or a
 * value its domain refuses, is a refusal that names the step, the parameter and the cause.
 */
import { coercionSite, type AStepper, type TFeatureStep } from "../domains/stepper.js";
import type { TWorld } from "../../actuality/domains/world.js";
import { Origin, type TStepArgs, type TStepValue } from "../../domains/protocol.js";
import { DOMAIN_VALUE_TERM, STEP_VALUE_DOMAINS, domainParts, isPrimitiveDomain, paramDomainKey, registeredDomain } from "../../domains/domains.js";
import { errorDetail, isRefusal } from "../../domains/util.js";
import { valueTerm } from "../domains/statement-ast.js";
import * as z from "zod";
import { REFUSAL_CAUSE, type TRefusalCause } from "../../domains/refusal.js";
import { carriedRefusal, REMEDY, type TRemedy } from "../../transport/domains/rpc-wire.js";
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

/** The cause and the remedy of a value a domain refused: those its coercion's refusal carries, where it states the value's field and its
 *  issue, or, where its schema refused the value, the field its first issue is at, under the parameter, and the issue's code, with
 *  the remedy that edits the field. */
function invalidOf(name: string, e: unknown): { invalid?: TInvalid } {
	const { refused, remedy } = carriedRefusal(e);
	if (refused?.cause === REFUSAL_CAUSE.invalid && remedy !== undefined) return { invalid: { cause: refused, remedy } };
	const [issue] = e instanceof z.ZodError ? e.issues : [];
	if (issue === undefined) return {};
	const field = [name, ...issue.path.map(String)].join(".");
	return { invalid: { cause: { cause: REFUSAL_CAUSE.invalid, field, issue: issue.code }, remedy: { do: REMEDY.edit, field } } };
}

/** Resolves a term's value, or states why it doesn't resolve, with the field and the issue where a domain's schema refused it. An unquoted value of a value term's domain that states a value term is
 *  the value the term computes. */
async function resolvedOf(
	inStep: string,
	name: string,
	actionVal: TStepValue,
	featureStep: TFeatureStep,
	world: TWorld,
	steppers: AStepper[],
): Promise<TStepValue | TParamRefused> {
	if (actionVal.value !== undefined) return actionVal;
	const computes = paramDomainKey(actionVal.domain) === DOMAIN_VALUE_TERM && actionVal.origin === Origin.defined ? valueTerm(actionVal.term) : undefined;
	if (computes !== undefined) {
		const computed = await valueOfTerm(computes, actionVal.term, { world, featureStep, steppers });
		return isRefusal(computed) ? { refused: `${inStep} refuses ${actionVal.term}: ${computed.refused}` } : computed;
	}
	try {
		return await world.shared.resolveVariable(actionVal, featureStep, steppers, { secure: true });
	} catch (e) {
		return { refused: `${inStep} refuses ${actionVal.term}: ${errorDetail(e)}`, ...invalidOf(name, e) };
	}
}

/** Resolves each parameter of a step and coerces it to the parameter's domain. A line's terms are resolved here, and a
 *  transport's call supplies values that are already coerced. */
async function readParams(featureStep: TFeatureStep, world: TWorld, steppers: AStepper[]): Promise<TParamsRead> {
	const { stepperName, actionName, stepValuesMap } = featureStep.action;
	const entries = stepValuesMap === undefined ? [] : Object.entries(stepValuesMap);
	const params: TParam[] = [];
	for (const [name, actionVal] of entries) {
		const inStep = `step ${stepperName}.${actionName}: {${name}}`;
		const resolved = await resolvedOf(inStep, name, actionVal, featureStep, world, steppers);
		if ("refused" in resolved) return resolved;
		if (resolved.value === undefined) {
			const reason = (await world.shared.namesAMissingField(actionVal.term))
				? await world.shared.unsetReason(actionVal.term)
				: `${actionVal.term} doesn't name a variable or an environment variable`;
			return { refused: `${inStep}: ${reason}. Quote it to pass it as a literal.` };
		}
		const takes = paramDomainKey(actionVal.domain);
		const coerced = readInDomain(inStep, name, takes, resolved, world, featureStep, steppers);
		if ("refused" in coerced) return coerced;
		params.push({ name, takes, read: { ...resolved, value: coerced.value } });
	}
	return { params };
}

/**
 * A step's arguments, or the refusal of the first parameter that doesn't read. A parameter whose domain is a union, or
 * `variable-value`, receives the resolved TStepValue: its value, its domain and its secret flag, since the step selects its
 * behaviour by that domain. Every other parameter receives the coerced value.
 */
export async function argumentsOf(featureStep: TFeatureStep, world: TWorld, steppers: AStepper[]): Promise<TArgumentsRead> {
	const read = await readParams(featureStep, world, steppers);
	if ("refused" in read) return read;
	return {
		args: Object.fromEntries(read.params.map(({ name, takes, read: value }) => [name, domainParts(takes).length > 1 || STEP_VALUE_DOMAINS.includes(takes) ? value : value.value])),
	};
}

/** A step's arguments. Throws the refusal of the first parameter that doesn't read. */
export async function populateActionArgs(featureStep: TFeatureStep, world: TWorld, steppers: AStepper[]): Promise<TStepArgs> {
	const read = await argumentsOf(featureStep, world, steppers);
	if ("refused" in read) throw new Error(read.refused);
	return read.args;
}

/** The input a transport sends for a call: each parameter's coerced value. The receiving host resolves each value again
 *  against the step's parameter domains. Throws the refusal of the first parameter that doesn't read. */
export async function callInput(featureStep: TFeatureStep, world: TWorld, steppers: AStepper[]): Promise<TStepArgs> {
	const read = await readParams(featureStep, world, steppers);
	if ("refused" in read) throw new Error(read.refused);
	return Object.fromEntries(read.params.map(({ name, read: value }) => [name, value.value]));
}

/**
 * Coerces a resolved value to a parameter's domain. A value whose domain is the parameter's domain, or a member of its
 * union, passes unchanged, as does any value for a parameter whose domain states `takesAny`: a `string` doesn't name a domain of a value, the step
 * graph's baseline records each such parameter, and a waypoint's argument is the value of the variable an unquoted name
 * references, of whatever domain, which the waypoint's statements read in theirs. The parameter domain's schema coerces a
 * primitive value, and a record reference domain reads the record that the value names. Any other value is refused,
 * naming both domains.
 */
function readInDomain(
	inStep: string,
	name: string,
	takes: string,
	resolved: TStepValue,
	world: TWorld,
	featureStep: TFeatureStep,
	steppers: AStepper[],
): { value: unknown } | TParamRefused {
	const holds = resolved.domain;
	const parts = domainParts(takes);
	if (holds === takes || parts.includes(holds) || parts.some((part) => world.domains[part]?.takesAny === true)) return { value: resolved.value };
	const domain = registeredDomain(world.domains, takes, inStep);
	if (!isPrimitiveDomain(holds) && domain.topology?.ranges?.id !== holds) return { refused: `${inStep} takes ${takes}, and ${resolved.term} holds ${holds}` };
	try {
		return { value: domain.coerce({ ...resolved, domain: takes }, coercionSite(featureStep, steppers)) };
	} catch (e) {
		return { refused: `${inStep} takes ${takes}, and refuses ${resolved.term}: ${errorDetail(e)}`, ...invalidOf(name, e) };
	}
}
