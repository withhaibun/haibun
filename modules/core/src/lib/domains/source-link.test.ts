import { describe, expect, it } from "vitest";
import { SourceBasesTextSchema, sourceLink } from "./source-link.js";

const location = {
	path: "/checkout/modules/core/src/steps/haibun-stepper.ts",
	lineNumber: 12,
	package: "@haibun/core",
	fromRepository: "modules/core/src/steps/haibun-stepper.ts",
};
const fileUrl = (file: string) => `file://${file}`;

describe("a declaration's source link", () => {
	it("resolves its path under the base of the longest prefix of its package's name, with its line as the fragment", () => {
		const bases = { "@haibun/": "https://example.org/haibun/blob/main/", "@haibun/core": "https://example.org/core/blob/v4/" };
		expect(sourceLink(location, bases, fileUrl)).toEqual({
			package: "@haibun/core",
			path: "modules/core/src/steps/haibun-stepper.ts",
			line: 12,
			href: "https://example.org/core/blob/v4/modules/core/src/steps/haibun-stepper.ts#L12",
		});
	});

	it("is its file's URL where the bases don't name a prefix of its package's name", () => {
		expect(sourceLink(location, { "@other/": "https://example.org/other/" }, fileUrl).href).toBe("file:///checkout/modules/core/src/steps/haibun-stepper.ts#L12");
	});

	it("reads its bases from JSON text, and refuses text that isn't JSON or a base that isn't an IRI", () => {
		expect(SourceBasesTextSchema.parse('{"@haibun/":"https://example.org/"}')).toEqual({ "@haibun/": "https://example.org/" });
		expect(SourceBasesTextSchema.safeParse("{not json").success).toBe(false);
		expect(SourceBasesTextSchema.safeParse('{"@haibun/":"not an iri"}').success).toBe(false);
	});
});
