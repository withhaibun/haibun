/** The schema of a step's form, by what the catalog declares of the types its parameters name. The types are core's own EARL declarations and types this
 *  test declares, each as an instance registers it. */
import { MAKER } from "@haibun/core/lib/domains/domain-topology.js";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";
import { deriveNamingDomains, mapDefinitionsToDomains, refDomainKey } from "@haibun/core/lib/domains/domains.js";
import { EARL_ASSERTION_EDGE, EARL_LABEL, earlDomainDefinitions } from "@haibun/core/lib/domains/earl.js";
import { buildConcernCatalog } from "@haibun/core/lib/domains/hypermedia.js";
import { DOMAIN_INDIVIDUAL_ADDRESS } from "@haibun/core/lib/domains/references.js";
import { DOMAIN_PERSISTED_TYPE, LinkRelations, PRINCIPAL_LABEL, RESOURCE_LABEL } from "@haibun/core/lib/domains/resources.js";
import { principalDomainDefinition } from "@haibun/core/lib/domains/resource-domains.js";
import { persistedTypeDefinition } from "../../test/setup.js";
import { formSchemaOf, undeclaredTypeRefusal, type TFormStated } from "./form-schema.js";
import { INPUT_KIND, inputKindOf, itemsOf, propertiesOf, takesJson, type TInputProperty } from "./step-form.js";

const [POST, PERSON] = ["Post", "Person"];
const DEFINITIONS = [
	...earlDomainDefinitions,
	principalDomainDefinition,
	persistedTypeDefinition(PERSON),
	persistedTypeDefinition(POST, {
		fields: { author: z.string(), readers: z.array(z.string()).optional() },
		edges: {
			author: { rel: LinkRelations.ATTRIBUTED_TO.rel, range: PERSON, maker: MAKER.source },
			readers: { rel: LinkRelations.TO_ACTOR.rel, range: PERSON, maker: MAKER.source },
			sharedBy: { rel: LinkRelations.AGENT.rel, range: [PERSON, PRINCIPAL_LABEL], reference: true, maker: MAKER.source },
			object: { rel: LinkRelations.AS_OBJECT.rel, range: RESOURCE_LABEL, functional: true, label: "About" },
		},
	}),
];
const CATALOG = buildConcernCatalog(deriveNamingDomains(mapDefinitionsToDomains(DEFINITIONS, resolveOrigin), resolveOrigin), []);
const DECLARED = Object.keys(CATALOG.persisted).sort();

/** What a form that nobody filled states. */
const NOTHING_STATED: TFormStated = { typeOf: () => undefined, fieldsOf: () => [], stepOf: () => undefined, below: () => NOTHING_STATED };

/** The form's property of `param`, once the parameter `type` states `type`, and its data starts with the fields `given`. */
const formProperty = (
	param: string,
	domain: string,
	type?: string,
	pairs: { recordData?: Record<string, string>; recordIds?: Record<string, string> } = {},
	given: string[] = [],
	fields?: string[],
): TInputProperty | undefined =>
	formSchemaOf(
		{ inputSchema: { properties: { type: { type: "string" }, [param]: { type: "string" } } }, paramDomains: { type: DOMAIN_PERSISTED_TYPE, [param]: domain }, ...pairs },
		CATALOG,
		{ typeOf: (named) => (named === "type" ? type : undefined), fieldsOf: () => given, fields, stepOf: () => undefined, below: () => NOTHING_STATED },
	).properties?.[param];

const dataOf = (type: string, given?: string[]): Record<string, TInputProperty> => propertiesOf(formProperty("data", "record-data", type, { recordData: { data: "type" } }, given));

