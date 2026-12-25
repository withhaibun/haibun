/**
 * A step's arguments: each parameter resolved from its term and coerced to its domain. A term that doesn't resolve, or a
 * value its domain refuses, is a refusal that names the step, the parameter and the cause.
 */
import type { TFeatureStep } from "../domains/stepper.js";
import type { TWorld } from "../../actuality/domains/world.js";
import { Origin, productData, type TStepArgs, type TStepValue, type TStepValueValue } from "../../domains/protocol.js";
import {
	DOMAIN_BACKGROUND_NAMES,
	DOMAIN_BINDING_VALUE,
	DOMAIN_FIELD_COMPARISON,
	DOMAIN_READ_STATEMENT,
	DOMAIN_STRING,
	DOMAIN_VERIFICATION_TIME,
	STATEMENT_STEPS_DOMAINS,
	STEP_VALUE_DOMAINS,
	domainParts,
	isPrimitiveDomain,
	paramDomainKey,
	registeredDomain,
	takesOneStatement,
} from "../../domains/domains.js";
import type { TRegisteredDomain } from "../../domains/resources.js";
import { lineOfStatementValue, StatementValueSchema } from "../domains/statement-value.js";
import { errorDetail, isRefusal } from "../../domains/util.js";
import { EXPR, whoseComparison } from "../domains/statement-ast.js";
import * as z from "zod";
import { REFUSAL_CAUSE } from "../../domains/refusal.js";
import { fieldRefusal, type TFieldRefusal } from "../../domains/refusal-terms.js";
import { carriedRefusal, parseRefused, refusalError } from "../../transport/domains/rpc-wire.js";
import { BindingValues } from "./binding-values.js";
import { lineOfAction } from "../derivations/predicate-registry.js";
import { dataTerm, literalTerm, statesText } from "../derivations/named-vars.js";
import { joinedLine } from "../derivations/statement-ast.js";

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
	return dataTerm(typeof value === "object" && value !== null && !Array.isArray(value) ? productData(value as Record<string, unknown>) : value, takes);
}

/** Reads the arguments of one step in the world it runs in, as `BindingValues` reads the values its line binds. */
export class StepArguments {
	constructor(
		private readonly world: TWorld,
		private readonly featureStep: TFeatureStep,
	) {}

	/**
	 * A step's arguments, or the refusal of the first parameter that doesn't read. A statement parameter receives the steps its statement
	 * parsed to where it arrived. A parameter whose domain is a union, or `variable-value`, receives the resolved TStepValue: its value, its
	 * domain and its secret flag, since the step selects its behaviour by that domain. Every other parameter receives the coerced value.
	 */
	async read(): Promise<TArgumentsRead> {
		const read = await this.params();
		if ("refused" in read) return read;
		const argument = ({ name, takes, read: value }: TParam): unknown =>
			STATEMENT_STEPS_DOMAINS.includes(takes) ? parsedStatement(this.featureStep, name) : domainParts(takes).length > 1 || STEP_VALUE_DOMAINS.includes(takes) ? value : value.value;
		return { args: Object.fromEntries(read.params.map((param) => [param.name, argument(param)])) };
	}

	/** The input a transport sends for a call: each parameter's coerced value, a statement as its line with each variable it references
	 *  stated as its value, since the receiving host holds none of this process's variables. The receiving host resolves each value again
	 *  against the step's parameter domains, and parses each statement as the call arrives. Throws the refusal of the first parameter that
	 *  doesn't read. */
	async sent(): Promise<TStepArgs> {
		const read = await this.params();
		if ("refused" in read) throw read.invalid === undefined ? new Error(read.refused) : refusalError(read.invalid, read.refused);
		const sent = await Promise.all(
			read.params.map(async ({ name, takes, read: value }): Promise<[string, TStepValueValue]> => {
				const nested = await this.literalStatements(name, takes);
				if (nested !== undefined) return [name, nested];
				return [name, takesOneStatement(takes) ? lineOfStatementValue(StatementValueSchema.parse(value.value)) : value.value];
			}),
		);
		return Object.fromEntries(sent);
	}

