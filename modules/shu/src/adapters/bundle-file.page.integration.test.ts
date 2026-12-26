/**
 * A deployment that builds shu's page with its own views serves the page from its own folder: the bundles it reads, and the build time it states,
 * are those of that folder, and a file the build didn't write there is not served.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { testTempDir } from "@haibun/core/lib/test/temp-dir.js";
import { bundleFile, unbuiltRefusal } from "./bundle-file.js";

describe("the page's bundles of a deployment's own build", () => {
	it("serve the files of the folder they are given, and state when its bundle was written", () => {
		const folder = testTempDir("page-build-");
		mkdirSync(join(folder, "chunks"));
		writeFileSync(join(folder, "shu-bundle.js"), "export const page = 1;");
		writeFileSync(join(folder, "chunks", "chunk-ABC.js"), "export const shared = 1;");
		const bundles = bundleFile(folder);
		expect(bundles.pageFile("shu-bundle.js")?.content).toBe("export const page = 1;");
		expect(bundles.pageFile("chunks/chunk-ABC.js")?.content).toBe("export const shared = 1;");
		expect(bundles.pageFile("missing.js")).toBeUndefined();
		expect(Number.isNaN(Date.parse(bundles.pageBuiltAt("shu-bundle.js")))).toBe(false);
		expect(() => bundles.pageBuiltAt("missing.js")).toThrow(unbuiltRefusal("the page's bundle missing.js", join(folder, "missing.js")));
	});
});
