/**
 * A step as a tool every transport reads: its descriptor and the domain of each parameter, which the predicate registry's parts
 * of the step state.
 */
import { OwnRootSchema } from "../../domains/authority-types.js";
import { DomainKeySchema } from "../../domains/domains.js";
import { jsonSchemaFor } from "../../domains/json-schema-of.js";
import { declaredPhrases, type AStepper, type TStepperStep } from "../domains/stepper.js";
import { MODIFIER } from "../../domains/modifiers.js";
import { isRead, stepRequirements } from "../../domains/actions.js";
import { constructorName } from "../../domains/constructor-name.js";
import { stepMethodName } from "../domains/step-method.js";
import { ENTRY_KIND } from "../domains/waypoint-call.js";
import { requiredNames, stepParts } from "../domains/phrase.js";
import type { TWorld } from "../../actuality/domains/world.js";
import { DOMAIN_RECORD_ID, DOMAIN_STEP_METHOD, registeredDomain, takesOneStatement, TYPE_NAMING_DOMAINS } from "../../domains/domains.js";
import type { TInputSchema, TStepDescriptor } from "../domains/step-discovery.js";
import { resolveOutputSchema } from "./tool-validation.js";
import { CONTRACT_CHECK, contractProducts, StepContractSchema, type TContractSentences } from "../domains/contract.js";
import { RECORD_READ } from "../../records/domains/individual-with-edges.js";
import { statementSentence } from "./predicate-registry.js";

/** A contract as a descriptor and a step's link carry it: whether the step is a read, as `isRead` derives it, its Action type outside the store,
 *  whether its products are assumed, its products, the types it names whose records it writes beyond them, whether it writes records of a type it doesn't name, and the sentence of each statement it requires
 *  and states. */
export function contractSentences(step: TStepperStep): TContractSentences | undefined {
	if (step.contract === undefined) return undefined;
	const { products, actionType, changes = [], ...contract } = step.contract;
	const sentences = Object.values(CONTRACT_CHECK).flatMap((check) => {
		const statements = contract[check];
		return statements === undefined || statements.length === 0 ? [] : [[check, statements.map(statementSentence)]];
	});
	const typed = actionType === undefined ? {} : { actionType };
	const changed = new Set(changes.flatMap((change) => ("persistedAs" in change ? [change.persistedAs] : [])));
	const ofAnyType = changes.every((change) => "persistedAs" in change) ? {} : { changesAnyType: true };
	const changing = { ...(changed.size === 0 ? {} : { changes: [...changed] }), ...ofAnyType };
	return StepContractSchema.parse({ read: isRead(step), ...typed, ...(contract.assumed ? { assumed: true } : {}), products, ...changing, ...Object.fromEntries(sentences) });
}

/** The refusal of a step that states formats no call of it can name. */
export const FORMATS_NOT_NAMED = `it states formats, and its pattern doesn't take the modifier that names one. Add \`${MODIFIER.as.phrase}\` to the pattern with withModifiers`;

/** A step's descriptor and the domain key of each of its parameters, by parameter name. */
type TStepDeclaration = { descriptor: TStepDescriptor; paramDomainKeys: Map<string, string> };

/** The phrase a step's descriptor states: its gwta or its exact text. A prose step and the step of an empty line don't
 *  state a phrase a caller writes, so the descriptor states the step's name. */
const patternOf = (stepName: string, stepDef: TStepperStep): string => {
	if (stepDef.gwta) return stepDef.gwta;
	if (stepDef.exact) return stepDef.exact;
	return stepName;
};

/** Returns a step's descriptor and the domain key of each of its parameters. Throws where the step names a statement, a
 *  record or a products schema that its phrase and the registered domains don't hold. */
export function stepDeclaration(stepper: AStepper, stepName: string, stepDef: TStepperStep, world: TWorld): TStepDeclaration {
	const stepperName = constructorName(stepper);
	const step = `step ${stepperName}.${stepName}`;
	const { inputSchema, paramDomainKeys } = inputSchemaOf(step, stepDef, world);
	const { of } = contractProducts(stepDef);
	if (of !== undefined && !takesOneStatement(paramDomainKeys.get(of))) throw new Error(`${step}: ${productsOfNotStatementRefusal(of)}`);
	if (stepDef.transformsList !== undefined && of === undefined)
		throw new Error(`${step}: transformsList makes something of its statement's list, so state the statement in contract.products.of`);
	if (stepDef.formats !== undefined && !paramDomainKeys.has(MODIFIER.as.slot)) throw new Error(`${step}: ${FORMATS_NOT_NAMED}`);
	assertRecordPairings(step, stepDef, paramDomainKeys);
	if (stepDef.description.trim() === "") throw new Error(`${step} has an empty description. State what the step does in its description.`);
	const outputSchema = resolveOutputSchema(stepperName, stepName, stepDef, world.domains);
	const phrase = declaredPhrases(stepper)[stepName];
	const descriptor: TStepDescriptor = {
		kind: ENTRY_KIND.step,
		method: stepMethodName(stepperName, stepName),
		stepperName,
		stepperDescription: stepper.description,
		stepName,
		pattern: patternOf(stepName, stepDef),
		...(phrase === undefined ? {} : { phrase }),
		description: stepDef.description,
		...(stepDef.descriptionMedia === undefined ? {} : { descriptionMedia: stepDef.descriptionMedia }),
		paramDomains: Object.fromEntries([...paramDomainKeys].map(([name, key]) => [name, DomainKeySchema.parse(key)])),
		...(stepDef.contract === undefined ? {} : { contract: contractSentences(stepDef) }),
		...(stepDef.recordIds ? { recordIds: stepDef.recordIds } : {}),
		...(stepDef.recordData ? { recordData: stepDef.recordData } : {}),
		...(stepDef.stepArgs ? { stepArgs: stepDef.stepArgs } : {}),
		...stepRequirements(stepperName, stepName, stepDef),
		...(stepDef.admitsOwnRoot === undefined ? {} : { admitsOwnRoot: OwnRootSchema.parse(stepDef.admitsOwnRoot) }),
		kaname: stepDef.kaname === true,
		fallback: stepDef.fallback === true,
		...(stepDef.formats === undefined ? {} : { formats: [...stepDef.formats, ...(stepName === RECORD_READ ? (world.runtime.representations?.formats() ?? []) : [])] }),
		answersTheTurn: stepDef.answersTheTurn === true,
		...(stepDef.answeredBy ? { answeredBy: stepDef.answeredBy } : {}),
		inputSchema,
		outputSchema: outputSchema === undefined ? undefined : jsonSchemaFor(`${step}: its products schema`, outputSchema, "output"),
	};
	return { descriptor, paramDomainKeys };
}

