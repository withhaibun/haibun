import { describe, expect, it } from "vitest";
import { EARL_LABEL } from "../../domains/earl.js";
import type { TSourceLink } from "../../domains/source-link.js";
import { getDefaultWorld } from "../../test/lib.js";
import { criteriaLinks } from "./criteria-links.js";

/** A world whose declared sources hold each file under `/repo/`, linked by its path from there. */
const worldHolding = () => {
	const world = getDefaultWorld();
	const line = ({ path, lineNumber }: { path: string; lineNumber: number }): TSourceLink | undefined => {
		const held = path.replace(/^\/repo\//, "");
		return held === path && path.startsWith("/") ? undefined : { package: "p", path: held, line: lineNumber, href: `https://example.org/${held}#L${lineNumber}` };
	};
	const declaredSources = { step: () => undefined, domain: () => undefined, line, path: (file: string) => file, location: () => undefined, read: () => undefined };
	return { ...world, runtime: { ...world.runtime, declaredSources } };
};

describe("criteriaLinks", () => {
	const links = criteriaLinks(worldHolding());
	it("links the file a target names by its first line", () => {
		expect(links.target({ persistedAs: "File", id: "docs/plan.md" })).toEqual({ package: "p", path: "docs/plan.md", line: 1, href: "https://example.org/docs/plan.md#L1" });
	});
	it("links no test case a target names", () => {
		expect(links.target({ persistedAs: EARL_LABEL.testCase, id: "docs/plan.md" })).toBeUndefined();
	});
	it("links a feature's file and its config's file", () => {
		const { source, subject } = links.feature("file:///repo/tests/config.json", "/features/a.feature.ts");
		expect([source?.path, subject?.path]).toEqual(["tests/features/a.feature.ts", "tests/config.json"]);
	});
	it("links neither of a feature whose config isn't a file, nor of files no package holds", () => {
		expect(links.feature("https://example.org/config.json", "/features/a.feature.ts")).toEqual({});
		expect(links.feature("file:///elsewhere/config.json", "/features/a.feature.ts")).toEqual({});
	});
});
