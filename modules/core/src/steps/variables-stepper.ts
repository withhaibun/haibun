import * as z from "zod";

import type { TWorld } from "../lib/actuality/domains/world.js";
import { SAVED_DECLARATION_UPDATES } from "../lib/records/domains/saved-declaration-updates.js";
import { HYPERMEDIA, OK, Origin, TActionResult, TStepValue, type TOrigin } from "../lib/domains/protocol.js";
import {
	AStepper,
	IHasCycles,
	TFeatureStep,
	IStepperCycles,
	TStartScenario,
	provenanceFromFeatureStep,
	PREDICATE,
	declareSteps,
	declaredDomains,
	statedOptions,
	type TStepComparison,
} from "../lib/steps/domains/stepper.js";
import {
	nameRefusal,
	SetMembersSchema,
	STATEMENT_BINDING_PATTERN,
	VALUE_BINDING_PATTERN,
	VALUE_FORM,
	valueForm,
	valueRefusal,
	type TSetMembers,
} from "../lib/steps/domains/binding.js";
import { namesInBraces, templateOf } from "../lib/steps/domains/names.js";
import { textOfValue } from "../lib/steps/domains/value-text.js";
import { actionOK, actionNotOK, actionOKWithProducts, errorDetail, isRefusal, actionRefuted } from "../lib/domains/util.js";
import { DOMAIN_REFUSAL } from "../lib/domains/refusal.js";
import { REFUSAL_CAUSE } from "../lib/domains/refusal-terms.js";
import { parseDotPath } from "../lib/domains/dot-path.js";
import { evaluateSourceProperty, readInPlace, sourcePropertyOf, type TPropertyOperator, type TPropertyVerdict } from "../lib/domains/source-properties.js";
import { proveStatements, stepperContext } from "../lib/actuality/pipelines/step-dispatch.js";
import { FeatureVariables, notSetRefusal, statedValue } from "../lib/actuality/pipelines/feature-variables.js";
import { OBSCURED_VALUE } from "../lib/steps/domains/secrets.js";
import {
	DOMAIN_DOMAIN_NAME,
	DOMAIN_GLOB,
	DOMAIN_BINDING_NAME,
	DOMAIN_BINDING_VALUE,
	DOMAIN_TEXT,
	DOMAIN_VARIABLE_NAME,
	DOMAIN_VARIABLE_VALUE,
	DOMAIN_VERIFICATION_TIME,
	DOMAIN_HYPERMEDIA_DECLARATION,
	DOMAIN_LINK,
	DOMAIN_SET_MEMBERS,
	NameSchema,
	normalizeDomainKey,
	createEnumDomainDefinition,
	globSource,
	registeredDomain,
} from "../lib/domains/domains.js";
import { DOMAIN_URL_PARTS, ParsedUrlSchema, UrlPartsSchema } from "../lib/domains/url-parts.js";
import { WHOSE_OPERATOR, type TOrderingOperator } from "../lib/steps/domains/statement-ast.js";
import { isRecord } from "../lib/domains/json-text.js";
import { typeCollectionRemedy } from "../lib/domains/references.js";
import { Access } from "../lib/domains/resources.js";
import { declareDomain, originSource } from "../lib/domains/declared-at.js";
import {
	SAVED_DECLARATION_DOMAIN,
	SAVED_DECLARATION_LABEL,
	SAVED_DECLARATION_LEVEL,
	SavedDeclarationSchema,
	sameDeclaration,
	savedDeclarationDomainDefinition,
} from "../lib/domains/saved-declaration.js";
import { DECLARE_FIELD, TypeDeclarations, declaredTypeKey, unparsedRefusal, UnwrittenDeclarations } from "../lib/actuality/pipelines/declared-types.js";
import { statementOf } from "../lib/steps/pipelines/statement-asts.js";
import { recordTime } from "../lib/actuality/domains/record-time.js";
import { endOf, stateEnd, unelapsedRefusal, VerificationTimeSchema, type TVerificationTime } from "../lib/actuality/domains/verification-time.js";
import { TimeSchema } from "../lib/domains/value-schemas.js";
import { refusalError, refusedResult } from "../lib/transport/domains/rpc-wire.js";
import { WRITE_VERB } from "../lib/records/domains/unit.js";
import { AccessQuery } from "../lib/domains/access-levels.js";
import { VARIABLES_ACTIONS } from "./domains/variables-actions.js";
import { OUTSIDE_ACTION } from "@haibun/core/lib/domains/vocabularies.js";
import { MEDIA_TYPE } from "../lib/domains/media-types.js";

