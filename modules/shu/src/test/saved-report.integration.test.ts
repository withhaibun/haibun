import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { testTempDir } from "@haibun/core/lib/test/temp-dir.js";
import { describe, expect, it } from "vitest";
import { inSavedReport } from "./saved-report.js";

const ELSEWHERE = "https://127.0.0.1:9/a.png";
const POLICY = `<meta http-equiv="Content-Security-Policy" content="img-src 'none'">`;
const ASKS = `<img src="${ELSEWHERE}">`;
const reportOf = (head: string, body: string) => `<!DOCTYPE html><html><head>${head}</head><body>${body}</body></html>`;

describe("inSavedReport", () => {
	it.each([
		["a report that states no policy", ""],
		["a report whose policy refuses the request", POLICY],
	])("fails where the report asks another host for a file: %s", async (_which, head) => {
		const path = join(testTempDir("saved-report-"), "report.html");
		writeFileSync(path, reportOf(head, ASKS));
		await expect(inSavedReport(path, (page) => page.waitForLoadState())).rejects.toThrow(ELSEWHERE);
	});

	it("passes where the report's policy refuses what a document it frames asks for, and fails where no policy does", async () => {
		const path = join(testTempDir("saved-report-"), "report.html");
		const framed = `<iframe src="data:text/html,${encodeURIComponent(ASKS)}"></iframe>`;
		writeFileSync(path, reportOf(POLICY, framed));
		await inSavedReport(path, (page) => page.waitForLoadState());
		writeFileSync(path, reportOf("", framed));
		await expect(inSavedReport(path, (page) => page.waitForLoadState())).rejects.toThrow(ELSEWHERE);
	});
});
