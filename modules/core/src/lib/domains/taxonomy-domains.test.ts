import { describe, expect, it } from "vitest";
import { Access, CONCEPT_LABEL, LinkRelations, NOTE_LABEL, TAGGING_LABEL, noteDomainDefinition } from "./resources.js";
import { OA_TAGGING } from "./vocabularies.js";
import { bodyDomainDefinition } from "./resource-domains.js";
import { conceptDomainDefinition, taggingDomainDefinition } from "./taxonomy-domains.js";
import { referenceTo } from "../records/domains/unit.js";
import { inTestStep, OPEN_TEST_LEVELS, storeOfDomains } from "../test/declared-types.js";
import type { AccessLevel } from "./access-levels.js";

const AT = "2026-12-04T00:00:00.000Z";
const TAGGER = "did:example:reader";
const storeOfTags = () => storeOfDomains([noteDomainDefinition, bodyDomainDefinition, conceptDomainDefinition, taggingDomainDefinition], OPEN_TEST_LEVELS);
const tagging = (target: string, accessLevel: AccessLevel) => ({
	"@type": TAGGING_LABEL,
	motivatedBy: OA_TAGGING,
	generatedAtTime: AT,
	accessLevel,
	[LinkRelations.TARGET.rel]: referenceTo(NOTE_LABEL, target),
	[LinkRelations.HAS_BODY.rel]: referenceTo(CONCEPT_LABEL, "verified"),
	[LinkRelations.ATTRIBUTED_TO.rel]: referenceTo("Principal", TAGGER),
});

describe("a tag's concept and the tagging that tags a record with it", () => {
	it("tags a record once for each tagger and concept, and refuses a tagging read more widely than the record it tags", async () => {
		const store = storeOfTags();
		await inTestStep("0.1", async () => {
			await store.create({ "@type": CONCEPT_LABEL, id: "verified", prefLabel: "verified", generatedAtTime: AT, accessLevel: Access.public });
			const note = await store.create({ "@type": NOTE_LABEL, author: TAGGER, accessLevel: Access.opened, body: "the tagged note" });
			const first = await store.create(tagging(note, Access.private));
			expect(await store.merge(tagging(note, Access.private)), "the same tagger, record and concept name one tagging").toBe(first);
			await expect(store.create(tagging(note, Access.public))).rejects.toThrow("read more widely than");
		});
	});
});
