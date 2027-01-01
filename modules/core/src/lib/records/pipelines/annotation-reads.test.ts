import { describe, expect, it } from "vitest";
import { MEDIA_TYPE } from "../../domains/media-types.js";
import { bodyDomainDefinition, readingDomainDefinition, specificResourceDomainDefinition, textQuoteSelectorDomainDefinition } from "../../domains/resource-domains.js";
import { Access, BODY_LABEL, LinkRelations, NOTE_LABEL, noteDomainDefinition } from "../../domains/resources.js";
import { storeOfDomains, testStepRecord, TEST_LEVELS } from "../../test/declared-types.js";
import { readAnnotations } from "./annotation-reads.js";
import { writeAnnotation } from "./discourse-writes.js";

/** A link vocabulary that doesn't type a link, so a note's text states no fact besides its annotation. */
const noLinkVocabulary = { relRange: () => undefined, isType: () => false, types: () => [], typeOf: () => undefined, locatedAt: () => undefined };

describe("readAnnotations", () => {
	const DOC = {
		"@type": BODY_LABEL,
		id: "doc-1",
		accessLevel: Access.confidential,
		content: "Here is a passage of the document, and a clause 11.1.27 after it.",
		mediaType: MEDIA_TYPE.plain,
		generatedAtTime: "2026-07-01T00:00:00.000Z",
	};
	const written = { author: "did:site:0", step: testStepRecord("0.1"), at: DOC.generatedAtTime, accessLevel: Access.confidential };
	const holdingDoc = async () => {
		const store = storeOfDomains(
			[noteDomainDefinition, bodyDomainDefinition, specificResourceDomainDefinition, textQuoteSelectorDomainDefinition, readingDomainDefinition],
			TEST_LEVELS,
		);
		await store.merge(DOC);
		return store;
	};

	it("reads a note that links one quote with that quote once: at the passage it annotates, and without a link at the passage it links", async () => {
		const store = await holdingDoc();
		const { noteId } = await writeAnnotation(store, noLinkVocabulary, written, {
			label: BODY_LABEL,
			id: DOC.id,
			exact: "a passage",
			text: "A note.",
			links: [{ exact: "11.1.27" }],
		});
		expect(await store.query({ subject: noteId, predicate: LinkRelations.LINKS_TO.rel, namedGraph: NOTE_LABEL }), "the note states one linksTo object").toHaveLength(1);
		const { annotations, kinds } = await readAnnotations(store, BODY_LABEL, DOC.id);
		expect(annotations.map(({ id, rel, exact, links }) => ({ id, rel, exact, links }))).toEqual([
			{ id: noteId, rel: LinkRelations.TARGET.rel, exact: "a passage", links: [{ exact: "11.1.27" }] },
			{ id: noteId, rel: LinkRelations.LINKS_TO.rel, exact: "11.1.27", links: undefined },
		]);
		expect(kinds.map(({ type, rel, total }) => ({ type, rel, total }))).toEqual(
			[LinkRelations.TARGET.rel, LinkRelations.LINKS_TO.rel].map((rel) => ({ type: NOTE_LABEL, rel, total: 1 })),
		);
	});

	it("reads a note that links two quotes at each linked passage with the other quote it links", async () => {
		const store = await holdingDoc();
		await writeAnnotation(store, noLinkVocabulary, written, {
			label: BODY_LABEL,
			id: DOC.id,
			exact: "a passage",
			text: "A note.",
			links: [{ exact: "11.1.27" }, { exact: "a clause" }],
		});
		const { annotations } = await readAnnotations(store, BODY_LABEL, DOC.id);
		expect(new Map(annotations.map(({ exact, links }) => [exact, links]))).toEqual(
			new Map([
				["a passage", [{ exact: "11.1.27" }, { exact: "a clause" }]],
				["11.1.27", [{ exact: "a clause" }]],
				["a clause", [{ exact: "11.1.27" }]],
			]),
		);
	});
});
