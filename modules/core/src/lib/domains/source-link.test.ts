import { describe, expect, it } from "vitest";
import { SourceBasesTextSchema, isServedSource, lineOfFragment, sourceAddress, sourceLink, sourceNamed, sourcePathOf, type TSourceName } from "./source-link.js";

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

	it("stays under the base for a path that reads as an address, and for one that holds a character an address reserves", () => {
		const base = "https://example.org/blob/main/";
		const hrefOf = (fromRepository: string) => sourceLink({ ...location, fromRepository }, { "@haibun/": base }, served).href;
		expect(["https://other.example/a.ts", "//other.example/a.ts", "notes: #1 at 50%?.md"].map(hrefOf)).toEqual([
			`${base}${encodeURIComponent("https:")}//other.example/a.ts#L12`,
			`${base}//other.example/a.ts#L12`,
			`${base}${encodeURIComponent("notes: #1 at 50%?.md")}#L12`,
		]);
	});

	it("is the address the instance serves the file at where the bases don't name a prefix of its package's name", () => {
		const link = sourceLink(location, { "@other/": "https://example.org/other/" }, served);
		expect(link.href).toBe("https://example.org/source/@haibun/core/modules/core/src/steps/haibun-stepper.ts#L12");
		expect(isServedSource(link), "a page tells it from a link under a base").toBe(true);
		expect(isServedSource(sourceLink(location, { "@haibun/": "https://example.org/source/" }, served))).toBe(false);
	});

	it("is stated in a record as the package and the path a person reads, which names the same file again", () => {
		const names: TSourceName[] = [
			{ package: "@haibun/core", path: "modules/core/src/lib/resources.ts" },
			{ package: "unscoped", path: "features/a.feature.ts" },
			{ package: "unscoped", path: "features/two words, 50% #1?.feature" },
		];
		expect(names.map(sourcePathOf)).toEqual([
			"@haibun/core/modules/core/src/lib/resources.ts",
			"unscoped/features/a.feature.ts",
			`unscoped/features/${encodeURIComponent("two words, 50% #1?.feature")}`,
		]);
		expect(names.map((name) => sourceNamed(sourcePathOf(name)))).toEqual(names);
		expect(sourceNamed("%40haibun/core/a.ts"), "a client may encode the mark of a scope").toEqual({ package: "@haibun/core", path: "a.ts" });
	});

	it("names no file in text without a path, or with a segment that is empty, that climbs, that holds a slash, or that isn't text", () => {
		const texts = ["", "package", "@haibun/core", "package/", "package//a.ts", "package/../a.ts", "package/%2E%2E/a.ts", "package/./a.ts", "package/a%2Fb.ts", "package/%FF"];
		expect(texts.map(sourceNamed)).toEqual(texts.map(() => undefined));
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
