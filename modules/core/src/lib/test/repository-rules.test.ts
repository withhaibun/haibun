import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GrantsFileSchema, RequiredActionsFileSchema, scopedProseRoots } from "./repository-rules.js";

describe("the roots a prose rule reads", () => {
	let repository = "";
	beforeEach(() => {
		repository = mkdtempSync(join(tmpdir(), "haibun-repository-rules-"));
		for (const file of ["docs/guide.md", "src/step.ts", "tests/fixtures/record.jsonld", "tests/config.json"]) {
			mkdirSync(dirname(join(repository, file)), { recursive: true });
			writeFileSync(join(repository, file), "{}\n");
		}
	});
	afterEach(() => rmSync(repository, { recursive: true, force: true }));

	it("are the roots themselves for a check of every file", () => {
		expect(scopedProseRoots(repository, ["docs", "tests"], undefined)).toEqual(["docs", "tests"]);
	});

	it("are the scoped files under the roots that hold prose for a scoped check", () => {
		const scoped = new Set(["docs/guide.md", "src/step.ts", "tests/fixtures/record.jsonld", "tests/config.json", "docs/removed.md"]);
		expect(scopedProseRoots(repository, ["docs", "tests"], scoped)).toEqual(["docs/guide.md", "tests/config.json"]);
	});

	it("matches haibun-core-required-actions.schema.json and haibun-core-grants.schema.json", async () => {
		const requiredActions = `${JSON.stringify(RequiredActionsFileSchema.toJSONSchema({ target: "draft-2020-12" }), null, 2)}\n`;
		await expect(requiredActions).toMatchFileSnapshot("../../../haibun-core-required-actions.schema.json");
		const grants = `${JSON.stringify(GrantsFileSchema.toJSONSchema({ target: "draft-2020-12" }), null, 2)}\n`;
		await expect(grants).toMatchFileSnapshot("../../../haibun-core-grants.schema.json");
	});
});