const clearVars = (vars: VariablesStepper) => async () => {
	await vars.getWorld().shared.clear();
};

/** The option of a set's declaration that orders its members by their position. */
const ORDERED = "ordered";

/** Whether a value is a refusal: a variable of the refusal domain, or a product a step returned as one. */
const ofRefusal = ({ domain, value }: TStepValue): boolean => domain === DOMAIN_REFUSAL || (isRecord(value) && value[HYPERMEDIA.TYPE] === DOMAIN_REFUSAL);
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
/** The refusal of a URL that doesn't parse, so it isn't read into its parts. */
export const notUrlRefusal = (url: string): string => `${url} isn't a URL, so it isn't read into its parts`;

/** The refusal of a variable whose value is unset, with the cause of the unset value. */
export const unsetVariableRefusal = (term: string, detail: string): string => `the variable ${term} isn't set: ${detail}`;

/** The refusal of a comparison of `term`, which has no value for the reason `reason`, with the line that states that it has none. */
export const unsetComparedRefusal = (term: string, reason: string): string =>
	`${reason}. Set it before this line, or state that it isn't set with \`not that variable ${term} exists\``;
/** The refusal of a variable that isn't set and isn't held by the environment either. */
export const variableUnsetEnvRefusal = (term: string): string => `the variable ${term} isn't set, and the environment doesn't hold it`;

/** The refusal of a comparison of a variable whose domain doesn't order its values. */
export const unorderedDomainRefusal = (domainKey: string, term: string): string =>
	`the domain ${domainKey} of ${term} doesn't order its values; compare a variable of an ordered set, a number or a date`;

/** The refusal of a comparison with the time of verification of a variable that holds no time. */
export const notTimeRefusal = (term: string): string => `${term} isn't an ISO 8601 date and time with its offset, so it isn't compared with the time of verification`;

/** The refusal of a comparison that a time is still to come by the time of verification, where it has passed. */
export const elapsedSaid = (term: string, ends: Date, { at }: TVerificationTime): string =>
	`the time ${term} states ended at ${ends.toISOString()}, by the time of verification, ${at}`;

/** The start of the refusal of a value that a domain rejects for a variable, which the refusal's detail completes. */
export const domainRejectsValueLead = (domainKey: string, term: string): string => `the domain ${domainKey} rejects the value of ${term}: `;

/** The remedy that completes a refusal of a value a domain rejects. */
export const VALUE_TAKEN_REMEDY = "State a value the domain takes";

/** The refusal of a value that the domain `domainKey` rejects for the variable `term`, with the domain to open, which states the values it takes. */
const rejectedValue = (term: string, domainKey: string, error: z.ZodError) => ({
	refused: { cause: REFUSAL_CAUSE.invalid, field: "value", issue: `${domainRejectsValueLead(domainKey, term)}${errorDetail(error)}. ${VALUE_TAKEN_REMEDY}` },
	remedy: typeCollectionRemedy(domainKey),
});

/** The refusal of a name whose statement fails, with why it does. */
export const statementFailedRefusal = (name: string, detail: string): string => `${name} isn't bound, since its statement failed: ${detail}`;

/** The refusal of a name whose statement doesn't return products. */
export const withoutProductsRefusal = (name: string): string => `${name} isn't bound, since its statement doesn't return products; state one that does`;

/** The domain of the name a line binds. A call states the name as data, which doesn't hold a name in braces. */
const bindingNameDomain = declareDomain({
	selectors: [DOMAIN_BINDING_NAME],
	schema: z.string().superRefine((name, ctx) => {
		const refused = nameRefusal(name);
		if (refused !== undefined || namesInBraces(name).length > 0) ctx.addIssue(refused ?? "holds a name in braces, which a call states as its value");
	}),
	coerce: ({ value }) => NameSchema.parse(value),
	written: true,
	filled: true,
	refuses: (term) => nameRefusal(term),
	description: "The name a line binds: one word or several, in which each {name} is filled by its value",
});

