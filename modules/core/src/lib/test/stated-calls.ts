/**
 * The calls of a step that a test makes from the step's own declaration, so a step added later is called without a change to a test. A parameter that names a record, its type or a statement is
 * given one that the test holds, by the parameter's name or its domain, and any other is given a value that its schema takes.
 */
import {
	DOMAIN_ALTERNATIVES,
	DOMAIN_CLAUSE,
	DOMAIN_CONJUNCTS,
	DOMAIN_RECORD_ID,
	DOMAIN_RESULT_FORMAT,
	DOMAIN_STATEMENT,
	DOMAIN_TEXT,
	DOMAIN_VARIABLE_NAME,
	normalizeDomainKey,
} from "../domains/domains.js";
import { DOMAIN_INDIVIDUAL_ADDRESS } from "../domains/references.js";
import { DOMAIN_PERSISTED_TYPE } from "../domains/resources.js";
import type { TRecordName } from "../records/domains/unit.js";
import type { TStepDescriptor } from "../steps/domains/step-discovery.js";
import { statedValueOf, type TJsonSchema } from "./every-type.js";

/** What the calls name: the records and the statements, of which a call names one each, the method of a step, a variable, a field that each of the records states, and a word of the texts they hold. */
export type TNamedByCalls = { records: readonly TRecordName[]; statements: readonly string[]; method: string; variable: string; field: string; word: string };

/** The domains of a parameter that holds a statement. */
const STATEMENT_DOMAINS: ReadonlySet<string> = new Set([DOMAIN_STATEMENT, DOMAIN_CLAUSE, DOMAIN_CONJUNCTS, DOMAIN_ALTERNATIVES]);
/** Whether a call of `step` holds a statement, so it returns what the statement does. */
export const holdsStatement = ({ paramDomains, inputSchema }: Pick<TStepDescriptor, "paramDomains" | "inputSchema">): boolean =>
	inputSchema.required.some((param) => STATEMENT_DOMAINS.has(normalizeDomainKey(paramDomains[param] ?? "")));

/** Each optional part of a step's line, which a call that states the required parameters alone leaves out. */
const OPTIONAL_PART = /\([^()]*\)\?/g;
const PARAMETER = /\{(\w+)[^}]*\}/g;

/** Returns the line of `step` with `args` in place of its parameters. */
export const lineOf = ({ pattern }: Pick<TStepDescriptor, "pattern">, args: Readonly<Record<string, unknown>>): string =>
	pattern.replaceAll(OPTIONAL_PART, "").replaceAll(PARAMETER, (_, name: string) => JSON.stringify(args[name]));

/** Returns the values of the parameters that name something, by their domain, where a call names the record `label` and `id` and holds `statement`. */
const byDomain = ({ label, id }: TRecordName, statement: string, { variable, word }: TNamedByCalls): Readonly<Record<string, unknown>> => ({
	[DOMAIN_PERSISTED_TYPE]: label,
	[DOMAIN_RECORD_ID]: id,
	[DOMAIN_INDIVIDUAL_ADDRESS]: { persistedAs: label, id },
	[DOMAIN_STATEMENT]: statement,
	[DOMAIN_CLAUSE]: statement,
	[DOMAIN_CONJUNCTS]: `${statement} and ${statement}`,
	[DOMAIN_ALTERNATIVES]: `${statement} or ${statement}`,
	[DOMAIN_VARIABLE_NAME]: variable,
	[DOMAIN_TEXT]: word,
});

/** Returns the arguments of each call of `step`: one for each of the records and statements its parameters may name, and, for the first record that a format is of,
 *  one more in that format, since the walk of a record's addresses reads each record in each of its formats. Two calls don't state the
 *  same arguments. */
export function statedCalls(step: TStepDescriptor, named: TNamedByCalls): Record<string, unknown>[] {
	const { paramDomains, inputSchema, formats = [] } = step;
	const argsOf = (record: TRecordName, statement: string): Record<string, unknown> => {
		const [values, { label, id }] = [byDomain(record, statement, named), record];
		// A query, an address and a class expression name a record or its type by these fields, as a parameter or within one.
		const fields: Readonly<Record<string, unknown>> = { label, persistedAs: label, type: label, expression: label, id, subject: id, method: named.method, field: named.field };
		return Object.fromEntries(
			inputSchema.required.map((param) => {
				const schema = inputSchema.properties[param] as TJsonSchema;
				return [
					param,
					fields[param] ?? values[normalizeDomainKey(paramDomains[param] ?? "")] ?? statedValueOf(schema, schema, param, { isAddress: false, mark: "", named: fields }),
				];
			}),
		);
	};
	const calls = named.records.flatMap((record) => (holdsStatement(step) ? named.statements : [""]).map((statement) => argsOf(record, statement)));
	const written = Object.keys(paramDomains).find((param) => normalizeDomainKey(paramDomains[param] ?? "") === DOMAIN_RESULT_FORMAT);
	if (written !== undefined)
		for (const { of, mediaType } of formats) {
			const record = named.records.find(({ label }) => of === undefined || of === label);
			if (record !== undefined) calls.push({ ...argsOf(record, ""), [written]: mediaType });
		}
	return [...new Map(calls.map((args) => [JSON.stringify(args), args])).values()];
}
