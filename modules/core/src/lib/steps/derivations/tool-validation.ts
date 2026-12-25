import * as z from "zod";
import type { TFeatureStep, TStepperStep } from "../domains/stepper.js";
import type { TWorld } from "../../actuality/domains/world.js";
import { Origin, productData, type THypermediaProducts, type TSeqPath } from "../../domains/protocol.js";
import { normalizeDomainKey, registeredDomain } from "../../domains/domains.js";
import type { StepTool } from "../pipelines/step-registry.js";
import { errorDetail } from "../../domains/util.js";
import { fieldRefusal, type TCausedRefusal } from "../../domains/refusal-terms.js";
import { parseRefused } from "../../transport/domains/rpc-wire.js";
import { contractProducts } from "../domains/contract.js";

/** The maximum length in characters of a value that a refusal repeats as written. A refusal states the length of a longer
 *  value. A file's bytes are one such value. */
const STATED_VALUE_CHARS = 200;
const statedValue = (value: unknown): string => {
	// JSON.stringify returns undefined for undefined, a function or a symbol, which its declaration doesn't state.
	const written = (JSON.stringify(value) as string | undefined) ?? String(value);
	return written.length > STATED_VALUE_CHARS ? `${written.length} characters` : written;
};

/** The issue of a parameter its step's pattern requires, where a call's input lacks it. */
export const REQUIRED_ISSUE = "required";
/** The issue of a key a call's input holds, where the step's pattern doesn't declare it. */
export const undeclaredIssue = (pattern: string): string => `the pattern \`${pattern}\` doesn't declare it`;

/** The statement that a call's input lacks a parameter its pattern requires. */
export const requiredParameterSaid = (key: string): string => `"${key}": ${REQUIRED_ISSUE}`;

/** The statement that a call's input holds a key its step's pattern doesn't declare. */
export const undeclaredParameterSaid = (key: string, pattern: string): string => `"${key}": ${undeclaredIssue(pattern)}`;

/** The opening of the statement of a parameter's value that its domain refuses, which states the parameter and the value. */
export const refusedParameterLead = (key: string, value: unknown): string => `"${key}" (value: ${statedValue(value)})`;

/** The statement of a parameter's value that its domain refuses, which states the value and the reason its domain gives. */
export const refusedParameterSaid = (key: string, value: unknown, reason: string): string => `${refusedParameterLead(key, value)}: ${reason}`;

/** The opening of the refusal of a call's input, which names the method. */
export const invalidInputLead = (method: string): string => `${method} validation failed`;

/** The refusal of a call's input, which names the method, the caller and each statement of what the input lacks or refuses. */
export const invalidInputRefusal = (method: string, fromSeqPath: TSeqPath, statements: readonly string[]): string =>
	`${invalidInputLead(method)} (caller: [${fromSeqPath.join(".")}]): ${statements.join(", ")}`;

/** The error of a call whose input its step doesn't accept: `refusal` names the first field the input lacks or its domain refuses, which the call's own caller corrects,
 *  and the message names each one. A step that makes such a call fails with the message, since its caller stated no such field. */
export class InvalidInput extends Error {
	constructor(
		readonly refusal: TCausedRefusal,
		message: string,
	) {
		super(message);
	}
}

/**
 * Returns a call's input as the domain of each parameter takes it. Each value is validated by its domain's schema as registered
 * when the call arrives, and the domain then coerces it, as it coerces a feature line's value. A statement stays its line or its
 * stated statement, which the call's step parses as the call arrives (`validatedFeatureStep`). Each domain's schema accepts the forms of
 * its value that a feature line may give, so a call may give them too. Throws `InvalidInput` where the input lacks a parameter or a
 * domain refuses a value, whose message names every required parameter the input doesn't hold, every key the step's pattern doesn't declare and
 * every refused value, so an action receives only what its pattern declares.
 */
export function validateToolInput(fromSeqPath: TSeqPath, tool: StepTool, input: Record<string, unknown>, domains: TWorld["domains"]): Record<string, unknown> {
	const { method, pattern, inputSchema } = tool.descriptor;
	const validated: Record<string, unknown> = {};
	const refusals: { said: string; refusal: TCausedRefusal }[] = inputSchema.required.flatMap((key) =>
		input[key] === undefined ? [{ said: requiredParameterSaid(key), refusal: fieldRefusal(key, REQUIRED_ISSUE) }] : [],
	);

	for (const [key, value] of Object.entries(input)) {
		if (!(key in inputSchema.properties)) {
			refusals.push({ said: undeclaredParameterSaid(key, pattern), refusal: fieldRefusal(key, undeclaredIssue(pattern)) });
			continue;
		}
		const domainKey = tool.paramDomainKeys.get(key);
		// A remote host's tool doesn't hold its parameters' domains in this process, so the host validates its values.
		if (domainKey === undefined) {
			validated[key] = value;
			continue;
		}
		const domain = registeredDomain(domains, domainKey, `${method}: parameter "${key}"`);
		const result = domain.schema.safeParse(value);
		if (!result.success) {
			refusals.push({ said: refusedParameterSaid(key, value, errorDetail(result.error)), refusal: parseRefused(result.error, [key]) });
			continue;
		}
		validated[key] = domain.coerce({ value: result.data, domain: domainKey, term: key, origin: Origin.defined });
	}

	const [first] = refusals;
	if (first !== undefined)
		throw new InvalidInput(
			first.refusal,
			invalidInputRefusal(
				method,
				fromSeqPath,
				refusals.map(({ said }) => said),
			),
		);

	return validated;
}