/** The refusal of a `field` that pairs a parameter with a parameter that doesn't name a record's type. */
export const typePairingRefusal = (field: string, paired: string, type: string): string => `${field} pairs {${paired}} with {${type}}, which doesn't name a type`;

/** The refusal of a `record-id` parameter that its step's recordIds doesn't pair with a type. */
export const unpairedRecordIdRefusal = (param: string): string => `{${param}} is a ${DOMAIN_RECORD_ID} that its recordIds doesn't pair with a type`;

/** The refusal of a recordData entry that names a parameter its step's phrase doesn't take. */
export const recordDataNotTakenRefusal = (data: string): string => `recordData names {${data}}, which its phrase doesn't take`;

/** The refusal of a stepArgs entry that pairs parameters other than one its step's phrase takes and one that names a step. */
export const stepArgsRefusal = (args: string, step: string): string =>
	`stepArgs pairs {${args}} with {${step}}, and its phrase doesn't take both, or {${step}} doesn't name a step`;

/** The refusal of a contract whose products name a parameter that its phrase doesn't take as a statement. */
export const productsOfNotStatementRefusal = (of: string): string => `contract.products.of names {${of}}, which isn't a statement its phrase takes`;

/** Throws where a parameter `type` pairs doesn't name a record's type. */
function assertNamesAType(step: string, field: string, paired: string, type: string, paramDomainKeys: Map<string, string>): void {
	const domain = paramDomainKeys.get(type);
	if (domain === undefined || !TYPE_NAMING_DOMAINS.includes(domain)) throw new Error(`${step}: ${typePairingRefusal(field, paired, type)}`);
}

/** Throws unless the step's record pairings hold. recordIds pairs each `record-id` parameter with a parameter that names
 *  its record's type. recordData pairs a parameter the phrase takes with a parameter that names its record's type, and stepArgs one with a parameter that names a step. */
function assertRecordPairings(step: string, stepDef: TStepperStep, paramDomainKeys: Map<string, string>): void {
	const { recordIds, recordData, stepArgs } = stepDef;
	if (recordIds !== undefined)
		for (const [id, type] of Object.entries(recordIds)) {
			if (paramDomainKeys.get(id) !== DOMAIN_RECORD_ID) throw new Error(`${step}: recordIds names {${id}}, which isn't a ${DOMAIN_RECORD_ID} its phrase takes`);
			assertNamesAType(step, "recordIds", id, type, paramDomainKeys);
		}
	for (const [param, domain] of paramDomainKeys) if (domain === DOMAIN_RECORD_ID && recordIds?.[param] === undefined) throw new Error(`${step}: ${unpairedRecordIdRefusal(param)}`);
	if (recordData !== undefined)
		for (const [data, type] of Object.entries(recordData)) {
			if (!paramDomainKeys.has(data)) throw new Error(`${step}: ${recordDataNotTakenRefusal(data)}`);
			assertNamesAType(step, "recordData", data, type, paramDomainKeys);
		}
	for (const [args, named] of Object.entries(stepArgs ?? {}))
		if (!paramDomainKeys.has(args) || paramDomainKeys.get(named) !== DOMAIN_STEP_METHOD) throw new Error(`${step}: ${stepArgsRefusal(args, named)}`);
}

/**
 * The JSON Schema of a step's input parameters, which discovery, MCP and a page read, and each parameter's domain key.
 * jsonSchemaFor converts each Zod domain schema into a full JSON Schema: its enums, its object structure and its
 * descriptions. Validation reads each domain by its key when a call arrives. A parameter inside an optional group of the
 * pattern isn't required, since a line may leave the group out.
 */
function inputSchemaOf(step: string, stepDef: TStepperStep, world: TWorld): { inputSchema: TInputSchema; paramDomainKeys: Map<string, string> } {
	const properties: TInputSchema["properties"] = {};
	const parts = stepParts(stepDef);
	const paramDomainKeys = new Map(parts.map(({ name, domain }) => [name, domain]));
	for (const [term, domainKey] of paramDomainKeys) {
		const domain = registeredDomain(world.domains, domainKey, `${step}: {${term}}`);
		// The schema describes what a caller supplies, so a field the domain fills is optional.
		const jsonSchema = jsonSchemaFor(`${step}: {${term}}'s domain "${domainKey}"`, domain.schema, "input");
		properties[term] = domain.description && !jsonSchema.description ? { ...jsonSchema, description: domain.description } : { ...jsonSchema };
	}
	return { inputSchema: { type: "object" as const, properties, required: requiredNames(parts) }, paramDomainKeys };
}
