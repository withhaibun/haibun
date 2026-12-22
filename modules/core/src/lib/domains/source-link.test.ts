import { describe, expect, it } from "vitest";
import { SourceBasesTextSchema, isServedSource, lineOfFragment, sourceAddress, sourceLink, type TSourceName } from "./source-link.js";

const location = {
	path: "/checkout/modules/core/src/steps/haibun-stepper.ts",
	lineNumber: 12,
	package: "@haibun/core",
	fromRepository: "modules/core/src/steps/haibun-stepper.ts",
};
const served = (source: TSourceName) => sourceAddress({ namespace: "https://example.org/records/" }, source);

describe("a declaration's source link", () => {
	it("resolves its path under the base of the longest prefix of its package's name, with its line as the fragment", () => {
		const bases = { "@haibun/": "https://example.org/haibun/blob/main/", "@haibun/core": "https://example.org/core/blob/v4/" };
		expect(sourceLink(location, bases, served)).toEqual({
			package: "@haibun/core",
			path: "modules/core/src/steps/haibun-stepper.ts",
			line: 12,
			href: "https://example.org/core/blob/v4/modules/core/src/steps/haibun-stepper.ts#L12",
		});
	});

	it("is the address the instance serves the file at where the bases don't name a prefix of its package's name", () => {
		const link = sourceLink(location, { "@other/": "https://example.org/other/" }, served);
		expect(link.href).toBe("https://example.org/source/%40haibun%2Fcore/modules%2Fcore%2Fsrc%2Fsteps%2Fhaibun-stepper.ts#L12");
		expect(isServedSource(link), "a page tells it from a link under a base").toBe(true);
		expect(isServedSource(sourceLink(location, { "@haibun/": "https://example.org/source/" }, served))).toBe(false);
	});

	it("names its line in its fragment, and another fragment names none", () => {
		expect(["#L12", "#L0", "#L", "#?col=L1", ""].map(lineOfFragment)).toEqual([12, undefined, undefined, undefined, undefined]);
	});

	it("reads its bases from JSON text, and refuses text that isn't JSON or a base that isn't an IRI", () => {
		expect(SourceBasesTextSchema.parse('{"@haibun/":"https://example.org/"}')).toEqual({ "@haibun/": "https://example.org/" });
		expect(SourceBasesTextSchema.safeParse("{not json").success).toBe(false);
		expect(SourceBasesTextSchema.safeParse('{"@haibun/":"not an iri"}').success).toBe(false);
	});
});