	/** Whether the step reads a value that its line doesn't state, such as a variable's. A step that proves its statements as steps of their own reads its own terms alone, and
	 *  any other step reads the terms of its statements too, at any depth, since it states or sends them, apart from a statement it keeps as a read of another time, which states
	 *  each term by its name. */
	readsNames(provesStatements: boolean): boolean {
		if (this.terms().some(([, stated]) => this.namesValue(stated))) return true;
		if (provesStatements) return false;
		const kept = new Set(this.terms().flatMap(([name, { domain }]) => (paramDomainKey(domain) === DOMAIN_READ_STATEMENT ? [name] : [])));
		return [...this.featureStep.statements].some(([name, steps]) => !kept.has(name) && steps.some((step) => new StepArguments(this.world, step).readsNames(false)));
	}

	/** Whether a term names what holds its value, such as a variable, and doesn't state the value itself. */
	private namesValue({ term, domain, origin, value }: TStepValue): boolean {
		if (value !== undefined) return false;
		const takes = paramDomainKey(domain);
		if (takes === DOMAIN_FIELD_COMPARISON) return whoseComparison(term)?.value.kind === EXPR.term;
		const reads = this.world.domains[takes];
		return (origin !== Origin.quoted && reads?.written !== true) || !statesText(term, reads);
	}

	/** Each parameter's name and the term it is stated by. */
	private terms(): [string, TStepValue][] {
		const { stepValuesMap } = this.featureStep.action;
		return stepValuesMap === undefined ? [] : Object.entries(stepValuesMap);
	}

	private labelOf(param: string): string {
		return paramStepLabel(this.featureStep.action.stepperName, this.featureStep.action.actionName, param);
	}

	/** Resolves each parameter of a step and coerces it to the parameter's domain. A line's terms are resolved here, and a
	 *  transport's call supplies values that are already coerced. */
	private async params(): Promise<TParamsRead> {
		const params: TParam[] = [];
		for (const [name, actionVal] of this.terms()) {
			const inStep = this.labelOf(name);
			const resolved = await this.resolvedOf(inStep, name, actionVal);
			if ("refused" in resolved) return resolved;
			if (resolved.value === undefined) {
				const reason = (await this.world.shared.namesAMissingField(actionVal.term)) ? await this.world.shared.unsetReason(actionVal.term) : namesNothingRefusal(actionVal.term);
				return { refused: unresolvedArgumentRefusal(inStep, reason) };
			}
			const takes = paramDomainKey(actionVal.domain);
			const coerced = this.inDomain(inStep, name, takes, resolved);
			if ("refused" in coerced) return coerced;
			params.push({ name, takes, read: { ...resolved, value: coerced.value } });
		}
		return { params };
	}

	/** Resolves a term's value, or states why it doesn't resolve, with the field and the issue where a domain's schema refused it. A binding's value is read by the form its line
	 *  states it in. */
	private async resolvedOf(inStep: string, name: string, actionVal: TStepValue): Promise<TStepValue | TParamRefused> {
		const binds = paramDomainKey(actionVal.domain) === DOMAIN_BINDING_VALUE;
		if (actionVal.value !== undefined && !binds) return actionVal;
		try {
			if (!binds) return await this.world.shared.resolveVariable(actionVal, this.featureStep, { secure: true });
			const bound = await new BindingValues(this.world, this.featureStep).of(actionVal);
			return isRefusal(bound) ? { refused: termRefusal(inStep, actionVal.term, bound.refused) } : bound;
		} catch (e) {
			return { refused: termRefusal(inStep, actionVal.term, errorDetail(e)), ...invalidOf(name, e) };
		}
	}

