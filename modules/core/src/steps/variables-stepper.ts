import { XSD_BOOLEAN, XSD_DATE, XSD_DATE_TIME, XSD_DECIMAL, XSD_INTEGER } from "../lib/domains/vocabularies.js";
import * as z from "zod";

import { runEnvVariable, type TWorld } from "../lib/actuality/domains/world.js";
import { OK, Origin, TProvenanceIdentifier, TOrigin, TActionResult, TStepValue, type TStepValueValue } from "../lib/domains/protocol.js";
import {
	AStepper,
	IHasCycles,
	TFeatureStep,
	IStepperCycles,
	TStartScenario,
	provenanceFromFeatureStep,
	PREDICATE,
	coercionSite,
	declareSteps,
	statedOptions,
	type TStepComparison,
} from "../lib/steps/domains/stepper.js";
import { actionOK, actionNotOK, actionOKWithProducts, getStepTerm, errorDetail } from "../lib/domains/util.js";
import { itemAt } from "../lib/domains/item-at.js";
import { parseDotPath } from "../lib/domains/dot-path.js";
import { evaluateSourceProperty, readInPlace, sourcePropertyOf, type TPropertyOperator, type TPropertyVerdict } from "../lib/domains/source-properties.js";
import { proveStatements, stepperContext } from "../lib/actuality/pipelines/step-dispatch.js";
import { FeatureVariables, statedValue } from "../lib/actuality/pipelines/feature-variables.js";
import { OBSCURED_VALUE } from "../lib/steps/domains/secrets.js";
import {
	DOMAIN_DOMAIN_KEY,
	DOMAIN_DOMAIN_NAME,
	DOMAIN_GLOB,
	DOMAIN_STATEMENT,
	DOMAIN_STRING,
	DOMAIN_TEXT,
	DOMAIN_VARIABLE_NAME,
	DOMAIN_VARIABLE_VALUE,
	DOMAIN_TEMPLATE,
	DOMAIN_HYPERMEDIA_DECLARATION,
	DOMAIN_LINK,
	DOMAIN_SET_VALUES,
	parseQuotedOrWordList,
	normalizeDomainKey,
	createEnumDomainDefinition,
	globSource,
	registerDomains,
	registeredDomain,
} from "../lib/domains/domains.js";
import { DOMAIN_URL_PARTS, ParsedUrlSchema, UrlPartsSchema } from "../lib/domains/url-parts.js";
import { WHOSE_OPERATOR, type TOrderingOperator } from "../lib/steps/domains/statement-ast.js";
import { fromJsonText } from "../lib/domains/json-text.js";
import { typeCollectionRemedy } from "../lib/domains/typed-links.js";
import { HypermediaContextSchema, hypermediaDomainFromContext, type THypermediaContext } from "../lib/domains/hypermedia.js";
import { Access, AccessLevelSchema, REL_CONTEXT, LinkRelations, isPersisted, type TRel, type TRegisteredDomain, type TDomainDefinition } from "../lib/domains/resources.js";
import { declareDomain } from "../lib/domains/declared-at.js";

const clearVars = (vars: VariablesStepper) => async () => {
	await vars.getWorld().shared.clear();
};

/** The options a line of a `set` step states: `empty` keeps a variable already set, `read-only` refuses a later set, and `ordered`
 *  orders a set's values by their position. */
const SET_OPTION = { empty: "empty", readOnly: "read-only", ordered: "ordered" } as const;

const DOMAIN_VARS_SNAPSHOT = "vars-snapshot";
const DOMAIN_VAR_SNAPSHOT = "var-snapshot";

const VarsSnapshotSchema = z.object({ vars: z.record(z.string(), z.unknown()) });
const VarSnapshotSchema = z.object({ term: z.string(), value: z.unknown(), domain: z.string().optional(), secret: z.boolean().optional() });
const varsSummary = (p: Record<string, unknown>) => {
	const count = Object.keys(VarsSnapshotSchema.parse(p).vars).length;
	return `${count} variable${count === 1 ? "" : "s"}`;
};

const varSummary = (p: Record<string, unknown>) => {
	const { term, secret, value } = VarSnapshotSchema.parse(p);
	const display = secret ? OBSCURED_VALUE : typeof value === "object" ? JSON.stringify(value) : String(value);
	return `${term} = ${display}`;
};

/** The placeholder of a comparison step that holds the compared value. */
const COMPARED_VALUE = "value";
/** The comparison each comparison step's pattern states, by the operator its statement's comparison holds. A variable's comparison
 *  steps state the operators `whose` states for the same words. */
const COMPARES = {
	is: { part: COMPARED_VALUE, operator: WHOSE_OPERATOR.is },
	lessThan: { part: COMPARED_VALUE, operator: WHOSE_OPERATOR["is less than"] },
	moreThan: { part: COMPARED_VALUE, operator: WHOSE_OPERATOR["is more than"] },
	contains: { part: "text", operator: WHOSE_OPERATOR.matches },
} as const satisfies Record<string, TStepComparison>;

/** Whether the order a domain's comparator gives of a variable's value and the compared value holds, for each ordering operator a
 *  variable's comparison states. */