describe("formSchemaOf", () => {
	it("lists the declared types where a parameter names a type", () => {
		expect(formProperty("label", DOMAIN_PERSISTED_TYPE)?.enum).toEqual(DECLARED);
	});

	it("names the types of the record a parameter takes: any for an address, one for a reference domain, and the type a paired parameter states for an id", () => {
		expect(formProperty("address", DOMAIN_INDIVIDUAL_ADDRESS)?.recordTypes).toEqual(DECLARED);
		expect(formProperty("post", refDomainKey(POST.toLowerCase()))?.recordTypes).toEqual([POST]);
		expect(formProperty("id", "record-id", PERSON, { recordIds: { id: "type" } })?.recordTypes).toEqual([PERSON]);
		expect(formProperty("id", "record-id", undefined, { recordIds: { id: "type" } })?.recordTypes, "before the type is stated").toBeUndefined();
	});

	it("picks the record of a field, or of each item of a list field, that names an edge of the type", () => {
		const { author, readers } = dataOf(POST);
		expect([author?.recordTypes, itemsOf(readers)?.recordTypes]).toEqual([[PERSON], [PERSON]]);
	});

	it("offers each relation that no field states as a list of references to its range, one at most where the relation is functional", () => {
		const { object } = dataOf(POST);
		expect(object).toMatchObject({ maxItems: 1, items: { recordTypes: DECLARED }, of: POST, link: "About" });
		expect(inputKindOf(object)).toBe(INPUT_KIND.rows);
	});

	it("offers a relation to several types with each, and none a write embeds, a read composes or the instance states, as it states who writes a record", () => {
		expect(itemsOf(dataOf(POST).sharedBy)?.recordTypes).toEqual([PERSON, PRINCIPAL_LABEL]);
		const data = dataOf(EARL_LABEL.assertion);
		const { assertedBy, result, assumedIn, wasStatedBy } = EARL_ASSERTION_EDGE;
		expect([assertedBy, result, assumedIn, wasStatedBy].filter((relation) => data[relation] !== undefined)).toEqual([]);
	});

	it("asks for a party's name, and for no field that its type marks as written by the engine alone", () => {
		const { name, publicKey, provenBy } = dataOf(PRINCIPAL_LABEL);
		expect([name?.type, publicKey, provenBy]).toEqual(["string", undefined, undefined]);
	});

	it("takes each field its data starts with, as JSON where the form asks for none by that name", () => {
		const { result } = EARL_ASSERTION_EDGE;
		const generated = LinkRelations.GENERATED_AT_TIME.rel;
		expect([dataOf(EARL_LABEL.assertion)[generated], dataOf(EARL_LABEL.assertion, [result, generated])[generated]?.type]).toEqual([undefined, "string"]);
		expect(takesJson(dataOf(EARL_LABEL.assertion, [result])[result])).toBe(true);
	});

	it("requires no field of the data of a record that the step names, and doesn't ask for its id, since the data states what it changes", () => {
		const pairs = { recordData: { data: "type" }, recordIds: { id: "type" } };
		const [created, edited] = [{ recordData: pairs.recordData }, pairs].map((each) => formProperty("data", "record-data", POST, each));
		expect(created?.required).not.toEqual([]);
		expect(edited?.required).toEqual([]);
		expect(Object.keys(propertiesOf(edited))).toEqual(Object.keys(propertiesOf(created)).filter((field) => field !== "id"));
	});

	it("asks for the fields and the relations that the call can state, where the link that offers it lists them, and for each field otherwise", () => {
		const pairs = { recordData: { data: "type" }, recordIds: { id: "type" } };
		const asked = (fields?: string[]) => Object.keys(propertiesOf(formProperty("data", "record-data", POST, pairs, [], fields)));
		expect(asked()).toEqual(expect.arrayContaining(["author", "readers", "object"]));
		expect(asked(["author", "object"])).toEqual(["author", "object"]);
	});

	it("asks for the arguments of the step that a parameter names, as that step's own form does, where a link states the step", () => {
		const edit = {
			inputSchema: { properties: { type: { type: "string" }, id: { type: "string" }, data: { type: "string" } }, required: ["data"] },
			paramDomains: { type: DOMAIN_PERSISTED_TYPE },
		};
		const propose = { inputSchema: { properties: { step: { type: "string" }, args: { type: "object" } } }, paramDomains: {}, stepArgs: { args: "step" } };
		const typeOf = (param: string) => (param === "type" ? POST : undefined);
		const argsOf = (step?: string) =>
			formSchemaOf(propose, CATALOG, {
				...NOTHING_STATED,
				stepOf: (param) => (param === "step" && step !== undefined ? { ...edit, recordData: { data: "type" }, recordIds: { id: "type" } } : undefined),
				below: () => ({ ...NOTHING_STATED, typeOf, fields: ["author"] }),
			}).properties?.args;
		expect(argsOf()).toEqual({ type: "object" });
		expect(argsOf("Posts-edit")?.required).toEqual(["data"]);
		expect(Object.keys(propertiesOf(propertiesOf(argsOf("Posts-edit")).data))).toEqual(["author"]);
	});

	it("refuses a type the catalog doesn't declare", () => {
		expect(() => dataOf("Absent")).toThrow(undeclaredTypeRefusal("Absent"));
	});
});
