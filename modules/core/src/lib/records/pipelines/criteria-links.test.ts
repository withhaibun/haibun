import { describe, expect, it } from "vitest";
import { EARL_LABEL } from "../../domains/earl.js";
import { sourceNamed, sourcePathOf, type TSourceLink } from "../../domains/source-link.js";
import { getDefaultWorld } from "../../test/lib.js";
import { criteriaLinks } from "./criteria-links.js";

const linked = (path: string): TSourceLink => ({ package: "p", path, line: 1, href: `https://example.org/${path}#L1` });
/** The text a record states the file `path` of the package `p` as. */
const sourceOf = (path: string): string => sourcePathOf({ package: "p", path });
/** A world whose declared sources hold each file under `/repo/`, linked by its path from there. */
const worldHolding = () => {
	const world = getDefaultWorld();
	const heldAt = (path: string): string | undefined => (path.startsWith("/repo/") ? path.slice("/repo/".length) : path.startsWith("/") ? undefined : path);
	const line = ({ path }: { path: string }) => [heldAt(path)].flatMap((held) => (held === undefined ? [] : [linked(held)]))[0];
	const linkOf = (sourcePath: string) => [sourceNamed(sourcePath)].flatMap((named) => (named?.package === "p" ? [linked(named.path)] : []))[0];
	const declaredSources = { step: () => undefined, domain: () => undefined, line, path: () => undefined, linkOf, read: () => undefined };
	return { ...world, runtime: { ...world.runtime, declaredSources } };
};

describe("criteriaLinks", () => {
	const links = criteriaLinks(worldHolding());
	it("links the file a target names by its first line", () => {
		expect(links.target({ persistedAs: "File", id: "docs/plan.md" })).toEqual(linked("docs/plan.md"));
	});
	it("links no test case a target names", () => {
		expect(links.target({ persistedAs: EARL_LABEL.testCase, id: "docs/plan.md" })).toBeUndefined();
	});
	it("links the file a record states as its source, and none of a package that isn't held", () => {
		expect(links.source(sourceOf("tests/config.json"))).toEqual(linked("tests/config.json"));
		expect(links.source("elsewhere/tests/config.json")).toBeUndefined();
	});
	it("links nothing where actuality's runtime holds no declared sources", () => {
		const unlinked = criteriaLinks(getDefaultWorld());
		expect([unlinked.target({ persistedAs: "File", id: "docs/plan.md" }), unlinked.source(sourceOf("docs/plan.md"))]).toEqual([undefined, undefined]);
	});
});