const ORDER_HOLDS = { lt: (order: number) => order < 0, gt: (order: number) => order > 0 } as const satisfies Partial<Record<TOrderingOperator, (order: number) => boolean>>;

/** A failed comparison's message. The message states a secret's value obscured, on either side. */
const mismatch = (term: string, held: TStepValue, compared: unknown, comparedWith: TStepValue) =>
	`${term} is ${JSON.stringify(statedValue(held.value, held.secret))}, not ${JSON.stringify(statedValue(compared, comparedWith.secret))}`;

const cycles = (variablesStepper: VariablesStepper): IStepperCycles => ({
	startFeature: clearVars(variablesStepper),
	startScenario: async ({ scopedVars }: TStartScenario) => {
		variablesStepper.getWorld().shared = await FeatureVariables.carrying(variablesStepper.getWorld(), await scopedVars.carried());
	},
	getConcerns: () => ({
		domains: [
			declareDomain({ selectors: [DOMAIN_VARS_SNAPSHOT], schema: VarsSnapshotSchema, description: "Snapshot of feature variables", ui: { summary: varsSummary } }),
			declareDomain({ selectors: [DOMAIN_VAR_SNAPSHOT], schema: VarSnapshotSchema, description: "Snapshot of a single variable", ui: { summary: varSummary } }),
			declareDomain({ selectors: [DOMAIN_URL_PARTS], schema: UrlPartsSchema, description: "A URL's parts, as the URL Standard names them, with each query parameter by its name" }),
		],
	}),
});

class VariablesStepper extends AStepper implements IHasCycles {
	/** Its steps set and read variables, which are records of the store. */
	effectsStayInStore = true;
	description = "Set, get, and compare variables; define domains and check membership";