/** The domain of the value a line binds a name to. A value in quotes is a text, and one without quotes is held to the forms a line writes a value in. */
const bindingValueDomain = declareDomain({
	selectors: [DOMAIN_BINDING_VALUE],
	schema: z.unknown(),
	takesAny: true,
	holdsConnectives: (term) => valueForm(term)?.form === VALUE_FORM.list,
	refuses: (term, steppers, origin) =>
		origin === Origin.defined ? valueRefusal(term, (written) => steppers.some((stepper) => declaredDomains(stepper).some(({ names }) => names?.(written) === true))) : undefined,
	description: "The value a line binds a name to: a text in quotes, a number, a list of them, a domain's text, JSON, a sum, or another name. The step receives it with its domain.",
});

/** The domain of the members a declaration gives a set. */
const setMembersDomain = declareDomain({
	selectors: [DOMAIN_SET_MEMBERS],
	descriptionMedia: MEDIA_TYPE.markdown,
	schema: SetMembersSchema,
	written: true,
	filled: true,
	holdsConnectives: (term) => SetMembersSchema.safeParse(term).success,
	refuses: (term) => {
		const { error } = SetMembersSchema.safeParse(term);
		return error === undefined ? undefined : errorDetail(error);
	},
	description: "A set's members, as written in the line: texts in quotes or numbers, or the names of declared sets whose members it takes, with `and` between them",
});

const mismatch = (term: string, held: TStepValue, compared: unknown, comparedWith: TStepValue) =>
	`${term} is ${JSON.stringify(statedValue(held.value, held.secret))}, not ${JSON.stringify(statedValue(compared, comparedWith.secret))}`;

const cycles = (variablesStepper: VariablesStepper): IStepperCycles => ({
	startFeature: clearVars(variablesStepper),
	startScenario: async ({ scopedVars }: TStartScenario) => {
		variablesStepper.getWorld().shared = await FeatureVariables.carrying(variablesStepper.getWorld(), await scopedVars.carried());
	},
	getConcerns: () => ({
		updates: SAVED_DECLARATION_UPDATES,
		phrases: {
			given: "given as",
			givenProducts: "given as the products of",
			declareSet: "declare set as",
			declareType: "declare type by",
			parseUrl: "parse URL",
			showVars: "show vars",
			is: "variable is",
			isLessThan: "variable is less than",
			isMoreThan: "variable is more than",
			exists: "variable exists",
			contains: "variable contains",
			showVar: "show var",
			isIn: "is in",
			matches: "matches with",
		},
		domains: [
			declareDomain({ selectors: [DOMAIN_VARS_SNAPSHOT], schema: VarsSnapshotSchema, description: "Snapshot of feature variables", ui: { summary: varsSummary } }),
			declareDomain({ selectors: [DOMAIN_VAR_SNAPSHOT], schema: VarSnapshotSchema, description: "Snapshot of a single variable", ui: { summary: varSummary } }),
			declareDomain({ selectors: [DOMAIN_URL_PARTS], schema: UrlPartsSchema, description: "A URL's parts, as the URL Standard names them, with each query parameter by its name" }),
			savedDeclarationDomainDefinition,
			bindingNameDomain,
			bindingValueDomain,
			setMembersDomain,
		],
	}),
});

class VariablesStepper extends AStepper implements IHasCycles {
	description = "Bind names to values, read and compare them, and declare sets and types";

