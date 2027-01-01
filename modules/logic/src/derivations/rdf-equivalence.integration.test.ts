/**
 * A record's N3 quads equal the quads of its JSON-LD: `recordTerms` takes each field's IRI and the kind of term its value is from
 * the processed served context, so a text field's value that has an IRI's form is a literal, a value of a field whose values are
 * IRIs or a vocabulary's terms is a named node, and a term a standard context defines states the standard's IRI and kind.
 */
import { MAKER } from "@haibun/core/lib/domains/domain-topology.js";
import { MADE_HERE } from "@haibun/core/lib/domains/record-identity.js";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import { addStepperConcerns } from "@haibun/core/lib/actuality/pipelines/executor.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";
import { canonicalJson } from "@haibun/core/lib/domains/content-address.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";
import { mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import { documentLoader, jsonld, registerContext } from "@haibun/core/lib/jsonld-loader.js";
import { getJsonLdContext, iriIn } from "@haibun/core/lib/domains/hypermedia.js";
import { recordTermsOf } from "../pipelines/record-terms.js";
import { Access, GeneratedAtTimeTextSchema, HAIBUN_NS, HAS_BODY_EDGE, LinkRelations, PROPERTY_HOLDS, recordsAt } from "@haibun/core/lib/domains/resources.js";
import { createSteppers, setStepperWorldsAndDomains } from "@haibun/core/lib/domains/util.js";
import { DID_DID_DOCUMENT, DID_SERVICE, DID_VERIFICATION_METHOD, EARL_OUTCOME_PROPERTY, NAMESPACE, RDF, RDF_TYPE_TERM, SEC, XSD } from "@haibun/core/lib/domains/vocabularies.js";
import { DEF_PROTO_OPTIONS, getTestWorldWithOptions } from "@haibun/core/lib/test/lib.js";
import LogicStepper from "../logic-stepper.js";
import { equivalenceDifferences, fieldComparisons, STRUCTURED_FORMS, VALUE_FORMS, type TFieldComparison } from "../test/rdf-equivalence.js";

const RECORDS = recordsAt("https://records.example");
/** A context a standard publishes, which states `expires` a time under ZCAP-LD's term, `controller` an IRI under ZCAP-LD's term, and `id` and `type` the
 *  keywords that name a node and state its classes. */
const STANDARD_CONTEXT = "https://context.example/standard/v1";
registerContext(STANDARD_CONTEXT, {
	"@context": { id: "@id", type: "@type", expires: { "@id": SEC.expires, "@type": XSD.dateTime }, controller: { "@id": SEC.controller, "@type": "@id" } },
});
/** The vocabulary that a class of a record of the type of each kind is a term of. */
const CLASSES = "https://classes.example/ns#";

/** A type that declares a field of each kind: text, an IRI, a term of a vocabulary, two text fields a standard context defines, a structured value and a list of them, and the classes
 *  of its record. */
const KINDS = "EquivalenceKinds";
const kindsDomain = declareDomain({
	selectors: [KINDS],
	schema: z.object({
		id: z.string(),
		type: z.array(z.string()),
		generatedAtTime: GeneratedAtTimeTextSchema,
		name: z.string(),
		attributedTo: z.string(),
		outcome: z.string(),
		expires: z.string(),
		controller: z.string(),
		statement: z.object({ functor: z.string() }),
		parts: z.array(z.object({ name: z.string() })),
	}),
	description: "A record with a field of each kind of term",
	topology: {
		persistedAs: KINDS,
		identity: MADE_HERE,
		id: "id",
		accessLevel: Access.confidential,
		standardContexts: [STANDARD_CONTEXT],
		properties: {
			id: LinkRelations.IDENTIFIER.rel,
			type: { rel: LinkRelations.CONTEXT.rel, iri: RDF_TYPE_TERM, vocab: CLASSES },
			generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel,
			name: LinkRelations.NAME.rel,
			attributedTo: { rel: LinkRelations.ATTRIBUTED_TO.rel, holds: PROPERTY_HOLDS.address, maker: MAKER.source },
			outcome: { rel: LinkRelations.CONTEXT.rel, iri: EARL_OUTCOME_PROPERTY, vocab: NAMESPACE.earl },
			expires: LinkRelations.PUBLISHED.rel,
			controller: LinkRelations.NAME.rel,
			statement: LinkRelations.TAG.rel,
			parts: LinkRelations.TAG.rel,
		},
	},
});

type TForm = keyof typeof VALUE_FORMS | keyof typeof STRUCTURED_FORMS;
/** The comparison of a form of value of a field of the type of each kind. */
const comparisonOf = (comparisons: readonly TFieldComparison[], field: string, form: TForm): TFieldComparison => {
	const compared = comparisons.find((one) => one.label === KINDS && one.field === field && one.form === form);
	if (compared === undefined) throw new Error(`the comparisons don't hold ${KINDS}.${field} with its ${form} value`);
	return compared;
};
/** The object of the field's quad a comparison's N3 states. */
const objectIn = (comparisons: readonly TFieldComparison[], field: string, form: TForm): string | undefined =>
	comparisonOf(comparisons, field, form)
		.n3.find((quad) => !quad.includes(`<${RDF.type}>`))
		?.split(" ")
		.slice(2)
		.join(" ");

describe("a record's N3 quads and the quads of its JSON-LD", () => {
	it("are equal for every field and edge of every type the core and logic steppers declare", { timeout: 120_000 }, async () => {
		const world = getTestWorldWithOptions(DEF_PROTO_OPTIONS);
		const steppers = createSteppers([Haibun, LogicStepper]);
		await setStepperWorldsAndDomains(steppers, world);
		addStepperConcerns(world, steppers);
		const comparisons = await fieldComparisons(world.domains, RECORDS);
		expect(new Set(comparisons.map(({ label }) => label)).size, "the steppers declare persisted types").toBeGreaterThan(10);
		expect(
			comparisons.some(({ field }) => field === HAS_BODY_EDGE),
			"a type with a content field states the Body edge it derives",
		).toBe(true);
		expect(equivalenceDifferences(comparisons)).toEqual([]);
	});

	it("are equal for a field of each kind: text, an IRI, a vocabulary's term, a term a standard context defines, and a structured value", { timeout: 60_000 }, async () => {
		const comparisons = await fieldComparisons(mapDefinitionsToDomains([kindsDomain], resolveOrigin), RECORDS);
		expect(equivalenceDifferences(comparisons)).toEqual([]);
		expect(objectIn(comparisons, "name", "iri"), "a text field's value with an IRI's form is a literal").toBe(`"${VALUE_FORMS.iri}"^^<${XSD.string}>`);
		expect(objectIn(comparisons, "attributedTo", "iri"), "a value of a field whose values are IRIs is a named node").toBe(`<${VALUE_FORMS.iri}>`);
		expect(objectIn(comparisons, "attributedTo", "compact"), "a compact IRI expands through its bound prefix").toBe(`<${NAMESPACE.prov}${VALUE_FORMS.name}>`);
		expect(objectIn(comparisons, "attributedTo", "text"), "text in a field whose values are IRIs is a literal").toBe(`"${VALUE_FORMS.text}"^^<${XSD.string}>`);
		expect(comparisonOf(comparisons, "attributedTo", "text").jsonLd, "and its JSON-LD states the record's type alone").toHaveLength(1);
		expect(objectIn(comparisons, "outcome", "name"), "a bare name of a vocabulary field is the vocabulary's term").toBe(`<${NAMESPACE.earl}${VALUE_FORMS.name}>`);
		expect(objectIn(comparisons, "outcome", "iri"), "an absolute IRI of a vocabulary field is itself").toBe(`<${VALUE_FORMS.iri}>`);
		expect(objectIn(comparisons, "expires", "text"), "a standard context's datatype replaces the type's own text term").toBe(`"${VALUE_FORMS.text}"^^<${XSD.dateTime}>`);
		expect(objectIn(comparisons, "controller", "iri"), "a standard context's IRI kind replaces the type's own text term").toBe(`<${VALUE_FORMS.iri}>`);
		const json = (value: unknown) => `"${canonicalJson(value)}"^^<${RDF.JSON}>`;
		expect(objectIn(comparisons, "statement", "object"), "a structured value is one JSON literal in canonical form").toBe(json(STRUCTURED_FORMS.object));
		expect(objectIn(comparisons, "parts", "list"), "a list of structured values is one JSON literal, not one of each item").toBe(json(STRUCTURED_FORMS.list));
		const predicates = comparisons.filter(({ field, form }) => field === "controller" && form === "iri").flatMap(({ n3 }) => n3);
		expect(predicates.join("\n"), "the field's predicate is the standard's IRI").toContain(`<${SEC.controller}>`);
	});

	it("state each class a record states as an IRI, a bare name as a term of the vocabulary the field declares", { timeout: 60_000 }, async () => {
		const comparisons = (await fieldComparisons(mapDefinitionsToDomains([kindsDomain], resolveOrigin), RECORDS)).filter(({ label, field }) => label === KINDS && field === "type");
		const classes = Object.fromEntries(
			comparisons.map(({ form, n3 }) => [
				form,
				n3.flatMap((quad) => (quad.includes(`<${RDF.type}>`) && !quad.endsWith(`<${HAIBUN_NS}${KINDS}>`) ? [quad.split(" ").slice(2).join(" ")] : [])),
			]),
		);
		const { text, iri, compact, name } = VALUE_FORMS;
		expect(classes).toEqual({ text: [`<${CLASSES}${encodeURIComponent(text)}>`], iri: [`<${iri}>`], compact: [`<${CLASSES}${compact}>`], name: [`<${CLASSES}${name}>`] });
	});

	it("expands each term of the DID vocabulary through its prefix, and states a DID as written, in JSON-LD and in N3", { timeout: 60_000 }, async () => {
		const domains = mapDefinitionsToDomains([kindsDomain], resolveOrigin);
		const context = getJsonLdContext(domains, HAIBUN_NS, RECORDS)["@context"];
		const terms = await recordTermsOf(domains, RECORDS);
		const [compact, did] = [[DID_SERVICE, DID_DID_DOCUMENT, DID_VERIFICATION_METHOD], "did:key:z6MkHolder"];
		const expanded = compact.map((term) => iriIn(context, term));
		expect(expanded).toEqual(compact.map((term) => `${NAMESPACE.didv}${term.slice(term.indexOf(":") + 1)}`));
		const quads = await jsonld.toRDF({ "@context": context, "@id": VALUE_FORMS.iri, "@type": KINDS, attributedTo: [...compact, did] }, { documentLoader });
		const stated = quads.filter(({ predicate }) => predicate.value !== RDF.type).map(({ object }) => object.value);
		expect(stated.sort()).toEqual([...expanded, did].sort());
		const n3 = [...compact, did].map((object) => terms.objectOf({ subject: "a", predicate: "attributedTo", object, namedGraph: KINDS }));
		expect(n3.map(({ termType, value }) => [termType, value])).toEqual([...expanded, did].map((iri) => ["NamedNode", iri]));
	});
});