	cycles = cycles(this);
	steppers: AStepper[] = [];
	async setWorld(world: TWorld, steppers: AStepper[]) {
		this.world = world;
		this.steppers = steppers;
		await Promise.resolve();
	}
	steps = declareSteps({
		defineOpenSet: {
			contract: { changes: [] },
			gwta: `set of {domain: ${DOMAIN_DOMAIN_NAME}} as {superdomains: ${DOMAIN_STATEMENT}}`,
			description:
				"Registers the domain as a set whose values it inherits from the listed superdomains, by the union of their values where they are sets or the union of their schemas otherwise. It refuses where a superdomain isn't registered or the domain already is.",
			action: ({ domain, superdomains }, featureStep) => this.registerSubdomainFromStatement(domain, superdomains, featureStep),
		},
		defineValuesSet: {
			contract: { changes: [] },
			gwta: `(${SET_OPTION.ordered} )?set of {domain: ${DOMAIN_DOMAIN_NAME}} is {values:${DOMAIN_STATEMENT}}`,
			description:
				"Registers the domain as a set holding the stated values, so a variable of it takes one of them, and for an `ordered set` line orders its members by their position. It refuses where the domain is already registered or the values can't be read from the line.",
			action: ({ domain, values }, featureStep) => {
				const ordered = statedOptions(featureStep.action).includes(SET_OPTION.ordered);
				return this.registerValuesDomainFromStatement(domain, values, featureStep, { ordered, label: ordered ? `${SET_OPTION.ordered} set` : "set" });
			},
		},
		// Declare a persisted hypermedia domain (a domain carrying a hypermedia topology) from a JSON-LD
		// @context or its prose shorthand. `by` is the direction word (not `from`, which means "from a
		// statement's result").
		defineHypermediaDomain: {
			contract: { changes: [] },
			gwta: `set of {domain: ${DOMAIN_DOMAIN_NAME}} by {spec: ${DOMAIN_HYPERMEDIA_DECLARATION}}`,
			description:
				"Registers the domain as a persisted hypermedia domain from the declaration, a JSON-LD context or its prose shorthand, deriving its topology and schema, and the declared types that don't share a record with it. It refuses where the domain is already registered, the declaration doesn't parse or it names a type that isn't declared.",
			// The declaration names where it was made: its feature, or the step that made it where a call made it.
			action: ({ domain, spec }, featureStep) =>
				this.registerHypermediaDomain(domain, spec, featureStep.source === undefined ? `the step ${featureStep.seqPath.join(".")}` : featureStep.source.path),
		},
		statementSetValues: {
			readsAt: Access.private,
			contract: { read: true },
			gwta: `\\[{items: ${DOMAIN_SET_VALUES}}\\]`,
			description: "Matches the bracketed values of a set declaration and passes.",
			action: () => OK,
		},
		compose: {
			contract: { changes: [] },
			gwta: `compose {what: ${DOMAIN_VARIABLE_NAME}}( as {domain: ${DOMAIN_DOMAIN_KEY}})? with {template: ${DOMAIN_TEMPLATE}}`,
			description:
				"Sets the variable to the template with each placeholder filled by the value it names, in the stated domain, or as a string where the line doesn't state a domain. It refuses where a placeholder doesn't resolve or the domain rejects the value.",
			action: async ({ what, domain, template }, featureStep) => {
				const result = await this.getWorld().shared.interpolate(template, featureStep);
				if ("error" in result) return actionNotOK(result.error);
				// A composed value without a stated domain is text.
				const stated = domain === undefined ? DOMAIN_STRING : domain;
				return trySetVariable(
					this.getWorld().shared,
					{ term: what, value: result.value, domain: stated, origin: Origin.var, secret: result.secret },
					provenanceFromFeatureStep(featureStep),
				);
			},
		},
		parseUrl: {
			gwta: `parse URL {url: ${DOMAIN_LINK}}`,
			description:
				"Reads a URL into its parts, as the URL Standard names them: its href, origin, protocol, host, hostname, port, pathname, search and hash, and each query parameter by its name. `set {what} from` holds them, so a line reads a parameter a redirect carries. Refuses text that isn't a URL.",
			contract: { products: DOMAIN_URL_PARTS, changes: [] },
			action: ({ url }) => {
				const parsed = ParsedUrlSchema.safeParse(url);
				return parsed.success ? actionOKWithProducts(parsed.data) : actionNotOK(`${url} isn't a URL, so it isn't read into its parts`);
			},
		},
		setFromStatement: {
			contract: { changes: [] },
			gwta: `set {what: ${DOMAIN_VARIABLE_NAME}} from {statement: ${DOMAIN_STATEMENT}}`,
			description:
				"Proves the statement and sets the variable to the products it returns, as a structured value with dot-path access. It refuses where the statement fails or doesn't return products.",
			precludes: [`${VariablesStepper.name}.set`],
			action: async ({ what, statement }, featureStep) => {
				const result = await proveStatements(stepperContext(this.getWorld(), this.steppers), featureStep, statement);
				if (!result.ok) return actionNotOK(`set from statement failed: ${result.errorMessage}`);
				if (result.products === undefined)
					return actionNotOK(`set ${what} from a statement: the statement returned without products to set. Use a statement that produces products`);
				await this.getWorld().shared.setJSON(what, result.products, Origin.var, featureStep);
				return actionOK();
			},
		},
		increment: {
			contract: { changes: [] },
			gwta: `increment {what: ${DOMAIN_VARIABLE_NAME}}`,
			description:
				"Advances the variable to the value its domain's order puts next, staying at the last, or adds one where the value is a number. It refuses where the variable isn't set, its value isn't a member of its ordered set, or its value isn't a number.",
			action: async ({ what: term }, featureStep) => {
				const resolved = await this.getWorld().shared.resolveVariable({ term, origin: Origin.var }, featureStep);
				const presentVal = resolved.value;
				const effectiveDomain = resolved.domain;

				if (presentVal === undefined) {
					return actionNotOK(`the variable ${term} isn't set; set it before this step reads it`);
				}

				// A variable of an ordered set advances to the value its order puts next, and stays at the last.
				const registered = this.getWorld().domains[normalizeDomainKey(effectiveDomain)];
				if (registered?.comparator !== undefined && registered.values !== undefined) {
					const at = registered.values.indexOf(String(presentVal));
					if (at === -1) return actionNotOK(`${term} has value "${String(presentVal)}" which is not in domain values`);
					const next = registered.values[at + 1];
					if (next !== undefined) await this.getWorld().shared.set({ term, value: next, domain: effectiveDomain, origin: Origin.var }, provenanceFromFeatureStep(featureStep));
					return OK;
				}

				// Fallback: numeric increment
				const numVal = Number(presentVal);
				if (isNaN(numVal)) {
					return actionNotOK(`cannot increment non-numeric variable ${term} with value "${String(presentVal)}"`);
				}
				const newNum = numVal + 1;
				await this.getWorld().shared.set({ term, value: String(newNum), domain: effectiveDomain, origin: Origin.var }, provenanceFromFeatureStep(featureStep));
				this.getWorld().eventLogger.log(featureStep, "info", `incremented ${term} to ${newNum}`, {
					variable: term,
					oldValue: presentVal,
					newValue: newNum,
					operation: "increment",
				});
				return OK;
			},
		},
		showVars: {
			gwta: "show vars",
			description: "Returns every feature variable and its value.",
			readsAt: Access.private,
			contract: { read: true, products: DOMAIN_VARS_SNAPSHOT },
			action: async () => {
				const vars = Object.fromEntries(Object.entries(await this.getWorld().shared.all()).map(([key, variable]) => [key, variable.value]));
				return actionOKWithProducts({ vars });
			},
		},
		set: {
			contract: { changes: [] },
			gwta: `set( ${SET_OPTION.empty})? {what: ${DOMAIN_VARIABLE_NAME}} to {value: ${DOMAIN_VARIABLE_VALUE}}`,
			description:
				"Sets the variable to the value, keeping the domain it already holds, and for a `set empty` line passes where the variable is already set. It refuses where the domain rejects the value.",
			action: async ({ what: term, value }, featureStep) => {
				const skip = await shouldSkipEmpty(featureStep, term, this.getWorld().shared);
				if (skip) return skip;

				// A variable set again keeps its domain.
				const existing = await this.getWorld().shared.resolveVariable({ term, origin: Origin.var }, featureStep);
				const result = trySetVariable(
					this.getWorld().shared,
					{ term, value: String(value.value), domain: existing?.domain ?? DOMAIN_STRING, origin: Origin.var, secret: value.secret },
					provenanceFromFeatureStep(featureStep),
				);
				return result;
			},
		},
		setAs: {
			contract: { changes: [] },
			gwta: `set( ${SET_OPTION.empty})? {what: ${DOMAIN_VARIABLE_NAME}} as( ${SET_OPTION.readOnly})? {domain: ${DOMAIN_DOMAIN_KEY}} to {value: ${DOMAIN_VARIABLE_VALUE}}`,
			description:
				"Sets the variable to the value in the stated domain, read-only where the line states it, and for a `set empty` line passes where the variable is already set. It refuses where the domain rejects the value.",
			precludes: [`${VariablesStepper.name}.set`],
			action: async ({ what: term, domain, value }, featureStep) => {
				const readonly = statedOptions(featureStep.action).includes(SET_OPTION.readOnly);

				const skip = await shouldSkipEmpty(featureStep, term, this.getWorld().shared);
				if (skip) return skip;

				return trySetVariable(
					this.getWorld().shared,
					{ term, value: String(value.value), domain, origin: Origin.var, readonly, secret: value.secret },
					provenanceFromFeatureStep(featureStep),
				);
			},
		},
		unset: {
			contract: { changes: [] },
			gwta: `unset {what: ${DOMAIN_VARIABLE_NAME}}`,
			description: "Removes the variable from the feature, so a later read of it is refused as unset.",
			action: async ({ what }) => {
				await this.getWorld().shared.unset(what);
				return OK;
			},
		},
		setRandom: {
			contract: { changes: [] },
			precludes: [`${VariablesStepper.name}.set`],
			gwta: `set( ${SET_OPTION.empty})? {what: ${DOMAIN_VARIABLE_NAME}} to {length: number} random characters`,
			description: "Sets the variable to a random string of the stated length. It refuses where the length is under 1 or over 100.",
			action: async ({ what: term, length }, featureStep) => {
				if (length < 1 || length > 100) {
					return actionNotOK(`length ${length} must be between 1 and 100`);
				}

				const skip = await shouldSkipEmpty(featureStep, term, this.getWorld().shared);
				if (skip) return skip;

				let rand = "";
				while (rand.length < length) {
					rand += Math.random()
						.toString(36)
						.substring(2, 2 + length);
				}
				rand = rand.substring(0, length);
				return trySetVariable(this.getWorld().shared, { term, value: rand, domain: DOMAIN_STRING, origin: Origin.var }, provenanceFromFeatureStep(featureStep));
			},
		},

		is: {
			readsAt: Access.private,
			contract: { read: true },
			gwta: `variable {what: ${DOMAIN_VARIABLE_NAME}} is {value: ${DOMAIN_VARIABLE_VALUE}}`,
			compares: COMPARES.is,
			description: "Holds where the variable's value equals the value, comparing them by the variable's domain. It refuses where the variable isn't set or the values differ.",
			action: async ({ what: term, value }, featureStep) => {
				const inPlace = await this.inPlace(featureStep, term, COMPARES.is.operator, String(value.value));
				if (inPlace !== undefined) return inPlace.matches ? OK : actionNotOK(`the value of ${term} isn't ${JSON.stringify(String(value.value))}, ${readInPlace(inPlace)}`);
				const resolved = await this.getWorld().shared.resolveVariable({ term, origin: Origin.defined }, featureStep, undefined, { secure: true });
				if (resolved.value === undefined || (resolved.origin !== Origin.var && resolved.origin !== Origin.env)) {
					return actionNotOK(await this.getWorld().shared.unsetReason(term));
				}

				const domainKey = normalizeDomainKey(resolved.domain);
				const compared = registeredDomain(this.getWorld().domains, domainKey, `the value of ${term}`);
				const compareVal = compared.coerce({ term: "_cmp", value: String(value.value), domain: domainKey, origin: Origin.quoted }, coercionSite(featureStep, this.steppers));

				return JSON.stringify(resolved.value) === JSON.stringify(compareVal) ? OK : actionNotOK(mismatch(term, resolved, compareVal, value));
			},
		},
		isLessThan: {
			readsAt: Access.private,
			contract: { read: true },
			gwta: `variable {what: ${DOMAIN_VARIABLE_NAME}} is less than {value: ${DOMAIN_VARIABLE_VALUE}}`,
			compares: COMPARES.lessThan,
			precludes: ["VariablesStepper.is"],
			description: "Holds where the order of the variable's domain puts its value before the value, precedes(D, x, v): an ordered set's order, a number's or a date's.",
			action: ({ what, value }, featureStep) => this.ordered(featureStep, what, value, COMPARES.lessThan.operator),
		},
		isMoreThan: {
			readsAt: Access.private,
			contract: { read: true },
			gwta: `variable {what: ${DOMAIN_VARIABLE_NAME}} is more than {value: ${DOMAIN_VARIABLE_VALUE}}`,
			compares: COMPARES.moreThan,
			precludes: ["VariablesStepper.is"],
			description: "Holds where the order of the variable's domain puts the value before its value, precedes(D, v, x): an ordered set's order, a number's or a date's.",
			action: ({ what, value }, featureStep) => this.ordered(featureStep, what, value, COMPARES.moreThan.operator),
		},
		exists: {
			readsAt: Access.private,
			contract: { read: true },
			gwta: `variable {what: ${DOMAIN_VARIABLE_NAME}} exists`,
			description: "Holds where the variable is set, or the environment holds a variable of the same name, and refuses otherwise.",
			action: async ({ what: term }, featureStep) => {
				const inPlace = await this.inPlace(featureStep, term, "exists", undefined);
				if (inPlace !== undefined) return inPlace.matches ? OK : actionNotOK(`${term} isn't there, ${readInPlace(inPlace)}`);
				// Dot-path aware: matches the resolution used by `matches`, `show var`, and
				// every other variable-consuming step. Without this, `variable
				// foo.bar exists` fails even when `foo` is a JSON-stored object whose
				// `bar` key is defined, contradicting the rest of the variables-stepper.
				const resolved = await this.getWorld().shared.resolveVariable({ term, origin: Origin.var }, featureStep);
				if (resolved.value !== undefined) return OK;
				return runEnvVariable(this.getWorld(), term) !== undefined ? OK : actionNotOK(`the variable ${term} isn't set, and the environment doesn't hold it`);
			},
		},
		contains: {
			readsAt: Access.private,
			contract: { read: true },
			gwta: `variable {what: ${DOMAIN_VARIABLE_NAME}} contains {text: ${DOMAIN_TEXT}}`,
			compares: COMPARES.contains,
			description:
				"Holds where the variable's text holds the text. Where the variable names a value too large to carry, such as a file path, its domain's reader supplies the text from the source. It refuses where the variable isn't set or its text doesn't hold the text.",
			action: async ({ what: term, text }, featureStep) => {
				const inPlace = await this.inPlace(featureStep, term, COMPARES.contains.operator, text);
				if (inPlace !== undefined) return inPlace.matches ? OK : actionNotOK(`the value of ${term} doesn't hold "${text}", ${readInPlace(inPlace)}`);
				const resolved = await this.getWorld().shared.resolveVariable({ term, origin: Origin.defined }, featureStep, undefined, { secure: true });
				if (resolved.value === undefined || (resolved.origin !== Origin.var && resolved.origin !== Origin.env)) return actionNotOK(await this.getWorld().shared.unsetReason(term));
				const haystack = typeof resolved.value === "string" ? resolved.value : JSON.stringify(resolved.value);
				return haystack.includes(text) ? OK : actionNotOK(`the value of ${term} doesn't hold "${text}"`);
			},
		},
		showVar: {
			gwta: `show var {what: ${DOMAIN_VARIABLE_NAME}}`,
			description: "Returns the variable's value and domain, and marks it a secret where it is one. It returns the variable with an undefined value where it isn't set.",
			readsAt: Access.private,
			contract: { read: true, products: DOMAIN_VAR_SNAPSHOT },
			action: async ({ what: term }, featureStep) => {
				const shared = this.getWorld().shared;
				const stepValue = await shared.resolveVariable({ term, origin: Origin.defined }, featureStep);
				const isSecret = shared.isSecret(term) || stepValue.secret === true;

				if (stepValue.value === undefined) {
					this.getWorld().eventLogger.info(`${term} is undefined`);
					return actionOKWithProducts({ term, value: undefined, domain: stepValue.domain });
				}
				return actionOKWithProducts({ term, value: stepValue.value, domain: stepValue.domain, secret: isSecret });
			},
		},
		isIn: {
			readsAt: Access.private,
			contract: { read: true },
			gwta: `{value: ${DOMAIN_VARIABLE_VALUE}} is in {domain: ${DOMAIN_DOMAIN_KEY}}`,
			predicate: PREDICATE.memberOf,
			// A quantifier's line, such as every x in D is S, matches this pattern too, and a quantifier takes the line.
			fallback: true,
			description: "Holds where the value is one of the values the domain's set of declaration lists, or a variable set in it holds: member_of(V, D).",
			action: async ({ value, domain }) => {
				const members = await this.getWorld().shared.getDomainValues(domain);
				if (members.error !== undefined) return actionNotOK(members.error);
				return members.values.map(String).includes(String(value.value)) ? OK : actionNotOK(`"${String(statedValue(String(value.value), value.secret))}" is not in ${domain}`);
			},
		},
		// Pattern matching: glob-style patterns for human-readable matching
		// Usage: matches {host} with "*.wikipedia.org"
		//        matches {path} with "/api/*"
		//        matches {name} with "*test*"
		// Supports * as wildcard (matches any characters)
		// Variables in pattern are interpolated: "{counter URI}*" resolves to actual value
		matches: {
			readsAt: Access.private,
			contract: { read: true },
			gwta: `matches {value: ${DOMAIN_VARIABLE_VALUE}} with {pattern: ${DOMAIN_GLOB}}`,
			description:
				"Holds where the value matches the glob pattern, with a `*` wildcard and the pattern's placeholders filled by their values. A list matches where one of its items does. It refuses where the value doesn't match the pattern.",
			action: async ({ value, pattern }, featureStep) => {
				// Interpolate variables in pattern (e.g., "{counter URI}*" -> "http://localhost:8123/*")
				const interpolated = await this.getWorld().shared.interpolate(pattern, featureStep, { lenient: true });
				if ("error" in interpolated) return actionNotOK(interpolated.error);
				const actualPattern = interpolated.value;
				const glob = new RegExp(globSource(actualPattern), "s");
				// Where the value names a source property that evaluates the match in place, the value isn't read into Node.
				if (typeof value.term === "string") {
					const inPlace = await this.inPlace(featureStep, value.term, "matches", actualPattern);
					if (inPlace !== undefined)
						return inPlace.matches
							? OK
							: actionNotOK(`the value of ${value.term} doesn't match "${String(statedValue(actualPattern, interpolated.secret))}", ${readInPlace(inPlace)}`);
				}
				// value/pattern are text being compared: an unresolved {X} is literal data (e.g. a captured reply echoing
				// "{StepperName}"), not a variable reference, so interpolate leniently and leave unknown braces in place.
				const textOf = (item: unknown) => this.getWorld().shared.interpolate(typeof item === "string" ? item : JSON.stringify(item), featureStep, { lenient: true });
				const statedPattern = statedValue(actualPattern, interpolated.secret);
				// A list matches where one of its items does, each read as its own text.
				if (Array.isArray(value.value)) {
					for (const item of value.value) {
						const text = await textOf(item);
						if ("error" in text) return actionNotOK(text.error);
						if (glob.test(text.value)) return OK;
					}
					return actionNotOK(`the ${value.value.length} items of the list don't match pattern "${String(statedPattern)}"`);
				}
				const actual = await textOf(value.value);
				if ("error" in actual) return actionNotOK(actual.error);
				return glob.test(actual.value)
					? OK
					: actionNotOK(`"${String(statedValue(actual.value, value.secret || actual.secret))}" does not match pattern "${String(statedPattern)}"`);
			},
		},
	});

