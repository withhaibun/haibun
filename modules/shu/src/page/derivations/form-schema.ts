/**
 * The input schema a step's form draws. It is the schema the step declares, with what the page's catalog states of each parameter: a statement is
 * entered as text, a parameter that names a type lists the declared types, a parameter that names a record states the types its record may be of,
 * and a parameter that takes a record's data takes the fields and the relations its type declares, once the type is stated. The form draws an
 * input for each property by its kind (`step-form.ts`), and checks the values against the same schema before the call.
 */
import type { TConcernCatalog, TEdgeConcern, THypermediaConcern } from "@haibun/core/lib/domains/hypermedia.js";
import { STATEMENT_STEPS_DOMAINS } from "@haibun/core/lib/domains/domains.js";
import { DOMAIN_INDIVIDUAL_ADDRESS } from "@haibun/core/lib/domains/references.js";
import { DOMAIN_PERSISTED_TYPE, LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { NODE_KEY } from "@haibun/core/lib/records/domains/unit.js";
import type { TInputProperty, TInputSchema } from "./step-form.js";

/** What a form's schema reads of its step. */
export type TFormStep = {
	readonly inputSchema: TInputSchema;
	readonly paramDomains: Readonly<Record<string, string>>;
	readonly recordData?: Readonly<Record<string, string>> | undefined;
	readonly recordIds?: Readonly<Record<string, string>> | undefined;
	readonly stepArgs?: Readonly<Record<string, string>> | undefined;
};

/** The refusal of a form whose record type the page's catalog doesn't declare. */
export const undeclaredTypeRefusal = (type: string): string => `the type ${type} isn't declared in the page's catalog`;

/** Returns the property of a field that holds the id of a record of `types`, or a list of such ids. */
const namingRecords = (prop: TInputProperty, types: readonly string[]): TInputProperty =>
	prop.type === "array" ? { ...prop, items: { ...prop.items, recordTypes: types } } : { ...prop, recordTypes: types };

/** Returns the property of a relation of the type `of` that no field of its schema states: a list of references to records of the relation's range,
 *  one at most where the relation is functional. */
const linkProperty = (of: string, relation: string, { label = relation, open, targets, functional }: TEdgeConcern, declared: readonly string[]): TInputProperty => ({
	type: "array",
	...(functional === true ? { maxItems: 1 } : {}),
	items: { type: "object", properties: { [NODE_KEY.id]: { type: "string" } }, required: [NODE_KEY.id], recordTypes: open ? declared : targets },
	of,
	link: label,
});

/** A field whose value the form takes as JSON. */
const ANY_VALUE: TInputProperty = {};

/** Returns the property that takes the data of a record of `concern`: each field its schema states, and each relation a caller may state beside them. The
 *  step that writes the record states the time it was generated, so the form doesn't ask for the field that holds it. `given` names the fields the data it
 *  starts with states, each of which it takes, as JSON where it asks for none by that name, such as an embedded record, so the call sends all it was given.
 *  Where the step names a record that exists (`held`), the data states the fields that it changes, so the form requires none and doesn't ask for the id. `statable` lists the
 *  fields and relations the call can state, where the link that offers it lists them, and the form asks for no other, nor for one the instance alone states. */
function recordDataProperty(
	{ label, idField, identity, jsonSchema, properties, edges }: THypermediaConcern,
	declared: readonly string[],
	given: readonly string[],
	held: boolean,
	statable: readonly string[] | undefined,
): TInputProperty {
	const states = (field: string): boolean => (statable === undefined || statable.includes(field)) && (properties[field] ?? edges[field])?.instanceStates !== true;
	const schema = jsonSchema as TInputProperty;
	const generated = Object.entries(properties).flatMap(([field, { rel }]) => (rel === LinkRelations.GENERATED_AT_TIME.rel ? [field] : []));
	const stated = Object.entries(schema.properties ?? {}).filter(
		([field]) => given.includes(field) || (states(field) && !(generated.includes(field) || (held && field === idField))),
	);
	const fields = stated.map(([field, prop]): [string, TInputProperty] => {
		const edge = edges[field];
		// A field of a relation whose range is open holds an IRI as its text, so only a closed range names the type of the record its id is of.
		return [field, { ...(edge === undefined || edge.open ? prop : namingRecords(prop, edge.targets)), of: label }];
	});
	const links = Object.entries(edges)
		.filter(([relation, { owns }]) => states(relation) && schema.properties?.[relation] === undefined && owns !== true)
		.map(([relation, edge]): [string, TInputProperty] => [relation, linkProperty(label, relation, edge, declared)]);
	// The catalog states what a record holds, so a field its schema fills by default is one a caller may leave out, and a store makes a record's
	// id from its type's identity unless the id is itself the name.
	const optional = [
		...generated,
		...stated.flatMap(([field, prop]) => ("default" in prop ? [field] : [])),
		...(identity.every((form) => "named" in form && form.named === idField) ? [] : [idField]),
	];
	const asked = Object.fromEntries([...fields, ...links]);
	const others = Object.fromEntries(given.filter((field) => asked[field] === undefined).map((field) => [field, ANY_VALUE]));
	return { ...schema, properties: { ...asked, ...others }, required: held ? [] : (schema.required ?? []).filter((field) => !optional.includes(field)) };
}

/** What a form's schema reads of the values the form holds: the type a parameter states, undefined before a person states it, the fields of the data a
 *  parameter starts with, the fields the call can state, where they are listed, the step that a parameter names, where a link states it, and what the form states of the arguments a parameter gives that step. */
export type TFormStated = {
	readonly typeOf: (param: string) => string | undefined;
	readonly fieldsOf: (param: string) => readonly string[];
	readonly fields?: readonly string[] | undefined;
	readonly stepOf: (param: string) => TFormStep | undefined;
	readonly below: (param: string) => TFormStated;
};

/** Returns the schema of the form of a step, by what `catalog` declares and what the form states. */
export function formSchemaOf(
	{ inputSchema: schema, paramDomains, recordData = {}, recordIds = {}, stepArgs = {} }: TFormStep,
	catalog: TConcernCatalog,
	stated: TFormStated,
): TInputSchema {
	const { typeOf, fieldsOf, fields } = stated;
	const declared = Object.keys(catalog.persisted).sort();
	const concernOf = (type: string): THypermediaConcern => {
		const concern = catalog.persisted[type];
		if (concern === undefined) throw new Error(undeclaredTypeRefusal(type));
		return concern;
	};
	const typeParams = [...Object.values(recordData), ...Object.values(recordIds)];
	const propertyOf = (param: string, prop: TInputProperty): TInputProperty => {
		const domain = paramDomains[param];
		const [data, id] = [recordData[param], recordIds[param]].map((typeParam) => (typeParam === undefined ? undefined : typeOf(typeParam)));
		if (data !== undefined) return recordDataProperty(concernOf(data), declared, fieldsOf(param), Object.values(recordIds).includes(recordData[param] ?? ""), fields);
		// A parameter that takes the arguments of a step that a link states has the inputs of that step's own form. The arguments a person or a statement gives a step are entered whole.
		const step = stepArgs[param] === undefined ? undefined : stated.stepOf(stepArgs[param]);
		if (step !== undefined) return { type: "object", ...formSchemaOf(step, catalog, stated.below(param)) };
		if (id !== undefined) return namingRecords(prop, [concernOf(id).label]);
		if (domain === undefined) return prop;
		// A statement is written as text, though its domain's schema is the structure the line parses to.
		if (STATEMENT_STEPS_DOMAINS.includes(domain)) return { type: "string", description: prop.description };
		if (domain === DOMAIN_PERSISTED_TYPE || typeParams.includes(param)) return { ...prop, enum: declared };
		if (domain === DOMAIN_INDIVIDUAL_ADDRESS) return { ...prop, recordTypes: declared };
		const target = catalog.references[domain]?.targetPersistedAs;
		return target === undefined ? prop : { ...prop, recordTypes: [target] };
	};
	return { ...schema, properties: Object.fromEntries(Object.entries(schema.properties ?? {}).map(([param, prop]) => [param, propertyOf(param, prop)])) };
}