	cycles = cycles(this);
	steppers: AStepper[] = [];
	async setWorld(world: TWorld, steppers: AStepper[]) {
		this.world = world;
		this.steppers = steppers;
		await Promise.resolve();
	}
	steps = declareSteps({
		given: {
			descriptionMedia: MEDIA_TYPE.markdown,
			contract: { actionType: OUTSIDE_ACTION.control, changes: [] },
			readsQualifiers: ["atAccess", "atStore"],
			gwta: VALUE_BINDING_PATTERN,
			// C-DECISION: a text that reads as a statement is the statement `givenProducts` proves. A variable of the same words is written in backticks.
			fallback: true,
			description:
				"Binds the name to a value for the lines after it. The value is a text in quotes, whose `{name}` places are filled, a number, texts or numbers with `and` between them, a text of a domain, as `Levels:\"info\"`, a page's target, JSON, a count of `random characters`, another name, `x + n` or `x - n`, or `the value after x`, the next member of the ordered set of x, which stays at the last member. It refuses where a name isn't set, a value it adds isn't a number, or the domain rejects the value.",
			action: ({ what, value }, featureStep) => this.bind(what, value, featureStep),
		},
		givenProducts: {
			contract: { actionType: OUTSIDE_ACTION.control, changes: [] },
			readsQualifiers: ["atAccess", "atStore"],
			gwta: STATEMENT_BINDING_PATTERN,
			description:
				"Proves the statement and binds the name to the products it returns, whose fields a line reads by a path. It refuses where the statement fails or doesn't return products.",
			action: async ({ what, statement }, featureStep) => {
				const result = await proveStatements(stepperContext(this.getWorld(), this.steppers), featureStep, statement);
				if (!result.ok) return { ...result, errorMessage: statementFailedRefusal(what, result.errorMessage) };
				if (result.products === undefined) return actionNotOK(withoutProductsRefusal(what));
				await this.getWorld().shared.setJSON(what, result.products, Origin.var, featureStep);
				return actionOK();
			},
		},
		declareSet: {
			descriptionMedia: MEDIA_TYPE.markdown,
			capability: VARIABLES_ACTIONS.declareSet,
			contract: { actionType: OUTSIDE_ACTION.control, changes: [] },
			gwta: `declare( ${ORDERED})? set {domain: ${DOMAIN_DOMAIN_NAME}} as {members: ${DOMAIN_SET_MEMBERS}}`,
			description:
				"Registers a set of the stated texts and numbers, or of the members of the sets it names, so a value of it is one of them. An `ordered set` orders its members by their position. It refuses where the name is already registered or a set it names isn't declared.",
			action: ({ domain, members }, featureStep) => this.declareSet(domain, members, featureStep),
		},
		declareType: {
			capability: VARIABLES_ACTIONS.declareType,
			contract: { products: SAVED_DECLARATION_DOMAIN, written: WRITE_VERB.merge, changes: [] },
			onWritten: (products) => this.#unwritten.apply(products),
			gwta: `declare type {domain: ${DOMAIN_DOMAIN_NAME}} by {spec: ${DOMAIN_HYPERMEDIA_DECLARATION}}`,
			description:
				"Registers the domain as a persisted hypermedia domain from the declaration, a JSON-LD context or its prose shorthand, deriving its topology and schema, and the declared types that don't share a record with it, and saves the line as a saved declaration, which each feature's start declares again after a restart. It refuses where the domain is already registered from another line or origin, the declaration doesn't parse or it names a type that isn't declared.",
			action: ({ domain, spec }, featureStep) => this.declareSavedType(domain, spec, featureStep),
		},
		parseUrl: {
			descriptionMedia: MEDIA_TYPE.markdown,
			gwta: `parse URL {url: ${DOMAIN_LINK}}`,
			description:
				"Reads a URL into its parts, as the URL Standard names them: its href, origin, protocol, host, hostname, port, pathname, search and hash, and each query parameter by its name. `given {what} as parse URL {url}` holds them, so a line reads a parameter a redirect carries. Refuses text that isn't a URL.",
			refutedByRead: true,
			contract: { actionType: OUTSIDE_ACTION.control, products: DOMAIN_URL_PARTS, changes: [] },
			action: ({ url }) => {
				const parsed = ParsedUrlSchema.safeParse(url);
				return parsed.success ? actionOKWithProducts(parsed.data) : actionRefuted(notUrlRefusal(url));
			},
		},
		showVars: {
			gwta: "show vars",
			description: "Returns every feature variable and its value.",
			readsRecordsAt: Access.confidential,
			contract: { products: DOMAIN_VARS_SNAPSHOT },
			action: async () => {
				const vars = Object.fromEntries(Object.entries(await this.getWorld().shared.all()).map(([key, variable]) => [key, variable.value]));
				return actionOKWithProducts({ vars });
			},
		},
		is: {
			refutedByRead: true,
			readsRecordsAt: Access.confidential,
			contract: {},
			gwta: `variable {what: ${DOMAIN_VARIABLE_NAME}} is {value: ${DOMAIN_VARIABLE_VALUE}}`,
			compares: COMPARES.is,
			// The value of this pattern takes the words of `is less than` and `is more than` too, whose steps take their lines.
			fallback: true,
			description:
				"Holds where the variable's value equals the value, comparing them by the variable's domain, and is refuted where they differ. It is unknown where the variable isn't set.",
			action: async ({ what: term, value }, featureStep) => {
				const inPlace = await this.inPlace(featureStep, term, COMPARES.is.operator, String(value.value));
				if (inPlace !== undefined) return inPlace.matches ? OK : actionRefuted(`the value of ${term} isn't ${JSON.stringify(String(value.value))}, ${readInPlace(inPlace)}`);
				const resolved = await this.named(term, Origin.defined, featureStep, { secure: true });
				if (resolved.value === undefined || (resolved.origin !== Origin.var && resolved.origin !== Origin.env)) {
					return this.unset(term, featureStep);
				}

				const domainKey = normalizeDomainKey(resolved.domain);
				const compareVal = this.compared(term, domainKey, value);
				return JSON.stringify(resolved.value) === JSON.stringify(compareVal) ? OK : actionRefuted(mismatch(term, resolved, compareVal, value));
			},
		},
		isLessThan: {
			refutedByRead: true,
			readsRecordsAt: Access.confidential,
			contract: {},
			gwta: `variable {what: ${DOMAIN_VARIABLE_NAME}} is less than {value: ${DOMAIN_VARIABLE_VALUE}}`,
			compares: COMPARES.lessThan,
			readsQualifiers: ["asOf"],
			descriptionMedia: MEDIA_TYPE.markdown,
			description:
				"Holds where the order of the variable's domain puts its value before the value, precedes(D, x, v): an ordered set's order, a number's or a date's. The value may be `the time of verification`, or a time before it, such as `P14D before the time of verification`: a time that hasn't passed by then is unknown, and its refusal states when it passes.",
			action: ({ what, value }, featureStep) => this.ordered(featureStep, what, value, COMPARES.lessThan.operator),
		},
		isMoreThan: {
			refutedByRead: true,
			readsRecordsAt: Access.confidential,
			contract: {},
			gwta: `variable {what: ${DOMAIN_VARIABLE_NAME}} is more than {value: ${DOMAIN_VARIABLE_VALUE}}`,
			compares: COMPARES.moreThan,
			readsQualifiers: ["asOf"],
			descriptionMedia: MEDIA_TYPE.markdown,
			description:
				"Holds where the order of the variable's domain puts the value before its value, precedes(D, v, x): an ordered set's order, a number's or a date's. The value may be `the time of verification`, or a time before it, such as `P14D before the time of verification`.",
			action: ({ what, value }, featureStep) => this.ordered(featureStep, what, value, COMPARES.moreThan.operator),
		},
		exists: {
			readsRecordsAt: Access.confidential,
			contract: {},
			gwta: `variable {what: ${DOMAIN_VARIABLE_NAME}} exists`,
			description: "Holds where the variable is set, or the environment holds a variable of the same name, and refuses otherwise.",
			action: async ({ what: term }, featureStep) => {
				const inPlace = await this.inPlace(featureStep, term, "exists", undefined);
				if (inPlace !== undefined) return inPlace.matches ? OK : actionRefuted(`${term} isn't there, ${readInPlace(inPlace)}`);
				// Dot-path aware: matches the resolution used by `matches`, `show var`, and
				// every other variable-consuming step. Without this, `variable
				// foo.bar exists` fails even when `foo` is a JSON-stored object whose
				// `bar` key is defined, contradicting the rest of the variables-stepper.
				const resolved = await this.named(term, Origin.var, featureStep);
				if (resolved.value !== undefined) return OK;
				return this.getWorld().shared.environmentVariable(term) !== undefined ? OK : actionRefuted(variableUnsetEnvRefusal(term));
			},
		},
		contains: {
			refutedByRead: true,
			readsRecordsAt: Access.confidential,
			contract: {},
			gwta: `variable {what: ${DOMAIN_VARIABLE_NAME}} contains {text: ${DOMAIN_TEXT}}`,
			compares: COMPARES.contains,
			description:
				"Holds where the variable's text holds the text. Where the variable names a value too large to carry, such as a file path, its domain's reader supplies the text from the source. It is refuted where the variable's text doesn't hold the text, and unknown where the variable isn't set.",
			action: async ({ what: term, text }, featureStep) => {
				const inPlace = await this.inPlace(featureStep, term, COMPARES.contains.operator, text);
				if (inPlace !== undefined) return inPlace.matches ? OK : actionRefuted(`the value of ${term} doesn't hold "${text}", ${readInPlace(inPlace)}`);
				const resolved = await this.named(term, Origin.defined, featureStep, { secure: true });
				if (resolved.value === undefined || (resolved.origin !== Origin.var && resolved.origin !== Origin.env)) return this.unset(term, featureStep);
				const haystack = typeof resolved.value === "string" ? resolved.value : JSON.stringify(resolved.value);
				return haystack.includes(text) ? OK : actionRefuted(`the value of ${term} doesn't hold "${text}"`);
			},
		},
		showVar: {
			gwta: `show var {what: ${DOMAIN_VARIABLE_NAME}}`,
			description: "Returns the variable's value and domain, and marks it a secret where it is one. It returns the variable with an undefined value where it isn't set.",
			readsRecordsAt: Access.confidential,
			contract: { products: DOMAIN_VAR_SNAPSHOT },
			action: async ({ what: term }, featureStep) => {
				const shared = this.getWorld().shared;
				const stepValue = await this.named(term, Origin.defined, featureStep);
				const isSecret = shared.isSecret(term) || stepValue.secret === true;

				if (stepValue.value === undefined) {
					this.getWorld().eventLogger.info(`${term} is undefined`);
					return actionOKWithProducts({ term, value: undefined, domain: stepValue.domain });
				}
				return actionOKWithProducts({ term, value: stepValue.value, domain: stepValue.domain, secret: isSecret });
			},
		},
		isIn: {
			refutedByRead: true,
			readsRecordsAt: Access.confidential,
			contract: {},
			gwta: `{value: ${DOMAIN_VARIABLE_VALUE}} is in {domain: ${DOMAIN_DOMAIN_NAME}}`,
			predicate: PREDICATE.memberOf,
			// A quantifier's line, such as every x in D is S, matches this pattern too, and a quantifier takes the line.
			fallback: true,
			description:
				"Holds where the value is a member of the set the name names: an item of the list a line binds it to, or a member of the declared set: member_of(V, D). It is unknown where the name names no set.",
			action: async ({ value, domain }) => {
				const set = await this.getWorld().shared.setMembers(domain);
				if (isRefusal(set)) return actionNotOK(set.refused);
				const text = textOfValue(value.value);
				return set.members.map(textOfValue).includes(text) ? OK : actionRefuted(`"${String(statedValue(text, value.secret))}" is not in ${domain}`);
			},
		},
		// Pattern matching: glob-style patterns for human-readable matching
		// Usage: matches {host} with "*.wikipedia.org"
		//        matches {path} with "/api/*"
		//        matches {name} with "*test*"
		// Supports * as wildcard (matches any characters)
		matches: {
			descriptionMedia: MEDIA_TYPE.markdown,
			refutedByRead: true,
			readsRecordsAt: Access.confidential,
			contract: {},
			gwta: `matches {value: ${DOMAIN_VARIABLE_VALUE}} with {pattern: ${DOMAIN_GLOB}}`,
			description:
				"Holds where the value matches the glob pattern, with a `*` wildcard and the pattern's placeholders filled by their values. A list matches where one of its items does. It refuses where the value doesn't match the pattern, and a refusal, whose cause a feature reads as fields.",
			action: async ({ value, pattern }, featureStep) => {
				if (ofRefusal(value)) return actionNotOK(`${value.term} is a refusal, which states its cause as fields: read variable ${value.term}.cause and the cause's fields`);
				const actualPattern = String(pattern.value);
				const statedPattern = String(statedValue(actualPattern, pattern.secret));
				const glob = new RegExp(globSource(actualPattern), "s");
				// Where the value is named, and not a text, and names a source property that evaluates the match in place, the value isn't read into Node.
				if (value.origin !== Origin.quoted) {
					const inPlace = await this.inPlace(featureStep, value.term, "matches", actualPattern);
					if (inPlace !== undefined) return inPlace.matches ? OK : actionRefuted(`the value of ${value.term} doesn't match "${statedPattern}", ${readInPlace(inPlace)}`);
				}
				const textOf = (item: unknown) => (typeof item === "string" ? item : JSON.stringify(item));
				// A list matches where one of its items does, each read as its own text.
				if (Array.isArray(value.value)) {
					if (value.value.some((item) => glob.test(textOf(item)))) return OK;
					return actionRefuted(`the ${value.value.length} items of the list don't match pattern "${statedPattern}"`);
				}
				const actual = textOf(value.value);
				return glob.test(actual) ? OK : actionRefuted(`"${String(statedValue(actual, value.secret))}" does not match pattern "${statedPattern}"`);
			},
		},
	});

