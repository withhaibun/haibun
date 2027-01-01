import { describe, expect, it } from "vitest";
import * as z from "zod";
import { Access, BODY_DIGEST, BODY_LABEL, LinkRelations } from "../../domains/resources.js";
import { bodyDigestWithoutFormsRefusal, bodyFormWithoutTextRefusal, withBodies } from "./unit-bodies.js";
import { MEDIA_TYPE } from "../../domains/media-types.js";
import {
	bodyDigestOf,
	bodyIdOf,
	bodyKindsOf,
	bodyNoTextRefusal,
	bodyTwoTextsRefusal,
	bodyUnrankedRefusal,
	bodyOfForms,
	DEFAULT_BODY_KIND,
	formIn,
	preferredMediaType,
	preferredReading,
	readingKey,
	readingsOf,
	storedFieldsOf,
} from "./bodies.js";
import { dependentRequired } from "../../domains/json-schema-of.js";
import { fromJsonText } from "../../domains/json-text.js";

const CONTENT = LinkRelations.CONTENT.rel;
/** A type whose records link their Bodies. */
const RECORD = "Email";
const plain = { mediaType: MEDIA_TYPE.plain, content: "plain text" };
const markdown = { mediaType: MEDIA_TYPE.markdown, content: "*md*" };
const html = { mediaType: MEDIA_TYPE.html, content: "<p>html</p>" };

describe("a Body's text, chosen among its forms", () => {
	it("is the markdown where a write holds it, then the plain text, then the HTML, with each other form a representation", () => {
		expect(bodyOfForms([plain, html, markdown], "an email's Body")).toEqual({ ...markdown, representations: [plain, html] });
		expect(bodyOfForms([html, plain], "an email's Body")).toEqual({ ...plain, representations: [html] });
		expect(bodyOfForms([html], "an email's Body")).toEqual(html);
	});

	it("is the one form of a Body of one form, whatever its media type", () => {
		expect(preferredMediaType([MEDIA_TYPE.json], "a tool call's parameters")).toBe(MEDIA_TYPE.json);
	});

	it("is refused for a Body without a form, with two forms in one media type, or with several forms one of which BODY_PREFERENCE doesn't order", () => {
		expect(() => preferredMediaType([], "a Body")).toThrow(bodyNoTextRefusal("a Body"));
		expect(() => preferredMediaType([MEDIA_TYPE.plain, MEDIA_TYPE.plain], "a Body")).toThrow(bodyTwoTextsRefusal("a Body", [MEDIA_TYPE.plain, MEDIA_TYPE.plain]));
		expect(() => preferredMediaType([MEDIA_TYPE.plain, MEDIA_TYPE.json], "a Body")).toThrow(bodyUnrankedRefusal("a Body", [MEDIA_TYPE.plain, MEDIA_TYPE.json], [MEDIA_TYPE.json]));
	});
});

describe("the stored fields of a type with content fields", () => {
	const Grant = z.object({ id: z.string(), parent: z.string().optional(), expires: z.string().optional(), document: z.string() }).strict();
	const stored = storedFieldsOf(fromJsonText(dependentRequired(Grant, { parent: ["expires"] })), [{ field: "document", mediaType: MEDIA_TYPE.json }], "Grant");

	it("are its schema's without the content fields, strict where the schema is, and under the schema's rules over several fields", () => {
		expect(stored.safeParse({ id: "root" }).success).toBe(true);
		expect(stored.safeParse({ id: "grant", parent: "root", expires: "2030-01-01T00:00:00Z" }).success).toBe(true);
		expect(stored.safeParse({ id: "grant", parent: "root" }).error?.issues).toMatchObject([{ path: ["expires"] }]);
		expect(stored.safeParse({ id: "root", document: "{}" }).success, "a Body holds the content field").toBe(false);
	});
});

describe("the Bodies a type declares", () => {
	it("are one for each kind, the content fields of a kind holding its forms and a field without a kind holding a form of the record's one Body", () => {
		const kinds = bodyKindsOf("Email", {
			subject: LinkRelations.NAME.rel,
			body: { rel: CONTENT, mediaType: MEDIA_TYPE.plain },
			bodyHtml: { rel: CONTENT, mediaType: MEDIA_TYPE.html },
			result: { rel: CONTENT, mediaType: MEDIA_TYPE.json, kind: "result" },
		});
		expect(Object.fromEntries(kinds)).toEqual({
			[DEFAULT_BODY_KIND]: [
				{ field: "body", mediaType: MEDIA_TYPE.plain },
				{ field: "bodyHtml", mediaType: MEDIA_TYPE.html },
			],
			result: [{ field: "result", mediaType: MEDIA_TYPE.json }],
		});
	});

	it("are refused where one kind holds two texts whose forms BODY_PREFERENCE doesn't order", () => {
		const declared = { params: { rel: CONTENT, mediaType: MEDIA_TYPE.json }, result: { rel: CONTENT, mediaType: MEDIA_TYPE.plain } } as const;
		expect(() => bodyKindsOf("ToolCall", declared)).toThrow(bodyUnrankedRefusal(`ToolCall's Body "${DEFAULT_BODY_KIND}"`, [MEDIA_TYPE.json, MEDIA_TYPE.plain], [MEDIA_TYPE.json]));
	});
});