	/** Holds where `holds` reads the order of the variable's domain between its value and the value: below zero where the order
	 *  puts the variable's value first. Refuses a variable whose domain doesn't order its values. */
	private async ordered(featureStep: TFeatureStep, term: string, value: TStepValue, operator: keyof typeof ORDER_HOLDS): Promise<TActionResult> {
		const inPlace = await this.inPlace(featureStep, term, operator, String(value.value));
		if (inPlace !== undefined) return inPlace.matches ? OK : actionNotOK(`the order of ${term} and ${JSON.stringify(String(value.value))} differs, ${readInPlace(inPlace)}`);
		const stored = await this.getWorld().shared.resolveVariable({ term, origin: Origin.var }, featureStep, this.steppers, { secure: true });
		if (stored.value === undefined) return actionNotOK(await this.getWorld().shared.unsetReason(term));
		const domainKey = normalizeDomainKey(stored.domain);
		const domain = registeredDomain(this.getWorld().domains, domainKey, `the value of ${term}`);
		if (domain.comparator === undefined)
			return actionNotOK(`the domain ${domainKey} of ${term} doesn't order its values; compare a variable of an ordered set, a number or a date`);
		const left = domain.coerce({ ...stored, domain: domainKey }, coercionSite(featureStep, this.steppers));
		const right = domain.coerce({ term: `${term}__comparison`, value: String(value.value), domain: domainKey, origin: Origin.quoted }, coercionSite(featureStep, this.steppers));
		return ORDER_HOLDS[operator](domain.comparator(left, right)) ? OK : actionNotOK(mismatch(term, { ...stored, value: left }, right, value));
	}

