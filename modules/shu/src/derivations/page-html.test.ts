// A report's document states the bundle its payload holds, so a browser that opens the report reads the bundle as loaded.
import { describe, it, expect } from "vitest";
import { INLINED_BUNDLES_ATTRIBUTE } from "@haibun/core/lib/domains/digest.js";
import { buildReportHtml } from "./page-html.js";

describe("a report's document", () => {
	it("states the file name of the bundle its payload holds, whether or not the payload is gzipped", () => {
		for (const payload of [{ plain: "{}" }, { gzipped: "H4sI" }])
			expect(buildReportHtml(payload, "shu-report-bundle.js", "a-nonce")).toContain(`${INLINED_BUNDLES_ATTRIBUTE}="shu-report-bundle.js"`);
	});
});
