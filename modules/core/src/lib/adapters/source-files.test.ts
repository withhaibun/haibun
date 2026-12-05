import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ORIGIN_IN } from "../domains/declared-at.js";
import { originLocation, resolveOrigin } from "./source-files.js";

/** A module core builds, whose built file and source map the watch build writes. */
const BUILT = join(import.meta.dirname, "../../../build/lib/domains/resource-domains.js");
const DECLARING = "declareDomain(";

describe("the origin of a declaration", () => {
	it("names a built module's source as its package names it, at the source's line, so a built path doesn't reach a record", () => {
		const builtLines = readFileSync(BUILT, "utf-8").split("\n");
		const line = builtLines.findIndex((text) => text.includes(DECLARING)) + 1;
		const origin = resolveOrigin({ module: `file://${BUILT}`, line, column: (builtLines[line - 1] ?? "").indexOf(DECLARING) + 1 });
		expect(origin).toMatchObject({ in: ORIGIN_IN.module, module: "@haibun/core/lib/domains/resource-domains.ts" });
		const source = originLocation(origin);
		expect(source.fromRepository).toBe("modules/core/src/lib/domains/resource-domains.ts");
		expect(readFileSync(source.path, "utf-8").split("\n")[source.lineNumber - 1], "the source line of the call").toContain(DECLARING);
	});
});
