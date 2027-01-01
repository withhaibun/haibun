/** The notes anchored in a record: parsed from the site's annotations step, or walked from the quads the page holds. */
import { PAGE_AGAIN } from "../domains/refusal.js";
import { describe, expect, it } from "vitest";
import { matchesQuadPattern, type TQuad } from "@haibun/core/lib/quad-types.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { servedTypes } from "@haibun/core/lib/test/declared-types.js";
import { MAX_PAGE_ROWS } from "@haibun/core/lib/domains/hypermedia.js";
import {
	BODY_LABEL,
	NOTE_AUTHOR_FIELD,
	NOTE_LABEL,
	LinkRelations,
	SOURCE_DIGEST,
	SPECIFIC_RESOURCE_LABEL,
	TEXT_QUOTE_SELECTOR_LABEL,
	annotationListOf,
	noteAnnotation,
	Access,
} from "@haibun/core/lib/domains/resources.js";
import { annotationsHeld, annotationsOnSite, pastPageLimitRefusal, type TAnnotationScope } from "./annotations.js";

const quad = (namedGraph: string, subject: string, predicate: string, object: unknown, objectType?: string): TQuad => ({
	accessLevel: Access.confidential,
	namedGraph,
	subject,
	predicate,
	object,
	timestamp: 1,
	...(objectType === undefined ? {} : { objectType }),
});

/** A note on the record `m-1`'s Body `m-1-body`: its SpecificResource, selector, Note and body, and a link to a second section. */
const HELD: TQuad[] = [
	quad(SPECIFIC_RESOURCE_LABEL, "sr-1", LinkRelations.HAS_SOURCE.rel, "m-1-body", BODY_LABEL),
	quad(SPECIFIC_RESOURCE_LABEL, "sr-1", LinkRelations.HAS_SELECTOR.rel, "sel-1", TEXT_QUOTE_SELECTOR_LABEL),
	quad(SPECIFIC_RESOURCE_LABEL, "sr-1", SOURCE_DIGEST, "digest-1"),
	quad(TEXT_QUOTE_SELECTOR_LABEL, "sel-1", LinkRelations.EXACT.rel, "a passage"),
	quad(TEXT_QUOTE_SELECTOR_LABEL, "sel-1", LinkRelations.PREFIX.rel, "before "),
	quad(NOTE_LABEL, "c-1", LinkRelations.TARGET.rel, "sr-1", SPECIFIC_RESOURCE_LABEL),
	quad(NOTE_LABEL, "c-1", LinkRelations.ATTRIBUTED_TO.rel, "did:example:reader"),
	quad(NOTE_LABEL, "c-1", LinkRelations.HAS_BODY.rel, "b-1", BODY_LABEL),
	quad(BODY_LABEL, "b-1", LinkRelations.CONTENT.rel, "a *note*"),
	quad(BODY_LABEL, "b-1", LinkRelations.MEDIA_TYPE.rel, MEDIA_TYPE.markdown),
	quad(BODY_LABEL, "m-1-body", LinkRelations.CONTENT.rel, "before a passage"),
	quad(BODY_LABEL, "m-1-body", LinkRelations.MEDIA_TYPE.rel, MEDIA_TYPE.plain),
	quad(NOTE_LABEL, "c-1", LinkRelations.LINKS_TO.rel, "sr-2", SPECIFIC_RESOURCE_LABEL),
	quad(SPECIFIC_RESOURCE_LABEL, "sr-2", LinkRelations.HAS_SOURCE.rel, "m-2-body", BODY_LABEL),
	quad(SPECIFIC_RESOURCE_LABEL, "sr-2", LinkRelations.HAS_SELECTOR.rel, "sel-2", TEXT_QUOTE_SELECTOR_LABEL),
	quad(TEXT_QUOTE_SELECTOR_LABEL, "sel-2", LinkRelations.EXACT.rel, "another section"),
];

function holding(quads: TQuad[], call: TAnnotationScope["call"]): TAnnotationScope {
	const noteRelations = {
		[LinkRelations.TARGET.rel]: [SPECIFIC_RESOURCE_LABEL],
		[LinkRelations.LINKS_TO.rel]: [SPECIFIC_RESOURCE_LABEL],
		[LinkRelations.HAS_BODY.rel]: [BODY_LABEL],
	};
	const declarations = servedTypes({ [NOTE_LABEL]: { relations: noteRelations }, Person: { relations: { [LinkRelations.CITES_AS_EVIDENCE.rel]: [SPECIFIC_RESOURCE_LABEL] } } });
	return {
		call,
		quads: (pattern) => Promise.resolve(quads.filter((q) => matchesQuadPattern(q, pattern))),
		declaresRelation: (label, rel) => declarations.of(label)?.edges[rel] !== undefined,
		properties: (label): Record<string, string> => (label === NOTE_LABEL ? { [NOTE_AUTHOR_FIELD]: LinkRelations.ATTRIBUTED_TO.rel } : { confidence: LinkRelations.TAG.rel }),
	};
}
const refusing: TAnnotationScope["call"] = () => Promise.resolve({ ok: false, refusal: { error: "the site refuses", remedy: PAGE_AGAIN } });

