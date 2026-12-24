import { describe, it } from "vitest";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { expectWithinBaseline, REPOSITORY_SCAN_MS } from "@haibun/core/lib/test/baseline.js";
import { contractFindings } from "./shu-element-contract-scan.js";

/** The repository, shu's page modules and the record of their findings. */
const REPOSITORY = fileURLToPath(new URL("../../../../", import.meta.url));
const PAGE = fileURLToPath(new URL("../page/", import.meta.url));
const BASELINE = join(REPOSITORY, "modules/shu/scripts/shu-element.baseline.json");

describe("the ShuElement contract", () => {
	it("derives each accessible attribute, finds each pane through its context, and moves among items by the column strip's keys, apart from what shu-element.baseline.json records", {
		timeout: REPOSITORY_SCAN_MS,
	}, async () => {
		await expectWithinBaseline({
			baselineFile: BASELINE,
			found: contractFindings(REPOSITORY, PAGE),
			testFile: "modules/shu/src/test/shu-element-contract.integration.test.ts",
			fix: "derive the attribute from the element's state schema and its summary, read the pane through ColumnPaneContext, or declare the view's items for the column strip's keys",
		});
	});
});