	/** Checks a comparison of a variable's source property in place, where the property's domain declares an evaluator for
	 *  the operator and the term paths into the value; undefined where it doesn't, so the caller reads the value. */
	private async inPlace(featureStep: TFeatureStep, term: string, operator: TPropertyOperator, expected: unknown): Promise<TPropertyVerdict | undefined> {
		const { baseName, pathSegments } = parseDotPath(term);
		if (pathSegments.length === 0) return undefined;
		const base = await this.getWorld().shared.resolveVariable({ term: baseName, origin: Origin.defined }, featureStep, undefined, { secure: true });
		if (base.value === undefined) return undefined;
		const verdict = await evaluateSourceProperty(
			this.getWorld(),
			base.value,
			sourcePropertyOf(this.getWorld().domains, base.domain, pathSegments[0]),
			operator,
			expected,
			pathSegments.slice(1),
		);
		if (verdict !== undefined) this.getWorld().eventLogger.info(`variable ${term} ${operator}: ${verdict.matches}, ${readInPlace(verdict)}`);
		return verdict;
	}

	private registerSubdomainFromStatement(domain: string, superdomains: TFeatureStep[] | undefined, featureStep: TFeatureStep) {
		try {
			const fallback = getStepTerm(featureStep, "superdomains") ?? featureStep.in;
			const superdomainNames = extractValuesFromFragments(superdomains, fallback);
			if (!superdomainNames.length) {
				throw new Error("Superdomain set must specify at least one superdomain");
			}
			const uniqueNames = Array.from(new Set(superdomainNames));
			const domainKey = normalizeDomainKey(domain);
			if (this.getWorld().domains[domainKey]) {
				return actionNotOK(`the domain "${domainKey}" is already registered; declare a domain of another name`);
			}
			const superdomainDefs: TRegisteredDomain[] = uniqueNames.map((name) => {
				const normalized = normalizeDomainKey(name);
				return registeredDomain(this.getWorld().domains, normalized, `the set of ${domainKey}`);
			});
			const enumSources = superdomainDefs.filter((entry): entry is TRegisteredDomain & { values: string[] } => Array.isArray(entry.values) && entry.values.length > 0);
			const uniqueValues = Array.from(new Set(enumSources.flatMap((entry) => entry.values)));
			const description = `Values inherited from ${uniqueNames.join(", ")}`;
			if (enumSources.length === superdomainDefs.length && uniqueValues.length) {
				const definition = createEnumDomainDefinition({ name: domainKey, values: uniqueValues, description });
				registerDomains(this.getWorld(), [[definition]]);
				return OK;
			}
			const [firstSchema, ...moreSchemas] = superdomainDefs.map((entry) => entry.schema);
			if (!firstSchema) {
				throw new Error("Superdomains did not expose any schema to derive from");
			}
			const mergedSchema = moreSchemas.reduce<z.ZodType>((merged, schema) => z.union([merged, schema]), firstSchema);
			const definition: TDomainDefinition = declareDomain({ selectors: [domainKey], schema: mergedSchema, description });
			registerDomains(this.getWorld(), [[definition]]);
			return OK;
		} catch (error) {
			return actionNotOK(`the set of "${domain}" isn't registered from its superdomains: ${errorDetail(error)}`);
		}
	}

