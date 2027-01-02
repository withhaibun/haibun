import { describe, expect, it } from "vitest";
import { buildConcernCatalog, REPLIES_TALLY_LABEL } from "@haibun/core/lib/domains/hypermedia.js";
import { mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import { Access, LinkRelations, NOTE_LABEL, noteDomainDefinition } from "@haibun/core/lib/domains/resources.js";
import { bodyDomainDefinition } from "@haibun/core/lib/domains/resource-domains.js";
import { CARD_KEY, type TCardProjection } from "@haibun/core/lib/steps/domains/card-projection.js";
import { cardMissingRefusal, cardModel, cardOf, incomingGroupOf, MAX_SUMMARY_FIELDS, outcomesOf } from "./card-model.js";
import { ACCESS_STATE } from "./access.js";
import { EARL_ASSERTION_EDGE, EARL_LABEL, EARL_OUTCOME, earlDomainDefinitions } from "@haibun/core/lib/domains/earl.js";
import { conceptDomainDefinition, taggingDomainDefinition } from "@haibun/core/lib/domains/taxonomy-domains.js";
import { CONCEPT_LABEL, TAGGING_LABEL } from "@haibun/core/lib/domains/record-labels.js";
import { OA_TAGGING } from "@haibun/core/lib/domains/vocabularies.js";
import { ConcernCatalogModel } from "@haibun/core/lib/records/derivations/concern-type.js";
import { recordIri } from "@haibun/core/lib/records/derivations/record-iri.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";

/** Returns the type `label` as the catalog of `definitions` declares it. */
const typeOf = (label: string, definitions: Parameters<typeof mapDefinitionsToDomains>[0]) =>
	new ConcernCatalogModel(buildConcernCatalog(mapDefinitionsToDomains(definitions, resolveOrigin), [])).requireType(label);
const NOTE = typeOf(NOTE_LABEL, [noteDomainDefinition, bodyDomainDefinition]);
const AT = "2026-11-28T10:00:00.000Z";
/** The relation of a Note's audience, whose edge doesn't declare a label, so the field's own name names it. */
const AUDIENCE_RELATION = "audience";
const ME = "https://site.test/actors/me";
/** A Note with its card. */
const note = (card: Partial<TCardProjection>, fields: Record<string, unknown> = {}) => ({
	"@id": "record:note/n1",
	"@type": NOTE_LABEL,
	id: "n1",
	author: ME,
	generatedAtTime: AT,
	accessLevel: Access.unrestricted,
	...fields,
	[CARD_KEY]: { refs: {}, ...card },
});

describe("a record's card", () => {
	it("names who made the record and where it is posted, by the records its card edges reach, else by a property", () => {
		const reached = cardModel(
			note({
				refs: {
					[LinkRelations.ATTRIBUTED_TO.rel]: [{ id: ME, persistedAs: "Person", displayLabel: "Me", origin: "https://site.test" }],
					audience: [{ id: "g1", persistedAs: "Group", displayLabel: "dev-group" }],
				},
			}),
			NOTE,
		);
		expect(reached.actor).toEqual({ address: { persistedAs: "Person", id: ME }, text: "Me", origin: "https://site.test" });
		expect(reached.scope, "with the field that states it, named by its relation's declared label, else by the field").toEqual({
			field: "audience",
			relation: AUDIENCE_RELATION,
			shown: { address: { persistedAs: "Group", id: "g1" }, text: "dev-group" },
		});
		expect(cardModel(note({}), NOTE).actor, "the author property, where the caller doesn't read the record").toEqual({ text: ME, origin: "https://site.test" });
	});

	it("addresses a record held only as a reference, which states its id in its IRI alone", () => {
		expect(cardModel({ "@id": recordIri(NOTE_LABEL, "n1"), "@type": NOTE_LABEL, [CARD_KEY]: { refs: {} } }, NOTE).address).toEqual({ persistedAs: NOTE_LABEL, id: "n1" });
	});

	it("states the record's access against the levels its type permits, and its time and whether it was edited", () => {
		expect(cardModel(note({}), NOTE).access).toEqual({ state: ACCESS_STATE.permitted, level: Access.unrestricted, expected: NOTE.declared.accessLevels });
		expect(cardModel(note({}, { accessLevel: undefined }), NOTE).access.state, "a record without a level").toBe(ACCESS_STATE.unknown);
		expect(cardModel(note({}), NOTE).time).toEqual({ iso: AT, edited: false });
		expect(cardModel(note({}, { updated: "2026-11-28T11:00:00.000Z" }), NOTE).time?.edited).toBe(true);
	});

	it("states the EARL outcome a type declares, as its own field or through the result it reaches, with the record that states it, and none where neither is read", () => {
		const outcomeOfCard = (label: string, fields: Record<string, unknown>, refs: TCardProjection["refs"] = {}) =>
			cardModel(
				{ "@id": `record:${label}/e1`, "@type": label, id: "e1", generatedAtTime: AT, accessLevel: Access.unrestricted, ...fields, [CARD_KEY]: { refs } },
				typeOf(label, earlDomainDefinitions),
			).outcome;
		const result = { id: "r1", persistedAs: EARL_LABEL.testResult, displayLabel: EARL_OUTCOME.failed };
		expect(outcomeOfCard(EARL_LABEL.assertion, {}, { [EARL_ASSERTION_EDGE.result]: [result] })).toEqual({
			outcome: EARL_OUTCOME.failed,
			statedBy: { persistedAs: EARL_LABEL.testResult, id: "r1" },
		});
		expect(outcomeOfCard(EARL_LABEL.testResult, { outcome: EARL_OUTCOME.passed })).toEqual({
			outcome: EARL_OUTCOME.passed,
			statedBy: { persistedAs: EARL_LABEL.testResult, id: "e1" },
		});
		expect(outcomeOfCard(EARL_LABEL.assertion, {}), "a caller that doesn't read the result").toBeUndefined();
		expect(cardModel(note({}), NOTE).outcome, "a type that declares no outcome").toBeUndefined();
	});

	it("shows the body's excerpt, without the name its text gives it, else a summary of the record's fields", () => {
		const withBody = cardModel(
			note(
				{ body: { text: "- [Retries](/?col=n2) now record each attempt.", mediaType: "text/markdown", truncated: true, totalChars: 900 } },
				{ name: "Retries now record each…" },
			),
			NOTE,
		);
		expect(withBody.body).toEqual({ text: "- [Retries](/?col=n2) now record each attempt.", truncated: true, markdown: true });
		expect(withBody.headline, "the name taken from the text").toBeUndefined();
		expect(withBody.summary).toEqual([]);
		const bare = cardModel(note({}, { seqPath: "0.1.2", startedAtTime: AT, endedAtTime: AT }), NOTE);
		expect(bare.summary.length).toBeLessThanOrEqual(MAX_SUMMARY_FIELDS);
		expect(bare.summary.map(({ field }) => field)).not.toContain("id");
		expect(
			bare.summary.map(({ field }) => field),
			"the field the actor slot shows",
		).not.toContain("author");
	});

	it("leads with the field a type declares as its name, which titles the type where its display label is unstated, and doesn't summarize it again", () => {
		expect(NOTE.declared.displayLabel, "the catalog titles the Note by the field it declares as its name").toBe("name");
		const named = cardModel(note({}, { name: "The back door sticks" }), NOTE);
		expect(named.headline, "the record's name, as an email's subject").toBe("The back door sticks");
		expect(
			named.summary.map(({ field }) => field),
			"the summary of a card without a body",
		).not.toContain("name");
	});

	it("leads with the title of the record that titles its type, and leaves out a field that holds one value in every record of the type", () => {
		const TAGGING = typeOf(TAGGING_LABEL, [taggingDomainDefinition, conceptDomainDefinition]);
		const concept = { id: "verified", persistedAs: CONCEPT_LABEL, displayLabel: "Verified" };
		const fields = { "@id": recordIri(TAGGING_LABEL, "t1"), "@type": TAGGING_LABEL, id: "t1", motivatedBy: OA_TAGGING, generatedAtTime: AT, accessLevel: Access.unrestricted };
		const card = cardModel({ ...fields, [CARD_KEY]: { refs: { [LinkRelations.HAS_BODY.rel]: [concept] } } }, TAGGING);
		expect([card.headline, card.summary]).toEqual([concept.displayLabel, []]);
	});

	it("counts each tally that holds a record, and marks the caller's own", () => {
		const model = cardModel(note({ tallies: { narrate: { total: 2 }, measure: { total: 0 } } }), NOTE);
		expect(model.counts).toEqual([{ id: "narrate", threads: true, label: REPLIES_TALLY_LABEL, total: 2, saturated: false, mine: false, buckets: undefined, from: NOTE_LABEL }]);
	});

	it("refuses a record that doesn't carry its card", () => {
		expect(() => cardOf({ "@id": "record:note/n1" })).toThrow(cardMissingRefusal("record:note/n1"));
	});
});

describe("a group of the records that reach a record", () => {
	it("states the relation, the count and the card of each record, and is absent where no record reaches the record", () => {
		const relation = { edge: "mentions", phrase: "mentions" };
		const group = incomingGroupOf(relation, { vertices: [note({})], total: 7, saturated: true }, NOTE);
		expect(group).toMatchObject({ from: NOTE_LABEL, edge: "mentions", phrase: "mentions", counts: { total: 7, saturated: true } });
		expect(group?.cards.map((card) => card.address)).toEqual([{ persistedAs: NOTE_LABEL, id: "n1" }]);
		expect(incomingGroupOf(relation, { vertices: [], total: 0, saturated: false }, NOTE)).toBeUndefined();
	});
});

describe("a tagging's card on its concept's page", () => {
	const TAGGING = typeOf(TAGGING_LABEL, [taggingDomainDefinition, conceptDomainDefinition]);
	const concept = { id: "trip", persistedAs: CONCEPT_LABEL, displayLabel: "Trip" };
	const tagged = { id: "e1", persistedAs: NOTE_LABEL, displayLabel: "Museum hours" };
	const tagging = (refs: TCardProjection["refs"]) => ({
		...{ "@id": "record:tagging/t1", "@type": TAGGING_LABEL, id: "t1", motivatedBy: OA_TAGGING, generatedAtTime: AT, accessLevel: Access.unrestricted },
		[CARD_KEY]: { refs: { [LinkRelations.HAS_BODY.rel]: [concept], ...refs } },
	});
	const cardThrough = (edge: string, refs: TCardProjection["refs"]) =>
		incomingGroupOf({ edge, phrase: edge }, { vertices: [tagging(refs)], total: 1, saturated: false }, TAGGING)?.cards[0];

	it("is headed by the record it tags and opens it, since its own title is the page's, and keeps its own title where the reader doesn't read that record", () => {
		const target = { [LinkRelations.TARGET.rel]: [tagged] };
		expect(cardThrough(LinkRelations.HAS_BODY.rel, target)).toMatchObject({
			address: { persistedAs: TAGGING_LABEL, id: "t1" },
			headline: "Museum hours",
			headlineOf: { persistedAs: NOTE_LABEL, id: "e1" },
		});
		for (const [edge, refs] of [
			[LinkRelations.TARGET.rel, target],
			[LinkRelations.HAS_BODY.rel, {}],
		] as const) {
			const card = cardThrough(edge, refs);
			expect(card?.headline, edge).toBe("Trip");
			expect(card?.headlineOf, edge).toBeUndefined();
		}
	});
});

describe("a record's outcomes", () => {
	it("states the count of the records it generated and the card of each, which an empty read leaves empty", () => {
		const outcomes = outcomesOf({ vertices: [note({})], total: 3, saturated: false }, () => NOTE);
		expect(outcomes.counts).toEqual({ total: 3, saturated: false });
		expect(outcomes.cards.map((card) => card.address)).toEqual([{ persistedAs: NOTE_LABEL, id: "n1" }]);
		expect(outcomesOf({ vertices: [], total: 0, saturated: false }, () => NOTE)).toEqual({ counts: { total: 0, saturated: false }, cards: [] });
	});
});
