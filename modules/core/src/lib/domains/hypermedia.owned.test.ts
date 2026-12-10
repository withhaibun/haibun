import { describe, expect, it } from "vitest";
import { ownedEdgesOf, ownedParts } from "./hypermedia.js";

describe("the parts a record owns", () => {
	it("names the edges a type declares owns, whatever they are called", () => {
		expect([...ownedEdgesOf({ hasBody: { owns: true }, attachment: { owns: true }, from: {} })].sort()).toEqual(["attachment", "hasBody"]);
	});

	it("names the types the owned edges range over, and not the types of the other edges", () => {
		const edges = [{ owns: true, ranges: ["Body"] }, { owns: true, ranges: ["Text", "File"] }, { ranges: ["Person"] }];
		expect([...ownedParts(edges)].sort()).toEqual(["Body", "File", "Text"]);
	});
});