	private registerValuesDomainFromStatement(
		domain: string,
		valueFragments: TFeatureStep[] | undefined,
		featureStep: TFeatureStep,
		options?: { ordered?: boolean; label?: string; description?: string },
	) {
		try {
			const values = extractValuesFromFragments(valueFragments, getStepTerm(featureStep, "values") ?? featureStep.in);
			const domainKey = normalizeDomainKey(domain);
			if (this.getWorld().domains[domainKey]) {
				return actionNotOK(`the domain "${domainKey}" is already registered; declare a domain of another name`);
			}
			const definition = createEnumDomainDefinition({ name: domainKey, values, description: options?.description, ordered: options?.ordered });
			registerDomains(this.getWorld(), [[definition]]);
			return OK;
		} catch (error) {
			return actionNotOK(`the set of "${domain}" isn't registered from its values: ${errorDetail(error)}`);
		}
	}

	private registerHypermediaDomain(domain: string, spec: string, declaredIn: string) {
		try {
			const doc: THypermediaContext = spec.startsWith("{") ? fromJsonText(HypermediaContextSchema).parse(spec) : parseHypermediaDeclProse(domain, spec);
			const persisted = Object.values(this.getWorld().domains).flatMap(({ topology }) => (isPersisted(topology) ? [topology.persistedAs] : []));
			const unknown = (doc["@disjointWith"] === undefined ? [] : doc["@disjointWith"]).filter((type) => !persisted.includes(type));
			if (unknown.length > 0)
				return actionNotOK(
					`the set of "${domain}" is declared disjoint with ${unknown.join(", ")}, which isn't a declared type. Declare the type first, or name one of ${persisted.join(", ")}.`,
				);
			const { topology, schema } = hypermediaDomainFromContext(domain, doc, declaredIn);
			const selector = domain.toLowerCase();
			const domainKey = normalizeDomainKey(selector);
			if (this.getWorld().domains[domainKey]) return actionNotOK(`the domain "${domainKey}" is already registered; declare a domain of another name`);
			registerDomains(this.getWorld(), [[declareDomain({ selectors: [selector], schema: fromJsonText(schema), description: domain, topology, ui: { declared: true } })]]);
			return OK;
		} catch (error) {
			return actionNotOK(`the set of "${domain}" isn't registered from its declaration: ${errorDetail(error)}`);
		}
	}
}