	/**
	 * Coerces a resolved value to a parameter's domain. A value whose domain is the parameter's domain, or a member of its
	 * union, passes unchanged, as does any value for a parameter whose domain states `takesAny`: a `string` doesn't name a domain of a value, the step
	 * graph's baseline records each such parameter, and a waypoint's argument is the value of the variable an unquoted name
	 * references, of whatever domain, which the waypoint's statements read in theirs. The parameter domain's schema coerces a
	 * primitive value, and a record reference domain reads the record that the value names. Any other value is refused,
	 * naming both domains.
	 */
	private inDomain(inStep: string, name: string, takes: string, resolved: TStepValue): { value: unknown } | TParamRefused {
		const holds = resolved.domain;
		const parts = domainParts(takes);
		if (holds === takes || parts.includes(holds) || parts.some((part) => this.world.domains[part]?.takesAny === true)) return { value: resolved.value };
		const domain = registeredDomain(this.world.domains, takes, inStep);
		if (!isPrimitiveDomain(holds) && domain.topology?.ranges?.id !== holds) return { refused: domainMismatchRefusal(inStep, takes, resolved.term, holds) };
		try {
			return { value: domain.coerce({ ...resolved, domain: takes }) };
		} catch (e) {
			return { refused: `${inStep} takes ${takes}, and refuses ${resolved.term}: ${errorDetail(e)}`, ...invalidOf(name, e) };
		}
	}

	/** A term of a statement a host runs, with the variable it references replaced by its value as a literal. A term that isn't a reference,
	 *  or that a variable at the host binds, such as a quantifier's member, stays as written, since the host resolves it. The host reads the
	 *  term by the domain `reads`: the term's own, or the one whose term holds it. */
	private async literalTermOf(inStep: string, name: string, stated: TStepValue, reads = paramDomainKey(stated.domain)): Promise<string> {
		const takes = paramDomainKey(stated.domain);
		if (takes === DOMAIN_FIELD_COMPARISON) return this.literalComparison(inStep, name, stated);
		const asWritten = stated.origin === Origin.quoted ? literalTerm(stated.term, takes) : stated.term;
		if ((stated.origin === Origin.quoted && !stated.term.includes("{")) || this.world.domains[takes]?.written === true) return asWritten;
		const resolved = await this.resolvedOf(inStep, name, stated);
		// The host that runs the statement verifies it, so it reads the time of verification itself.
		if ("refused" in resolved || resolved.value === undefined || resolved.value === stated.term || resolved.domain === DOMAIN_VERIFICATION_TIME) return asWritten;
		return literalOf(name, resolved.value, takes, this.world.domains[reads]);
	}

	/** A comparison `whose` states, with the variable it compares by replaced by its value, and its phrase as written. */
	private async literalComparison(inStep: string, name: string, stated: TStepValue): Promise<string> {
		const compared = whoseComparison(stated.term);
		if (compared?.value.kind !== EXPR.term) return stated.term;
		const phrase = stated.term.trim().slice(0, -compared.value.text.length);
		const value = { term: compared.value.text, domain: DOMAIN_STRING, origin: Origin.defined };
		return `${phrase}${await this.literalTermOf(inStep, name, value, DOMAIN_FIELD_COMPARISON)}`;
	}

	/** The line of a step of a statement a host runs, where the launcher states each variable it holds as the value it holds, as the host
	 *  doesn't hold the launcher's variables. Each statement the step holds is stated the same way, at any depth, and a background as its name. */
	private async literalLine(): Promise<string> {
		const { action } = this.featureStep;
		const terms = await Promise.all(
			this.terms().map(async ([name, stated]): Promise<[string, string]> => {
				const nested = await this.literalStatements(name, paramDomainKey(stated.domain));
				return [name, nested === undefined ? await this.literalTermOf(this.labelOf(name), name, stated) : nested];
			}),
		);
		return lineOfAction(action, Object.fromEntries(terms));
	}

	/** The term of the parameter `name`, of the domain `takes`, that states the statement, or the statements a connective joins, that it holds, each line stated by its values. Undefined where the
	 *  parameter doesn't hold a statement, or names backgrounds. */
	private async literalStatements(name: string, takes: string): Promise<string | undefined> {
		const steps = this.featureStep.statements.get(name);
		if (steps === undefined || takes === DOMAIN_BACKGROUND_NAMES) return undefined;
		const lines = await Promise.all(steps.map((step) => new StepArguments(this.world, step).literalLine()));
		return joinedLine(lines, takes);
	}
}
