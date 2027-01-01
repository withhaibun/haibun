/**
 * A step's arguments: each parameter resolved from its term and coerced to its domain. A term that doesn't resolve, or a
 * value its domain refuses, is a refusal that names the step, the parameter and the cause.
 */
import { READING, type TFeatureStep, type TReading } from "../domains/stepper.js";
import type { TWorld } from "../../actuality/domains/world.js";
import { Origin, productData, type TStepArgs, type TStepValue, type TStepValueValue } from "../../domains/protocol.js";
import {
	DOMAIN_BACKGROUND_NAMES,
	DOMAIN_BINDING_NAME,
	DOMAIN_BINDING_VALUE,
	DOMAIN_FIELD_COMPARISON,
	DOMAIN_MEMBER_NAME,
	DOMAIN_FILE_TREE,
	DOMAIN_REPOSITORY,
	HOST_PATH_DOMAINS,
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
import { lineOfStatementValue, StatementValueSchema } from "../domains/statement-value.js";
import { errorDetail, isRefusal } from "../../domains/util.js";
import { isJsonTemplate } from "../domains/binding.js";
import { bracedName, namesInBraces, namesValue, templateOf, templateParts } from "../domains/names.js";
import { isWithinQuotes } from "../domains/quoted-term.js";
import { WRITES_VALUE, type TValueWriter } from "../domains/value-text.js";
import { parseDotPath } from "../../domains/dot-path.js";
import { EXPR, valueTerm, whoseComparison, type TExpr } from "../domains/statement-ast.js";
import * as z from "zod";
import { REFUSAL_CAUSE } from "../../domains/refusal.js";
import { actionsRequired, stepRequirements } from "../../domains/actions.js";
import { FILE_USE_NAMES, FILE_USES, hostFilesOf } from "../domains/host-files.js";
import { fieldRefusal, type TFieldRefusal } from "../../domains/refusal-terms.js";
import { carriedRefusal, parseRefused, refusalError } from "../../transport/domains/rpc-wire.js";
import { BindingValues } from "./binding-values.js";
import { atPresentNames } from "./named-records.js";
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

/** The refusal of a term that names an environment variable whose value the call in progress doesn't read. */
export const environmentVariableUnreadRefusal = (term: string): string =>
	`${term} is an environment variable, whose value is read as a confidential record is, and this call doesn't read the confidential records of every type`;

/** The refusal of the argument `inStep` whose term has no value, with the reason it has none, and the quote that passes it as a literal. */
export const unresolvedArgumentRefusal = (inStep: string, reason: string): string => `${inStep}: ${reason}. Quote it to pass it as a literal.`;

/** The issue of a value whose line would state another value than it. */
export const MISSTATED = "misstated";

/** A value as a line states it literally: a structured value as the JSON of its own data, as an interpolation fills it. Throws the refusal of the parameter `name`
 *  where its value is a text that no line states, since it holds a line break. */
function literalOf(name: string, value: unknown, takes: string): string {
	if (typeof value === "string" && !statesText(value)) throw refusalError(fieldRefusal(name, MISSTATED));
	return dataTerm(typeof value === "object" && value !== null && !Array.isArray(value) ? productData(value as Record<string, unknown>) : value, takes);
}

/** The error of a parameter that doesn't read, with its cause where it has one. */
const refusedParam = ({ refused, invalid }: TParamRefused): Error => (invalid === undefined ? new Error(refused) : refusalError(invalid, refused));

/** The refusal of a term that computes with a name that a statement binds at another host and with `name`, which only this instance holds. */
export const mixedNamesRefusal = (name: string): string =>
	`it computes with a name that the statement binds at the other host, and with ${name}, which only this instance holds. State ${name} in braces, or bind the whole value before the statement`;

/** The readings of a step that holds only where each of its statements does, so a name that one of them binds is set after it. */
const HOLDS_WITH_ITS_STATEMENTS: readonly TReading[] = [READING.allOf, READING.within, READING.until];

/** Whether `name`, or the name that a path starts with, is one of `bound`. */
const isBoundIn = (bound: ReadonlySet<string>, name: string): boolean => bound.has(name) || bound.has(parseDotPath(name).baseName);

/** The names that a term without quotes is or computes with. */
function bareNames(term: string): string[] {
	const named = (expr: TExpr): string[] =>
		expr.kind === EXPR.term ? [expr.text] : expr.kind === EXPR.arithmetic ? [expr.left, expr.right].flatMap(named) : expr.kind === EXPR.next ? named(expr.value) : [];
	const computes = valueTerm(term);
	return computes !== undefined ? named(computes) : namesValue(term) ? [term] : [];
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
	 * domain and its secret flag, since the step selects its behaviour by that domain. Every other parameter receives the coerced value, and an id
	 * that a record had before an update named it anew is the id the record has now.
	 */
	async read(): Promise<TArgumentsRead> {
		const read = await this.params();
		if ("refused" in read) return read;
		const judged = this.judged(read.params);
		if ("refused" in judged) return judged;
		const argument = ({ name, takes, read: value }: TParam): unknown =>
			STATEMENT_STEPS_DOMAINS.includes(takes) ? parsedStatement(this.featureStep, name) : domainParts(takes).length > 1 || STEP_VALUE_DOMAINS.includes(takes) ? value : value.value;
		return { args: await atPresentNames(this.world, this.featureStep.action.step, Object.fromEntries(judged.params.map((param) => [param.name, argument(param)]))) };
	}

	/** Each parameter, with a path of the host as the path to open, where a step that requires what this one does of the host's files may open it. */
	private judged(params: TParam[]): TParamsRead {
		const paths = params.filter(({ takes }) => HOST_PATH_DOMAINS.includes(takes));
		if (paths.length === 0) return { params };
		const { stepperName, actionName, step } = this.featureStep.action;
		const required = actionsRequired(stepRequirements(stepperName, actionName, step));
		const uses = FILE_USE_NAMES.filter((use) => required.includes(FILE_USES[use].action));
		const files = hostFilesOf(this.world);
		const opened = new Map<TParam, string>();
		for (const param of paths) {
			const stated = String(param.read.value);
			const judgedAs = param.takes === DOMAIN_FILE_TREE ? "judgedTree" : "judged";
			const path = param.takes === DOMAIN_REPOSITORY ? files.repository(param.name, stated) : files[judgedAs](uses, param.name, stated);
			if (typeof path !== "string") return { refused: termRefusal(this.labelOf(param.name), param.read.term, errorDetail(refusalError(path))), invalid: path };
			opened.set(param, path);
		}
		return { params: params.map((param) => (opened.has(param) ? { ...param, read: { ...param.read, value: opened.get(param) } } : param)) };
	}

	/** The input a transport sends for a call: each parameter's coerced value, a statement as its line with each name it holds filled, apart
	 *  from those that it binds at the receiving host, which holds none of this process's variables. The receiving host resolves each value again
	 *  against the step's parameter domains, and parses each statement as the call arrives. Throws the refusal of the first parameter that
	 *  doesn't read. */
	async sent(): Promise<TStepArgs> {
		const read = await this.params();
		if ("refused" in read) throw refusedParam(read);
		const { stated } = await this.literalStatements(new Set());
		const sent = ({ name, takes, read: value }: TParam): TStepValueValue =>
			stated.get(name) ?? (takesOneStatement(takes) ? lineOfStatementValue(StatementValueSchema.parse(value.value)) : value.value);
		return Object.fromEntries(read.params.map((param) => [param.name, sent(param)]));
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
		if (reads?.written === true && reads.filled !== true) return false;
		return (origin !== Origin.quoted && reads?.written !== true) || namesInBraces(term).length > 0;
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
			const { shared } = this.world;
			const read = binds ? await new BindingValues(this.world, this.featureStep).of(actionVal) : await shared.resolveVariable(actionVal, this.featureStep, { secure: true });
			if (isRefusal(read)) return { refused: termRefusal(inStep, actionVal.term, read.refused) };
			if (read.value !== undefined) return read;
			if (shared.withholdsEnvironmentVariable(actionVal.term)) return { refused: unresolvedArgumentRefusal(inStep, environmentVariableUnreadRefusal(actionVal.term)) };
			const reason = (await shared.namesAMissingField(actionVal.term)) ? await shared.unsetReason(actionVal.term) : namesNothingRefusal(actionVal.term);
			return { refused: unresolvedArgumentRefusal(inStep, reason) };
		} catch (e) {
			return { refused: termRefusal(inStep, actionVal.term, errorDetail(e)), ...invalidOf(name, e) };
		}
	}

	/** The value of the parameter `name`, as `stated`. Throws the refusal of one that doesn't resolve. */
	private async valueOf(name: string, stated: TStepValue): Promise<TStepValue> {
		const resolved = await this.resolvedOf(this.labelOf(name), name, stated);
		if ("refused" in resolved) throw refusedParam(resolved);
		return resolved;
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

	/** The names that the step's terms of `domain` bind, as the host reads them. */
	private async namesBoundIn(domain: string, bound: ReadonlySet<string>): Promise<string[]> {
		return await Promise.all(this.terms().flatMap(([, stated]) => (paramDomainKey(stated.domain) === domain ? [this.filledTemplate(stated.term, bound, WRITES_VALUE.name)] : [])));
	}

	/** `template` with each name in braces filled here, apart from one of `bound`, which the host binds. A name in braces that a value holds is stated as text. Throws for a name that isn't set. */
	private async filledTemplate(template: string, bound: ReadonlySet<string>, writes: TValueWriter): Promise<string> {
		const parts = await Promise.all(
			templateParts(template).map(async (part): Promise<{ text: string; kept?: string }> => {
				if ("text" in part) return { text: templateOf(part.text) };
				if (isBoundIn(bound, part.name)) return { text: `{${part.name}}`, kept: part.name };
				const { value } = await this.world.shared.interpolate(`{${part.name}}`, this.featureStep, (held, _quoted, secret) =>
					writes(held, isWithinQuotes(template, part.at), secret),
				);
				return { text: templateOf(value) };
			}),
		);
		const filled = parts.map(({ text }) => text).join("");
		// A value that ends with a backslash would state the name after it as text.
		if (namesInBraces(filled).join() !== parts.flatMap(({ kept }) => kept ?? []).join()) throw refusalError(fieldRefusal(template, MISSTATED));
		return filled;
	}

	/** A term of a statement that a host runs, as the host reads it: each name is filled here, apart from one that the statement binds there, which `bound` holds. Throws for a name that isn't set, so the
	 *  host never fills one with a variable of its own. */
	// C-DECISION: a term whose domain takes a name as written, such as the variable that `variable x is "5"` reads or the set that a quantifier ranges over, names what the host holds, as the line states it.
	private async literalTermOf(name: string, stated: TStepValue, bound: ReadonlySet<string>): Promise<string> {
		const takes = paramDomainKey(stated.domain);
		const reads = this.world.domains[takes];
		const { term, origin } = stated;
		const quoted = origin === Origin.quoted;
		if (takes === DOMAIN_FIELD_COMPARISON) {
			const compared = whoseComparison(term);
			if (compared?.value.kind === EXPR.term) {
				const phrase = term.trim().slice(0, -compared.value.text.length);
				return `${phrase}${await this.literalTermOf(name, { term: compared.value.text, domain: DOMAIN_STRING, origin: Origin.defined }, bound)}`;
			}
		}
		const asWritten = (text: string): string => (quoted ? literalTerm(text, takes) : text);
		if (reads?.written === true) return reads.filled === true ? await this.filledTemplate(term, bound, WRITES_VALUE.name) : asWritten(term);
		const bare = quoted ? [] : bareNames(term);
		if ([...bare, ...namesInBraces(term)].some((one) => isBoundIn(bound, one))) {
			const unbound = bare.find((one) => !isBoundIn(bound, one) && bracedName(one) === undefined);
			if (unbound !== undefined) throw new Error(termRefusal(this.labelOf(name), term, mixedNamesRefusal(unbound)));
			return asWritten(await this.filledTemplate(term, bound, isJsonTemplate(term) ? WRITES_VALUE.json : quoted ? WRITES_VALUE.text : WRITES_VALUE.name));
		}
		if (quoted && !term.includes("{")) return asWritten(term);
		const { value, domain } = await this.valueOf(name, stated);
		// The host that runs the statement verifies it, so it reads the time of verification itself. A bare word that is its own value names a member of its domain.
		return domain === DOMAIN_VERIFICATION_TIME || (!quoted && value === term) ? term : literalOf(name, value, takes);
	}

	/** Each statement the step holds, by its parameter, as the lines that a host runs, and the names that hold for the statements after the step there. `bound` holds the names that the statement
	 *  around the step binds. A background is stated by its name alone. */
	private async literalStatements(bound: ReadonlySet<string>): Promise<{ stated: ReadonlyMap<string, string>; binds: readonly string[] }> {
		const { action, statements } = this.featureStep;
		const { reading } = action.step;
		// A member is bound within the statement about it, which is the step's last.
		const about = [...statements.keys()].at(-1);
		const members = await this.namesBoundIn(DOMAIN_MEMBER_NAME, bound);
		const stated = new Map<string, string>();
		const within: string[] = [];
		for (const [name, { domain }] of this.terms()) {
			const takes = paramDomainKey(domain);
			const steps = statements.get(name);
			if (steps === undefined || takes === DOMAIN_BACKGROUND_NAMES) continue;
			const lines: string[] = [];
			for (const step of steps) {
				const { runtimeArgs, boundItems } = this.featureStep;
				const held = new Set([...bound, ...(reading === READING.anyOf ? [] : within), ...(name === about ? members : [])]);
				const { line, binds } = await new StepArguments(this.world, { ...step, runtimeArgs, boundItems }).literalLine(held);
				lines.push(line);
				within.push(...binds);
			}
			stated.set(name, joinedLine(lines, takes));
		}
		const own = await this.namesBoundIn(DOMAIN_BINDING_NAME, bound);
		return { stated, binds: reading !== undefined && HOLDS_WITH_ITS_STATEMENTS.includes(reading) ? [...own, ...within] : own };
	}

	/** The line of a step of a statement a host runs, and the names it binds there for the statements after it. */
	private async literalLine(bound: ReadonlySet<string>): Promise<{ line: string; binds: readonly string[] }> {
		const { stated, binds } = await this.literalStatements(bound);
		const terms = await Promise.all(
			this.terms().map(async ([name, value]): Promise<[string, string]> => [name, stated.get(name) ?? (await this.literalTermOf(name, value, bound))]),
		);
		return { line: lineOfAction(this.featureStep.action, Object.fromEntries(terms)), binds };
	}
}