export default VariablesStepper;

/** The clause of a declaration that states the storage level of its records. */
const STORED_AT = /^stored at\s+(\S+)$/;

const XSD_FOR: Record<string, string> = {
	number: XSD_INTEGER,
	integer: XSD_INTEGER,
	decimal: XSD_DECIMAL,
	boolean: XSD_BOOLEAN,
	date: XSD_DATE,
	datetime: XSD_DATE_TIME,
	string: "",
};

/** Prose shorthand → JSON-LD @context: `id, with name [as number], used in Recipe, stored at private`. The first clause is
 * the id field; `with {field}` maps the field to its same-named relation (queryable); `used in {Range}`
 * is the usedIn (isPartOf) edge; `disjoint with {Type}` names a declared type that doesn't share a record with it; `stored at {level}` states the level the type's records are stored at, and a declaration
 * without it is refused. Non-relation field names need the JSON-LD form with an explicit @id. */
function parseHypermediaDeclProse(domain: string, spec: string): THypermediaContext {
	const clauses = spec
		.split(",")
		.map((c) => c.trim())
		.filter(Boolean);
	const [idField, ...fields] = clauses;
	if (!idField) throw new Error(`set of ${domain}: declaration needs an id field (e.g. "by id, with name")`);
	const context: THypermediaContext["@context"] = { [idField]: "@id" };
	const queryable: string[] = [];
	const disjointWith: string[] = [];
	let accessLevel: string | undefined;
	for (const clause of fields) {
		const storedM = clause.match(STORED_AT);
		if (storedM) {
			accessLevel = storedM[1];
			continue;
		}
		const withM = clause.match(/^with\s+(\S+)(?:\s+as\s+(\S+))?$/);
		if (withM) {
			const field = itemAt(withM, 1);
			const type = withM[2];
			const iri = REL_CONTEXT[field as TRel];
			if (!iri) throw new Error(`set of ${domain}: field "${field}" is not a known relation, use the JSON-LD form with an explicit @id`);
			const xsd = type ? XSD_FOR[type.toLowerCase()] : "";
			if (type && xsd === undefined) throw new Error(`set of ${domain}: unknown field type "${type}"`);
			context[field] = xsd ? { "@id": iri, "@type": xsd } : iri;
			queryable.push(field);
			continue;
		}
		const disjointM = clause.match(/^disjoint with\s+(\S+)$/);
		if (disjointM) {
			disjointWith.push(itemAt(disjointM, 1));
			continue;
		}
		const usedM = clause.match(/^used in\s+(\S+)$/);
		if (usedM) {
			context.usedIn = { "@id": REL_CONTEXT[LinkRelations.PART_OF.rel], range: usedM[1] };
			continue;
		}
		throw new Error(`set of ${domain}: unrecognized clause "${clause}" (expected "with <field> [as <type>]", "used in <Range>", "disjoint with <Type>" or "stored at <level>")`);
	}
	if (accessLevel === undefined)
		throw new Error(
			`set of ${domain}: the declaration doesn't state the storage level of its records. Add the clause "stored at <level>", where the level is one of ${AccessLevelSchema.options.join(", ")}.`,
		);
	return HypermediaContextSchema.parse({
		"@context": context,
		...(queryable.length ? { "@queryable": queryable } : {}),
		...(disjointWith.length ? { "@disjointWith": disjointWith } : {}),
		"@accessLevel": accessLevel,
	});
}

