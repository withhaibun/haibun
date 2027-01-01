/**
 * The N3 terms of records: each record is named by its record IRI as the served context expands it, under whatever namespace
 * the context binds to the records' prefix.
 */
import { MADE_HERE } from "@haibun/core/lib/domains/record-identity.js";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import { buildConcernCatalog, getJsonLdContext, iriIn } from "@haibun/core/lib/domains/hypermedia.js";
import { Access, HAIBUN_NS, LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { recordsAt, RESOURCE_LABEL } from "@haibun/core/lib/domains/resource-identity.js";
import { recordIri } from "@haibun/core/lib/records/derivations/record-iri.js";
import { DataFactory } from "n3";
import { notIriTextRefusal } from "@haibun/core/lib/domains/iri.js";
import { LOG } from "@haibun/core/lib/domains/vocabularies.js";
import { reasoner } from "../root.js";
import { listItems, noNamespaceRefusal, notPersistedTypeRefusal, notRecordIriRefusal, pattern, patternText, quadsOf, quadsText, ruleText } from "./n3.js";
import { recordTermsOf, recordTermsUnder } from "../pipelines/record-terms.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";

const typeOf = (persistedAs: string) =>
	declareDomain({
		selectors: [persistedAs],
		schema: z.object({ id: z.string(), generatedAtTime: z.string() }),
		description: persistedAs,
		topology: { persistedAs, identity: MADE_HERE, id: "id", accessLevel: Access.confidential, properties: { id: LinkRelations.IDENTIFIER.rel } },
	});
const RECORDS = recordsAt("https://records.example");
const ID = "work/INBOX é";
/** Text that isn't an IRI: written between angle brackets it would end the first IRI and state a fact of its own. */
const ENDS_ITS_IRI = "https://a.example/> <urn:t:p> <urn:t:o> . <urn:t:s";

describe("recordTerms", () => {
	it("names a record by its record IRI under an HTTP namespace, and reads its address back from it", async () => {
		const domains = mapDefinitionsToDomains([typeOf("Mailbox")], resolveOrigin);
		const context = getJsonLdContext(domains, HAIBUN_NS, RECORDS)["@context"];
		const terms = await recordTermsUnder(buildConcernCatalog(domains, []), context, RECORDS);
		const individual = terms.individualAt(`Mailbox:${ID}`);
		expect(individual.value).toBe(iriIn(context, recordIri("Mailbox", ID)));
		expect(individual.value.startsWith(`${RECORDS.namespace}mailbox/`)).toBe(true);
		expect(terms.addressOf(individual)).toEqual({ persistedAs: "Mailbox", id: ID });
		expect(() => terms.addressOf(DataFactory.namedNode(`${RECORDS.namespace}folder/a`))).toThrow(notRecordIriRefusal(`${RECORDS.namespace}folder/a`));
	});

	it("refuses a context that doesn't bind the records' prefix", async () => {
		const domains = mapDefinitionsToDomains([typeOf("Mailbox")], resolveOrigin);
		await expect(recordTermsUnder(buildConcernCatalog(domains, []), getJsonLdContext(domains, HAIBUN_NS)["@context"], RECORDS)).rejects.toThrow(noNamespaceRefusal(RECORDS.prefix));
	});
});

describe("an edge to Resource", () => {
	it("reads its value as the IRI it names, and not as a record of a type named Resource, and a name's text that looks like an IRI as text", async () => {
		const attachment = LinkRelations.ATTACHMENT.rel;
		const mailbox = declareDomain({
			selectors: ["Mailbox"],
			schema: z.object({ id: z.string(), generatedAtTime: z.string(), attachment: z.string(), name: z.string() }),
			description: "Mailbox",
			topology: {
				persistedAs: "Mailbox",
				identity: MADE_HERE,
				id: "id",
				accessLevel: Access.confidential,
				properties: { id: LinkRelations.IDENTIFIER.rel, name: LinkRelations.NAME.rel },
				edges: { attachment: { rel: attachment, range: RESOURCE_LABEL } },
			},
		});
		const domains = mapDefinitionsToDomains([mailbox], resolveOrigin);
		const context = getJsonLdContext(domains, HAIBUN_NS, RECORDS)["@context"];
		const terms = await recordTermsUnder(buildConcernCatalog(domains, []), context, RECORDS);
		const objectOf = (object: string, predicate = "attachment") => terms.objectOf({ namedGraph: "Mailbox", subject: "a", predicate, object });
		for (const iri of ["https://example.org/file/1", "did:web:files.example"]) expect(objectOf(iri)).toMatchObject({ termType: "NamedNode", value: iri });
		for (const text of ["the first attachment", ENDS_ITS_IRI]) expect(objectOf(text), "text that is no IRI is stated as text").toMatchObject({ termType: "Literal", value: text });
		expect(objectOf("https://example.org/file/1", "name"), "a field's declaration states the kind of its value, not the value's spelling").toMatchObject({ termType: "Literal" });
	});
});

describe("recordTermsOf", () => {
	it("holds the terms of a set of domains, and makes them again once a feature declares a type after a read of them", async () => {
		const domains = mapDefinitionsToDomains([typeOf("Mailbox")], resolveOrigin);
		const before = await recordTermsOf(domains, RECORDS);
		expect(await recordTermsOf(domains, RECORDS), "a second read of the same domains reads the terms it made").toBe(before);
		// A feature declares a type into the world's domains as it runs.
		Object.assign(domains, mapDefinitionsToDomains([typeOf("Ticket")], resolveOrigin));
		expect(() => before.classIri("Ticket")).toThrow(notPersistedTypeRefusal("Ticket"));
		expect((await recordTermsOf(domains, RECORDS)).classIri("Ticket").value.endsWith("Ticket")).toBe(true);
	});
});

describe("the formula writer", () => {
	const awkward = "a literal with _:o . and _:s, braces { } and => inside";
	const [subject, predicate] = [DataFactory.namedNode("urn:t:s"), DataFactory.namedNode("urn:t:p")];

	it("writes a formula in place of a blank node at its position, so a literal's text never reads as a formula", () => {
		const fact = pattern(subject, predicate, DataFactory.literal(awkward));
		expect(patternText(pattern({ formula: [fact] }, LOG.implies, { formula: [fact] }))).toBe(`{ ${patternText(fact)} } <${LOG.implies}> { ${patternText(fact)} } .`);
		expect(patternText(fact)).toBe(`<urn:t:s> <urn:t:p> ${JSON.stringify(awkward)} .`);
	});

	it("refuses an IRI whose text would end it and state another fact, in a pattern, a rule and a fact", () => {
		const held = DataFactory.namedNode(ENDS_ITS_IRI);
		for (const write of [
			() => patternText(pattern(subject, predicate, held)),
			() => ruleText([pattern(held, predicate, "?v")], [pattern(subject, predicate, { list: [held] })]),
			() => quadsText([DataFactory.quad(held, predicate, subject)]),
		])
			expect(write).toThrow(notIriTextRefusal(ENDS_ITS_IRI));
	});

	it("round-trips a literal that holds a placeholder's form, braces and an arrow through EYE unchanged", { timeout: 30_000 }, async () => {
		const derived = pattern(subject, DataFactory.namedNode("urn:t:derived"), "?v");
		const sources = [quadsText([DataFactory.quad(subject, predicate, DataFactory.literal(awkward))]), ruleText([pattern(subject, predicate, "?v")], [derived])].join("\n");
		const text = await reasoner().session(async (session) => {
			const state = await session.start(sources, ruleText([derived], [derived]), false);
			if ("need" in state) throw new Error("the rules read only their own facts");
			return state.derived;
		});
		expect(quadsOf(text).map(({ object }) => object.value)).toEqual([awkward]);
	});
});

describe("a list the reasoner's output states", () => {
	it("reads each item in order, in time that grows with the list's length", () => {
		const ITEMS = 20_000;
		const quads = quadsOf(`<urn:x:s> <urn:x:p> (${Array.from({ length: ITEMS }, (_, at) => `"${at}"`).join(" ")}) .`);
		const head = quads.find(({ predicate }) => predicate.value === "urn:x:p")?.object;
		if (head === undefined) throw new Error("the test's list doesn't parse");
		const start = performance.now();
		const items = listItems(quads, head).map(({ value }) => value);
		const took = performance.now() - start;
		expect(items).toEqual(Array.from({ length: ITEMS }, (_, at) => String(at)));
		expect(took, `${ITEMS} items took ${took.toFixed(0)} ms`).toBeLessThan(1_000);
	});
});