describe("the notes anchored in a record", () => {
	it("walks the quads the page holds to each note on the record, with its quote, author, body and linked sections", async () => {
		const scope = holding(HELD, refusing);
		expect(await annotationsHeld(scope, new Set(["m-1-body"]))).toMatchObject([
			noteAnnotation("c-1", {
				specificResourceId: "sr-1",
				source: "m-1-body",
				sourceDigest: "digest-1",
				exact: "a passage",
				prefix: "before ",
				record: { [NOTE_AUTHOR_FIELD]: "did:example:reader" },
				body: "a *note*",
				links: [{ exact: "another section" }],
			}),
		]);
		expect(await annotationsHeld(scope, new Set(["m-3-body"]))).toEqual([]);
	});

	it("reads every declared relation to a passage with its record fields, and excludes an undeclared edge", async () => {
		const scope = holding(
			[
				...HELD,
				quad("Person", "carol", LinkRelations.CITES_AS_EVIDENCE.rel, "sr-1", SPECIFIC_RESOURCE_LABEL),
				quad("Person", "carol", "confidence", 0.94),
				quad("Person", "carol", LinkRelations.TAG.rel, 0.1),
				quad("Person", "carol", "undeclaredField", "not served"),
				quad("Undeclared", "unrelated", LinkRelations.CITES_AS_EVIDENCE.rel, "sr-1", SPECIFIC_RESOURCE_LABEL),
			],
			refusing,
		);
		const annotations = await annotationsHeld(scope, new Set(["m-1-body"]));
		expect(annotations.map(({ type, rel }) => `${type}:${rel}`).sort()).toEqual([`${NOTE_LABEL}:${LinkRelations.TARGET.rel}`, `Person:${LinkRelations.CITES_AS_EVIDENCE.rel}`]);
		expect(annotations.find(({ type }) => type === "Person")).toMatchObject({
			id: "carol",
			rel: LinkRelations.CITES_AS_EVIDENCE.rel,
			specificResourceId: "sr-1",
			exact: "a passage",
		});
		expect(annotations.find(({ type }) => type === "Person")?.record).toEqual({ confidence: 0.94 });
	});

	it("keeps each cited passage of one record, including a passage without a Note", async () => {
		const scope = holding(
			[
				...HELD,
				quad(SPECIFIC_RESOURCE_LABEL, "sr-3", LinkRelations.HAS_SOURCE.rel, "m-1-body", BODY_LABEL),
				quad(SPECIFIC_RESOURCE_LABEL, "sr-3", LinkRelations.HAS_SELECTOR.rel, "sel-2", TEXT_QUOTE_SELECTOR_LABEL),
				quad(SPECIFIC_RESOURCE_LABEL, "sr-3", SOURCE_DIGEST, "digest-1"),
				quad("Person", "carol", LinkRelations.CITES_AS_EVIDENCE.rel, "sr-1", SPECIFIC_RESOURCE_LABEL),
				quad("Person", "carol", LinkRelations.CITES_AS_EVIDENCE.rel, "sr-3", SPECIFIC_RESOURCE_LABEL),
			],
			refusing,
		);
		const annotations = (await annotationsHeld(scope, new Set(["m-1-body"]))).filter(({ type }) => type === "Person");
		expect(annotations.map(({ specificResourceId, exact }) => [specificResourceId, exact])).toEqual([
			["sr-1", "a passage"],
			["sr-3", "another section"],
		]);
	});

	it("doesn't assign an ambiguous vocabulary value to several declared fields", async () => {
		const scope = holding(
			[
				...HELD,
				quad("Person", "carol", LinkRelations.CITES_AS_EVIDENCE.rel, "sr-1", SPECIFIC_RESOURCE_LABEL),
				quad("Person", "carol", LinkRelations.TAG.rel, 0.1),
				quad("Person", "carol", "confidence", 0.94),
			],
			refusing,
		);
		scope.properties = () => ({ confidence: LinkRelations.TAG.rel, category: LinkRelations.TAG.rel });
		const person = (await annotationsHeld(scope, new Set(["m-1-body"]))).find(({ type }) => type === "Person");
		expect(person?.record).toEqual({ confidence: 0.94 });
	});

	it("refuses a passage whose declared links exceed the page bound", async () => {
		const scope = holding(
			[
				...HELD.filter(({ namedGraph }) => namedGraph !== NOTE_LABEL),
				...Array.from({ length: MAX_PAGE_ROWS + 1 }, (_, index) => quad("Person", `p-${index}`, LinkRelations.CITES_AS_EVIDENCE.rel, "sr-1", SPECIFIC_RESOURCE_LABEL)),
			],
			refusing,
		);
		await expect(annotationsHeld(scope, new Set(["m-1-body"]))).rejects.toThrow(pastPageLimitRefusal("sr-1", MAX_PAGE_ROWS + 1, MAX_PAGE_ROWS));
	});

	it("parses the site's notes, and returns the site's refusal", async () => {
		const note = noteAnnotation("c-1", { specificResourceId: "sr-1", exact: "a passage", source: "m-1-body", sourceDigest: "digest-1" });
		const site: TAnnotationScope["call"] = (_step, _params, _why, schema) => Promise.resolve({ ok: true as const, value: schema.parse(annotationListOf([note])) });
		expect(await annotationsOnSite(holding([], site), "Email", "m-1")).toEqual({ ok: true, value: [note] });
		expect(await annotationsOnSite(holding([], refusing), "Email", "m-1")).toEqual({ ok: false, refusal: { error: "the site refuses", remedy: PAGE_AGAIN } });
	});

	it("refuses a site's notes that don't match the annotations step's products", async () => {
		const malformed: TAnnotationScope["call"] = (_step, _params, _why, schema) =>
			Promise.resolve({ ok: true as const, value: schema.parse({ annotations: [{ exact: "a passage" }] }) });
		await expect(annotationsOnSite(holding([], malformed), "Email", "m-1")).rejects.toThrow();
	});
});
