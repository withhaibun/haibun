/**
 * The N3 terms of records: each record is named by its record IRI as the served context expands it, under whatever namespace
 * the context binds to the records' prefix, and two types whose labels are one label in lower case are refused, since their
 * records would share IRIs.
 */
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import { buildConcernCatalog, getJsonLdContext, iriIn } from "@haibun/core/lib/domains/hypermedia.js";
import { Access, HAIBUN_NS, LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { RESOURCE_LABEL } from "@haibun/core/lib/domains/resource-identity.js";
import { recordIri } from "@haibun/core/lib/records/derivations/record-iri.js";
import { DataFactory } from "n3";
import { LOG } from "@haibun/core/lib/domains/vocabularies.js";
import { reasoner } from "../root.js";
import { listItems, noNamespaceRefusal, notPersistedTypeRefusal, notRecordIriRefusal, pattern, patternText, quadsOf, quadsText, ruleText, sharedLowerLabelRefusal } from "./n3.js";
import { recordTermsOf, recordTermsUnder } from "../pipelines/record-terms.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";

const typeOf = (persistedAs: string) =>
	declareDomain({
		selectors: [persistedAs],
		schema: z.object({ id: z.string(), generatedAtTime: z.string() }),
		description: persistedAs,
		topology: { persistedAs, id: "id", accessLevel: Access.private, properties: { id: LinkRelations.IDENTIFIER.rel } },
	});
const RECORDS = { prefix: "record", namespace: "https://records.example/records/" };
const ID = "work/INBOX é";

describe("recordTerms", () => {
	it("names a record by its record IRI under an HTTP namespace, and reads its address back from it", async () => {
		const domains = mapDefinitionsToDomains([typeOf("Mailbox")], resolveOrigin);
		const context = getJsonLdContext(domains, HAIBUN_NS, RECORDS)["@context"];
		const terms = await recordTermsUnder(buildConcernCatalog(domains, []), context, RECORDS);
		const individual = terms.individualAt(`Mailbox:${ID}`);
		expect(individual.value).toBe(iriIn(context, recordIri(RECORDS.prefix, "Mailbox", ID)));
		expect(individual.value.startsWith(`${RECORDS.namespace}mailbox/`)).toBe(true);
		expect(terms.addressOf(individual)).toEqual({ persistedAs: "Mailbox", id: ID });
		expect(() => terms.addressOf(DataFactory.namedNode(`${RECORDS.namespace}folder/a`))).toThrow(notRecordIriRefusal(`${RECORDS.namespace}folder/a`));
	});

	it("refuses a context that doesn't bind the records' prefix, and two types whose labels are one label in lower case", async () => {
		const domains = mapDefinitionsToDomains([typeOf("Mailbox"), typeOf("MailBox")], resolveOrigin);
		await expect(recordTermsUnder(buildConcernCatalog(domains, []), getJsonLdContext(domains, HAIBUN_NS)["@context"], RECORDS)).rejects.toThrow(noNamespaceRefusal(RECORDS.prefix));
		await expect(recordTermsUnder(buildConcernCatalog(domains, []), getJsonLdContext(domains, HAIBUN_NS, RECORDS)["@context"], RECORDS)).rejects.toThrow(
			sharedLowerLabelRefusal(["Mailbox", "MailBox"]),
		);
	});
});

describe("an edge to Resource", () => {
	it("reads its value as the IRI it names, and not as a record of a type named Resource", async () => {
		const attachment = LinkRelations.ATTACHMENT.rel;
		const mailbox = declareDomain({
			selectors: ["Mailbox"],
			schema: z.object({ id: z.string(), generatedAtTime: z.string(), attachment: z.string() }),
			description: "Mailbox",
			topology: {
				persistedAs: "Mailbox",
				id: "id",
				accessLevel: Access.private,
				properties: { id: LinkRelations.IDENTIFIER.rel },
				edges: { attachment: { rel: attachment, range: RESOURCE_LABEL } },
			},
		});
		const domains = mapDefinitionsToDomains([mailbox], resolveOrigin);
		const context = getJsonLdContext(domains, HAIBUN_NS, RECORDS)["@context"];
		const terms = await recordTermsUnder(buildConcernCatalog(domains, []), context, RECORDS);
		const iri = "https://example.org/file/1";
		expect(terms.objectOf({ namedGraph: "Mailbox", subject: "a", predicate: "attachment", object: iri }).value).toBe(iri);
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
