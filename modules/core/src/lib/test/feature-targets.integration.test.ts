import { describe, expect, it } from "vitest";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { REGISTERS_TEST_IDS, testIdRegistrationFindings } from "./feature-targets.js";

describe("a feature's test-id registrations", () => {
	it("finds each call of registerTestIds and each name set in the page-test-id domain, and leaves a concern target", () => {
		const repository = mkdtempSync(join(tmpdir(), "feature-targets-"));
		const lines = ["const ids = registerTestIds(PANES);", 'set "x" as page-test-id to "x"', "setAs({ domain: DOMAIN_PAGE_TEST_ID })", 'wait for "shu:actions-bar"'];
		writeFileSync(join(repository, "a.feature.ts"), lines.join("\n"));
		expect(testIdRegistrationFindings(repository, ["a.feature.ts"])).toEqual([1, 2, 3].map((line) => ({ file: "a.feature.ts", finding: REGISTERS_TEST_IDS, line })));
	});
});
