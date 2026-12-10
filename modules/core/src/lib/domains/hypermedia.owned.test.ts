import { describe, expect, it } from "vitest";
import { isRepresentation, ownedEdgesOf, ownedParts } from "./hypermedia.js";

describe("the parts a record owns", () => {
	it("names the edges a type declares owns, whatever they are called", () => {
		expect([...ownedEdgesOf({ hasBody: { owns: true }, attachment: { owns: true }, from: {} })].sort()).toEqual(["attachment", "hasBody"]);
	});

	it("names the types the owned edges range over, and not the types of the other edges", () => {
		const edges = [{ owns: true, ranges: ["Body"] }, { owns: true, ranges: ["Text", "File"] }, { ranges: ["Person"] }];
		expect([...ownedParts(edges)].sort()).toEqual(["Body", "File", "Text"]);
	});
});

describe("the owned parts whose text is their owner's", () => {
	it("holds a type that declares a content and a media type and no name of its own", () => {
		expect(isRepresentation({ id: "identifier", content: "content", mediaType: "mediaType" })).toBe(true);
	});

	it("doesn't hold a type with a name of its own, as a File an Email owns", () => {
		expect(isRepresentation({ id: "identifier", name: "name", mimeType: "mediaType", bodyMarkdown: "content" })).toBe(false);
	});

	it("doesn't hold a type that declares no content", () => {
		expect(isRepresentation({ id: "identifier", mediaType: "mediaType" })).toBe(false);
	});
});
