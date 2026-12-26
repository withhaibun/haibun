import { writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { testTempDir } from "@haibun/core/lib/test/temp-dir.js";
import { describe, expect, it, onTestFinished } from "vitest";
import { LOOPBACK_INTERFACE } from "@haibun/core/lib/domains/local-origin.js";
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

	it("fails where a framed document's request leaves, though the policy refuses the address the host redirects it to", async () => {
		const host = createServer((_request, response) => response.writeHead(302, { location: ELSEWHERE }).end());
		await new Promise<void>((resolve) => host.listen(0, LOOPBACK_INTERFACE, resolve));
		onTestFinished(() => new Promise<void>((resolve) => host.close(() => resolve())));
		const redirects = `http://${LOOPBACK_INTERFACE}:${(host.address() as AddressInfo).port}/a.png`;
		const path = join(testTempDir("saved-report-"), "report.html");
		const admits = `<meta http-equiv="Content-Security-Policy" content="img-src ${new URL(redirects).origin}">`;
		writeFileSync(path, reportOf(admits, `<iframe src="data:text/html,${encodeURIComponent(`<img src="${redirects}">`)}"></iframe>`));
		await expect(inSavedReport(path, (page) => page.waitForLoadState())).rejects.toThrow(redirects);
	});

	it("fails where a document the report frames asks once the act on the page has ended", async () => {
		const path = join(testTempDir("saved-report-"), "report.html");
		writeFileSync(path, reportOf("", ""));
		const framing = (src: string) => void document.body.append(Object.assign(document.createElement("iframe"), { src }));
		await expect(inSavedReport(path, (page) => page.evaluate(framing, `data:text/html,${encodeURIComponent(ASKS)}`))).rejects.toThrow(ELSEWHERE);
	});
});
