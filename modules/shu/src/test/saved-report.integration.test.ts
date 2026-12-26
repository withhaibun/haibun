import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { testTempDir } from "@haibun/core/lib/test/temp-dir.js";
import { describe, expect, it } from "vitest";
import { inSavedReport } from "./saved-report.js";

const ELSEWHERE = "https://127.0.0.1:9/a.png";
const POLICY = `<meta http-equiv="Content-Security-Policy" content="img-src 'none'">`;

describe("inSavedReport", () => {
	it.each([
		["a report that states no policy", ""],
		["a report whose policy refuses the request", POLICY],
	])("fails where the report asks another host for a file: %s", async (_which, head) => {
		const path = join(testTempDir("saved-report-"), "report.html");
		writeFileSync(path, `<!DOCTYPE html><html><head>${head}</head><body><img src="${ELSEWHERE}"></body></html>`);
		await expect(inSavedReport(path, (page) => page.waitForLoadState())).rejects.toThrow(ELSEWHERE);
	});
});