	/** The result of a comparison of `term`, which isn't set or names a field its value doesn't hold: unknown, since there is no value to compare. */
	private async unset(term: string, featureStep: TFeatureStep): Promise<TActionResult> {
		return actionNotOK(unsetComparedRefusal(term, await this.getWorld().shared.unsetReason(term, featureStep)));
	}

	/** Holds where `holds` reads the order of the variable's domain between its value and the value: below zero where the order
	 *  puts the variable's value first. Unknown where the variable isn't set or its domain doesn't order its values, so the negation of a comparison that isn't made isn't proved. */
	private async ordered(featureStep: TFeatureStep, term: string, value: TStepValue, operator: keyof typeof ORDER_HOLDS): Promise<TActionResult> {
		if (value.domain === DOMAIN_VERIFICATION_TIME) return this.elapsed(featureStep, term, VerificationTimeSchema.parse(value.value), operator);
		const inPlace = await this.inPlace(featureStep, term, operator, String(value.value));
		if (inPlace !== undefined) return inPlace.matches ? OK : actionRefuted(`the order of ${term} and ${JSON.stringify(String(value.value))} differs, ${readInPlace(inPlace)}`);
		const stored = await this.named(term, Origin.var, featureStep, { secure: true });
		if (stored.value === undefined) return this.unset(term, featureStep);
		const domainKey = normalizeDomainKey(stored.domain);
		const domain = registeredDomain(this.getWorld().domains, domainKey, `the value of ${term}`);
		if (domain.comparator === undefined) return actionNotOK(unorderedDomainRefusal(domainKey, term));
		const left = domain.coerce({ ...stored, domain: domainKey });
		const right = this.compared(term, domainKey, value);
		return ORDER_HOLDS[operator](domain.comparator(left, right)) ? OK : actionRefuted(mismatch(term, { ...stored, value: left }, right, value));
	}