const extractValuesFromFragments = (valueFragments?: TFeatureStep[], fallback?: string) => {
	if (valueFragments?.length) {
		const innerChunks = valueFragments
			.map((fragment) => {
				const raw = fragment.in;
				const trimmed = raw.trim();
				if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
					return trimmed.slice(1, -1).trim();
				}
				return trimmed;
			})
			.filter(Boolean);
		const inner = innerChunks.join(" ").trim();
		if (!inner) {
			throw new Error("Set values cannot be empty");
		}
		return parseQuotedOrWordList(inner);
	}
	if (fallback) {
		return parseBracketedValues(fallback);
	}
	throw new Error("the set statement doesn't state its values; state them in brackets, such as [a b]");
};

const parseBracketedValues = (raw: string) => {
	const trimmed = raw.trim();
	const start = trimmed.indexOf("[");
	const end = trimmed.lastIndexOf("]");
	if (start === -1 || end === -1 || end <= start) {
		throw new Error("the set's values aren't in brackets; state them in brackets, such as [a b]");
	}
	const inner = trimmed.substring(start + 1, end).trim();
	return parseQuotedOrWordList(inner);
};

// ======== Helpers ========

/** Returns OK where the line states `set empty` and the variable is already set. */
async function shouldSkipEmpty(featureStep: TFeatureStep, term: string, shared: FeatureVariables): Promise<typeof OK | undefined> {
	if (!statedOptions(featureStep.action).includes(SET_OPTION.empty)) return undefined;
	const resolved = await shared.resolveVariable({ term, origin: Origin.var }, featureStep, undefined, { secure: true });
	return resolved.value !== undefined ? OK : undefined;
}

/** Sets a variable. Refuses a value its domain's schema rejects with the domain to open, which states the values the domain
 *  takes, and refuses any other failure with what failed and why. */
async function trySetVariable(
	shared: FeatureVariables,
	opts: { term: string; value: TStepValueValue; domain: string; origin: TOrigin; readonly?: boolean; secret?: boolean },
	provenance: TProvenanceIdentifier,
): Promise<TActionResult> {
	try {
		await shared.set({ term: opts.term, value: opts.value, domain: opts.domain, origin: opts.origin, readonly: opts.readonly, secret: opts.secret }, provenance);
		return OK;
	} catch (error) {
		if (error instanceof z.ZodError) {
			const domainKey = normalizeDomainKey(opts.domain);
			return actionNotOK(`the domain ${domainKey} rejects the value of ${opts.term}: ${errorDetail(error)}. Set a value the domain takes`, {
				remedy: typeCollectionRemedy(domainKey),
			});
		}
		return actionNotOK(`the variable ${opts.term} isn't set: ${errorDetail(error)}`);
	}
}