/** The step whose domain holds the products. `passedOn` is true where it is a statement's step whose products another
 *  step returns as its own. */
type TAnsweringStep = { stepperName: string; actionName: string; step: TStepperStep; passedOn: boolean };

/** The step whose domain holds a step's products. That step is the step itself, unless its contract names the statement
 *  whose products it returns. Such a step returns the products of the statement it ran, which the domain of that
 *  statement's last step holds, as `featureStep` holds the statement's parsed steps, since the last step's result is the one the step
 *  returns. Returns an error message where `featureStep` doesn't hold a statement for that parameter. */
function answeringStep(stepperName: string, actionName: string, stepDef: TStepperStep, featureStep: TFeatureStep): TAnsweringStep | string {
	const { of } = contractProducts(stepDef);
	if (of === undefined) return { stepperName, actionName, step: stepDef, passedOn: false };
	// Only the last statement is read, since its result is the one the step returns.
	const ran = featureStep.statements.get(of)?.at(-1);
	if (!ran) return `step ${stepperName}.${actionName} passes on the products of {${of}}, which doesn't hold a statement; state a step in it`;
	return { stepperName: ran.action.stepperName, actionName: ran.action.actionName, step: ran.action.step, passedOn: true };
}

/** The field a schema's issue names, or the products themselves where the issue names the whole value. */
const pathSaid = (path: readonly PropertyKey[]): string => (path.length === 0 ? "(root)" : path.map(String).join("."));

/** The statement that a step's products fail the domain they are validated against, which precedes the issues the domain states. */
export const PRODUCTS_FAILED_SCHEMA_SAID = "products failed schema validation";

/** The refusal of a step's products that its domain doesn't validate, which lists each issue the domain states. */
export const productsFailedSchemaRefusal = (named: string, issues: string): string => `${named} ${PRODUCTS_FAILED_SCHEMA_SAID}: ${issues}`;

/** The refusal of a step that returns products where it names no domain for them. */
export const productsWithoutDomainRefusal = (named: string): string => `${named} returned products and doesn't name a domain for them`;

/** The statement that a step passes on the products of the step it names, which the refusal of its products states. */
export const passingOnSaid = (stepperName: string, actionName: string): string => `passing on ${stepperName}.${actionName}`;

/**
 * Validates a step's products against the domain that holds them. That domain is the one the step's contract names. A
 * step that returns its statement's products takes the domain that the statement's last step names. A step that passes on
 * the products of another such step doesn't validate them again, since that step validated them. A reading that doesn't name a domain, such as
 * `A and B` or a quantifier, returns the products of the statement it proved last, which that statement's step validated. Any other step that
 * doesn't name a domain fails validation where it returns products.
 */
export function validateProducts(
	stepperName: string,
	actionName: string,
	stepDef: TStepperStep,
	domains: TWorld["domains"],
	products: THypermediaProducts | undefined,
	featureStep: TFeatureStep,
): string | undefined {
	const answering = answeringStep(stepperName, actionName, stepDef, featureStep);
	if (typeof answering === "string") return answering;
	if (answering.passedOn && contractProducts(answering.step).of !== undefined) return undefined;
	const named = `step ${stepperName}.${actionName}${answering.passedOn ? ` ${passingOnSaid(answering.stepperName, answering.actionName)}` : ""}`;
	const schema = resolveOutputSchema(answering.stepperName, answering.actionName, answering.step, domains);
	if (!schema) return products === undefined || answering.step.reading !== undefined ? undefined : productsWithoutDomainRefusal(named);
	if (products === undefined) return `${named} declared an output schema but its action didn't return products`;
	// A statement step's products carry the markers its dispatch added. productData removes them, since they aren't part
	// of the domain.
	const result = schema.safeParse(answering.passedOn ? productData(products) : products);
	if (result.success) return undefined;
	return productsFailedSchemaRefusal(named, result.error.issues.map((i) => `${pathSaid(i.path)} ${i.message}`).join("; "));
}

/**
 * Resolve a step's output schema from the domains its contract names. A domain uses a registered domain's schema. A map
 * of fields builds an object schema with one field for each named domain. A statement's products don't resolve a schema
 * of their own, since each line's statement names its domain. Returns undefined for a step that doesn't name a domain.
 */
export function resolveOutputSchema(stepperName: string, stepName: string, stepDef: TStepperStep, domains: TWorld["domains"]): z.ZodType | undefined {
	const { domain, fields: declared } = contractProducts(stepDef);
	if (domain) return registeredDomain(domains, normalizeDomainKey(domain), `step ${stepperName}.${stepName}: contract.products`).schema;
	if (declared) {
		const fields: Record<string, z.ZodType> = {};
		for (const [field, domainKey] of Object.entries(declared)) {
			fields[field] = registeredDomain(domains, normalizeDomainKey(domainKey), `step ${stepperName}.${stepName}: contract.products.${field}`).schema;
		}
		return z.object(fields);
	}
	return undefined;
}