	/** The value of the variable `name`, a name a line's term was filled to or a call states, so a name in braces that it holds is text and isn't filled again. */
	private named(name: string, origin: TOrigin, featureStep: TFeatureStep, options?: { secure: boolean }): Promise<TStepValue> {
		return this.getWorld().shared.resolveVariable({ term: templateOf(name), origin }, featureStep, options);
	}

	/** The value a comparison states for the variable `term`, as a value of the variable's domain. Throws the refusal of one the domain rejects, so the comparison is unknown. */
	private compared(term: string, domainKey: string, { value }: TStepValue): unknown {
		try {
			return registeredDomain(this.getWorld().domains, domainKey, `the value of ${term}`).coerce({ term, value: textOfValue(value), domain: domainKey, origin: Origin.quoted });
		} catch (error) {
			throw error instanceof z.ZodError ? refusalError(rejectedValue(term, domainKey, error)) : error;
		}
	}

	/** Compares the time a variable holds, and the period after it where the comparison states one, with the time of verification. That it has passed is proved once it has and
	 *  unknown until then, and that it hasn't is proved until then and refuted after. A value that isn't set or isn't a time is unknown. */
	private async elapsed(featureStep: TFeatureStep, term: string, verified: TVerificationTime, operator: keyof typeof ORDER_HOLDS): Promise<TActionResult> {
		const stored = await this.named(term, Origin.var, featureStep, { secure: true });
		if (stored.value === undefined) return this.unset(term, featureStep);
		const stated = stored.value instanceof Date ? stored.value.toISOString() : stored.value;
		const time = TimeSchema.safeParse(stated);
		if (!time.success) return actionNotOK(notTimeRefusal(term));
		const ends = endOf(new Date(time.data), verified);
		stateEnd(ends, verified);
		if (ORDER_HOLDS[operator](ends.getTime() - Date.parse(verified.at))) return OK;
		const refusal = unelapsedRefusal(ends, verified);
		return operator === COMPARES.lessThan.operator ? refusedResult(refusal) : actionRefuted(elapsedSaid(term, ends, verified));
	}

