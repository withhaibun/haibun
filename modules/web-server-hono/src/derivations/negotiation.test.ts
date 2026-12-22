import { describe, expect, it } from "vitest";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { negotiated } from "./negotiation.js";

const FORMATS = [MEDIA_TYPE.jsonld, MEDIA_TYPE.html, MEDIA_TYPE.turtle].map((mediaType) => ({ mediaType }));
const chosen = (accept: string | undefined) => negotiated(accept, FORMATS)?.mediaType;

describe("the format a request prefers", () => {
	it.each([
		{ what: "no header", accept: undefined, format: MEDIA_TYPE.jsonld },
		{ what: "an empty header", accept: "", format: MEDIA_TYPE.jsonld },
		{ what: "any type", accept: "*/*", format: MEDIA_TYPE.jsonld },
		{ what: "a browser's header", accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,*/*;q=0.8", format: MEDIA_TYPE.html },
		{ what: "a type beside any type of the same quality", accept: "*/*, text/turtle", format: MEDIA_TYPE.turtle },
		{ what: "two types of different quality", accept: "text/turtle;q=0.5, application/ld+json;q=0.4", format: MEDIA_TYPE.turtle },
		{ what: "a family", accept: "text/*", format: MEDIA_TYPE.html },
		{ what: "a family that refuses one of its types", accept: "text/*, text/html;q=0", format: MEDIA_TYPE.turtle },
		{ what: "a type written in upper case", accept: "TEXT/TURTLE", format: MEDIA_TYPE.turtle },
	])("is $format for $what", ({ accept, format }) => {
		expect(chosen(accept)).toBe(format);
	});

	it("is none where the request accepts no format served, or refuses each", () => {
		expect(chosen("image/png")).toBeUndefined();
		expect(chosen("*/*;q=0")).toBeUndefined();
	});
});
