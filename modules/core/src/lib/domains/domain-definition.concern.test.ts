import { describe, expect, it } from "vitest";
import { concernOfElement, isConcernCurie } from "./domain-definition.js";

describe("the concern a custom element's name states", () => {
	it("reads the part before the first hyphen as the prefix and the rest as the local name", () => {
		expect(concernOfElement("shu-actions-bar")).toBe("shu:actions-bar");
		expect(concernOfElement("shu-graph-source")).toBe("shu:graph-source");
		expect(() => concernOfElement("actions")).toThrow("isn't a custom element's name");
	});

	it("recognizes a concern's CURIE and leaves other text as text", () => {
		expect(isConcernCurie("shu:actions-bar")).toBe(true);
		expect(isConcernCurie("Saved: 3")).toBe(false);
		expect(isConcernCurie("https://example.com")).toBe(false);
	});
});