describe("a Body's id", () => {
	it("names its record by type and id, and its kind, so no two records share one", () => {
		const owners = [
			{ label: "File", id: "a" },
			{ label: "Email", id: "a" },
			{ label: "File", id: "a-default" },
			{ label: "File-a", id: "default" },
		];
		const ids = owners.flatMap((owner) => [DEFAULT_BODY_KIND, "result", "default-result"].map((kind) => bodyIdOf(owner, kind)));
		expect(new Set(ids).size).toBe(ids.length);
		expect(bodyIdOf({ label: "File", id: "a" }, "result"), "the id is drawn from the record's name alone").toBe(ids[1]);
	});
});

describe("the readings of the bodies a record links", () => {
	const listed = { id: "e", mediaType: MEDIA_TYPE.markdown, representations: [{ mediaType: MEDIA_TYPE.plain }, { mediaType: MEDIA_TYPE.html }] };

	it("are each form of each body, with its text where the record carries it", () => {
		expect(readingsOf(RECORD, { hasBody: [listed, { id: "c", ...plain }] })).toEqual([
			{ key: readingKey("e", MEDIA_TYPE.markdown), body: "e", media: MEDIA_TYPE.markdown },
			{ key: readingKey("e", MEDIA_TYPE.plain), body: "e", media: MEDIA_TYPE.plain },
			{ key: readingKey("e", MEDIA_TYPE.html), body: "e", media: MEDIA_TYPE.html },
			{ key: readingKey("c", MEDIA_TYPE.plain), body: "c", media: MEDIA_TYPE.plain, text: plain.content },
		]);
		expect(readingsOf(RECORD, {})).toEqual([]);
		expect(readingsOf(BODY_LABEL, { id: "b", ...markdown, digest: "d" }), "a Body record reads as its own forms, as its view opens a passage of it").toEqual([
			{ key: readingKey("b", MEDIA_TYPE.markdown), body: "b", media: MEDIA_TYPE.markdown, text: markdown.content, digest: "d" },
		]);
	});

	it("refuse a body that doesn't state its media type", () => {
		expect(() => readingsOf(RECORD, { hasBody: [{ id: "x", content: "no media type" }] })).toThrow();
	});

	it("prefer markdown, then plain text, then HTML, then the first reading with text, leaving out an empty reading", () => {
		const read = (...readings: Array<{ media: string; text?: string }>) => preferredReading(readings)?.media;
		expect(read({ media: MEDIA_TYPE.plain }, { media: MEDIA_TYPE.html }, { media: MEDIA_TYPE.markdown })).toBe(MEDIA_TYPE.markdown);
		expect(read({ media: MEDIA_TYPE.html }, { media: MEDIA_TYPE.plain })).toBe(MEDIA_TYPE.plain);
		expect(read({ media: "text/calendar", text: "BEGIN:VCALENDAR" })).toBe("text/calendar");
		expect(read({ media: MEDIA_TYPE.markdown, text: "" }, { media: MEDIA_TYPE.plain, text: "p" })).toBe(MEDIA_TYPE.plain);
		expect(preferredReading([])).toBeUndefined();
	});

	it("select a form of a Body by media type, its text or a representation", () => {
		const read = { id: "e", ...markdown, representations: [plain, html] };
		expect(formIn(read, [MEDIA_TYPE.html])).toBe(html.content);
		expect(formIn(read, [MEDIA_TYPE.json, MEDIA_TYPE.plain])).toBe(plain.content);
		expect(formIn(read, [MEDIA_TYPE.json])).toBeUndefined();
	});
});

describe("the digest of a Body's forms", () => {
	const body = { ...markdown, representations: [plain, html] };
	/** The Body `b` written as a record of its own with `fields`. */
	const written = (fields: Record<string, unknown>) =>
		withBodies(
			{
				verb: "create",
				version: undefined,
				record: { label: BODY_LABEL, id: "b" },
				parts: [{ label: BODY_LABEL, id: "b", fields: { accessLevel: Access.confidential, ...fields }, edges: [] }],
			},
			() => undefined,
		).parts;

	it("changes with an edit to any form, and stays as it is for another order of the forms", () => {
		expect(bodyDigestOf({ ...markdown, representations: [html, plain] })).toBe(bodyDigestOf(body));
		expect(bodyDigestOf({ ...markdown, content: "*md*.", representations: [plain, html] }), "an edit to the text").not.toBe(bodyDigestOf(body));
		expect(bodyDigestOf({ ...markdown, representations: [plain, { ...html, content: "<p>html.</p>" }] }), "an edit to a representation").not.toBe(bodyDigestOf(body));
	});

	it("is stamped by the write of a Body that states its forms, and a write of its level alone leaves it to the store", () => {
		expect(written(body)).toEqual([{ label: BODY_LABEL, id: "b", fields: { accessLevel: Access.confidential, ...body, [BODY_DIGEST]: bodyDigestOf(body) }, edges: [] }]);
		expect(written({}), "a write that doesn't state a form").toEqual([
			{ label: BODY_LABEL, id: "b", fields: { [LinkRelations.ACCESS_LEVEL.rel]: Access.confidential }, edges: [] },
		]);
	});

	it("is refused for a write that states a digest without the forms the digest is drawn from", () => {
		expect(() => written({ [BODY_DIGEST]: "a digest a caller chose" })).toThrow(bodyDigestWithoutFormsRefusal("b"));
	});

	it("is refused for a write that states a form of the Body without its text and its media type", () => {
		expect(() => written({ representations: [html] })).toThrow(bodyFormWithoutTextRefusal("b"));
	});
});