	/** Checks a comparison of a variable's source property in place, where the property's domain declares an evaluator for
	 *  the operator and the term paths into the value; undefined where it doesn't, so the caller reads the value. */
	private async inPlace(featureStep: TFeatureStep, term: string, operator: TPropertyOperator, expected: unknown): Promise<TPropertyVerdict | undefined> {
		const { baseName, pathSegments } = parseDotPath(term);
		if (pathSegments.length === 0) return undefined;
		const base = await this.named(baseName, Origin.defined, featureStep, { secure: true });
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

	/** Binds the name `term` to a value of its domain. Refuses a value the domain's schema rejects with the domain to open, which states the values the domain takes,
	 *  and any other failure with why. */
	private async bind(term: string, { value, domain, secret }: TStepValue, featureStep: TFeatureStep): Promise<TActionResult> {
		try {
			await this.getWorld().shared.set({ term, value: textOfValue(value), domain, origin: Origin.var, secret }, provenanceFromFeatureStep(featureStep));
			return OK;
		} catch (error) {
			if (!(error instanceof z.ZodError)) return actionNotOK(unsetVariableRefusal(term, errorDetail(error)));
			return refusedResult(rejectedValue(term, normalizeDomainKey(domain), error));
		}
	}

	/** Registers the set `domain` with the members its line states, or with those of the declared sets its line names, each once. */
	private declareSet(domain: string, members: TSetMembers, featureStep: TFeatureStep): TActionResult {
		const declarations = new TypeDeclarations(this.getWorld());
		try {
			const domainKey = normalizeDomainKey(domain);
			const registered = declarations.registeredRefusal(domainKey);
			if (registered !== undefined) return registered;
			const values = "values" in members ? [...members.values] : [...new Set(members.sets.flatMap((name) => this.declaredMembers(name, domainKey)))];
			const definition = createEnumDomainDefinition({ name: domainKey, values, ordered: statedOptions(featureStep.action).includes(ORDERED) });
			declarations.define({ ...definition, origin: declarations.originOf(featureStep) });
			return OK;
		} catch (error) {
			return unparsedRefusal(DECLARE_FIELD.members, error);
		}
	}

	/** The members of the declared set `name`, which the set `into` takes. Throws where no domain of that name lists its values. */
	private declaredMembers(name: string, into: string): readonly string[] {
		const { values } = registeredDomain(this.getWorld().domains, normalizeDomainKey(name), `the set ${into}`);
		if (values === undefined) throw new Error(notSetRefusal(name));
		return values;
	}

	/** The types whose declarations dispatch hasn't written yet. */
	readonly #unwritten = new UnwrittenDeclarations();

	/** Returns the saved declaration of the persisted type `domain` from its declaration `spec`, which dispatch writes, so a restart declares
	 *  the type again. The type registers once it is written. The type a saved declaration declared again as the feature started is the same declaration where this
	 *  step states the same line at the same origin, and returns the held record. */
	private async declareSavedType(domain: string, spec: string, featureStep: TFeatureStep): Promise<TActionResult> {
		const world = this.getWorld();
		const declarations = new TypeDeclarations(world);
		const origin = declarations.originOf(featureStep);
		const statements = [{ statement: statementOf(featureStep, world.domains), line: featureStep.in }];
		const id = declaredTypeKey(domain);
		const held = await world.shared.getStore().readRecord({ label: SAVED_DECLARATION_LABEL, schema: SavedDeclarationSchema }, id, AccessQuery.all);
		if (held !== undefined && world.domains[id] !== undefined && sameDeclaration(held, { origin, statements })) return actionOKWithProducts(held);
		const checked = await declarations.checked(domain, spec, origin);
		if ("ok" in checked) return checked;
		const declaration = { id, statements, origin, ...originSource(origin), generatedAtTime: recordTime(world), accessLevel: SAVED_DECLARATION_LEVEL };
		return actionOKWithProducts(this.#unwritten.hold(declaration, () => declarations.define(checked.definition)));
	}
}

export default VariablesStepper;
