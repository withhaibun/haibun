import { describe, expect, it } from "vitest";
import { Access, CONCEPT_LABEL, LinkRelations, NOTE_LABEL, TAGGING_LABEL, noteDomainDefinition, AccessQuery } from "./resources.js";
import { OA_TAGGING } from "./vocabularies.js";
import { bodyDomainDefinition } from "./resource-domains.js";
import { conceptDomainDefinition, taggingDomainDefinition } from "./taxonomy-domains.js";
import { referenceTo } from "../records/domains/unit.js";
import { inTestStep, OPEN_TEST_LEVELS, storeOfDomains } from "../test/declared-types.js";
import type { AccessLevel } from "./access-levels.js";
import { callerAt, runInCall } from "./capability-context.js";
import { EVERY_ACTION } from "./actions.js";
import { recordOf } from "../records/pipelines/record-reads.js";
import { attributionWriteRefusal, unremovableRefusal } from "../records/derivations/recall.js";

const AT = "2026-12-04T00:00:00.000Z";
const TAGGER = "did:example:reader";
/** Runs `write` for `principal`, a caller that proved its key. */
const as = <T>(principal: string, write: () => Promise<T>) => runInCall(callerAt({ held: [EVERY_ACTION], principal }), write);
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
		const note = await inTestStep("0.1", async () => {
			await store.create({ "@type": CONCEPT_LABEL, id: "verified", prefLabel: "verified", generatedAtTime: AT, accessLevel: Access.unrestricted });
			return await store.create({ "@type": NOTE_LABEL, author: TAGGER, generatedAtTime: AT, accessLevel: Access.confidential, body: "the tagged note" });
		});
		const first = await as(TAGGER, () => store.create(tagging(note, Access.confidential)));
		expect(await as(TAGGER, () => store.merge(tagging(note, Access.confidential))), "the same tagger, record and concept name one tagging").toBe(first);
		await expect(as(TAGGER, () => store.merge(tagging(note, Access.unrestricted)))).rejects.toThrow("read more widely than");
	});

	it("lets the tagger remove their tagging, and refuses another caller, who recalls it by stating when it stopped holding", async () => {
		const store = storeOfTags();
		const tagged = await inTestStep("0.1", async () => {
			await store.create({ "@type": CONCEPT_LABEL, id: "verified", prefLabel: "verified", generatedAtTime: AT, accessLevel: Access.unrestricted });
			return await store.create({ "@type": NOTE_LABEL, author: TAGGER, generatedAtTime: AT, accessLevel: Access.unrestricted, body: "the tagged note" });
		}).then((note) => as(TAGGER, () => store.create(tagging(note, Access.confidential))));
		const removal = { label: TAGGING_LABEL, id: tagged };
		await expect(as("did:example:other", () => store.remove(removal))).rejects.toThrow(unremovableRefusal(removal, [TAGGER], "did:example:other"));
		await runInCall(callerAt({ held: [EVERY_ACTION], principal: "did:example:other" }), async () =>
			store.update({ accessLevel: Access.unrestricted, "@type": TAGGING_LABEL, id: tagged, [LinkRelations.INVALIDATED_AT_TIME.rel]: AT }, await store.versionOf(removal)),
		);
		expect(await recordOf(store, TAGGING_LABEL, tagged, AccessQuery.all), "another caller's recall keeps the tagging, stating when it stopped holding").toMatchObject({
			invalidatedAtTime: AT,
		});
		await as(TAGGER, () => store.remove(removal));
		expect(await store.query({ subject: tagged, namedGraph: TAGGING_LABEL }), "the tagger's removal removes it").toEqual([]);
	});

	it("refuses a recall that states its time as text other than an ISO 8601 date and time", async () => {
		const store = storeOfTags();
		const note = await inTestStep("0.1", async () => {
			await store.create({ "@type": CONCEPT_LABEL, id: "verified", prefLabel: "verified", generatedAtTime: AT, accessLevel: Access.unrestricted });
			return await store.create({ "@type": NOTE_LABEL, author: TAGGER, generatedAtTime: AT, accessLevel: Access.unrestricted, body: "the tagged note" });
		});
		const tagged = await as(TAGGER, () => store.create(tagging(note, Access.confidential)));
		const removal = { label: TAGGING_LABEL, id: tagged };
		const recallAt = async (at: string) =>
			as("did:example:other", async () =>
				store.update({ accessLevel: Access.unrestricted, "@type": TAGGING_LABEL, id: tagged, [LinkRelations.INVALIDATED_AT_TIME.rel]: at }, await store.versionOf(removal)),
			);
		await expect(recallAt(`yesterday", "accessLevel": "${Access.unrestricted}`)).rejects.toThrow();
		await recallAt(AT);
		expect(await recordOf(store, TAGGING_LABEL, tagged, AccessQuery.all)).toMatchObject({ invalidatedAtTime: AT });
	});

	it("attributes a tagging to the principal who writes it, and refuses one that states another principal", async () => {
		const store = storeOfTags();
		const note = await inTestStep("0.1", async () => {
			await store.create({ "@type": CONCEPT_LABEL, id: "verified", prefLabel: "verified", generatedAtTime: AT, accessLevel: Access.unrestricted });
			return await store.create({ "@type": NOTE_LABEL, author: TAGGER, generatedAtTime: AT, accessLevel: Access.unrestricted, body: "the tagged note" });
		});
		const { [LinkRelations.ATTRIBUTED_TO.rel]: _stated, ...unattributed } = tagging(note, Access.confidential);
		const tagged = await as(TAGGER, () => store.create(unattributed));
		const [attributed] = await store.query({ subject: tagged, predicate: LinkRelations.ATTRIBUTED_TO.rel, namedGraph: TAGGING_LABEL });
		expect(attributed?.object, "a tagging that leaves its tagger out is the writer's").toBe(TAGGER);
		await expect(
			as("did:example:other", () => store.create(tagging(note, Access.confidential))),
			"a tagging that names another tagger",
		).rejects.toThrow(attributionWriteRefusal(TAGGING_LABEL, LinkRelations.ATTRIBUTED_TO.rel, [TAGGER], "did:example:other"));
	});
});
