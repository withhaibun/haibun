/**
 * A page that a browser test of shu serves: its entry built from source as a page's bundle is built, served with what else
 * the page reads at a local origin, and opened in a headless browser. The opened page keeps its errors, its console's
 * errors and its failed requests, which a test states where the page doesn't reach a state the test awaits.
 */
import { build } from "esbuild";
import { HAIBUN_SOURCE, nodeEnvDefine } from "@haibun/tooling/bundles.js";
import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { chromium, type Browser, type Page } from "playwright";
import { launchRendering } from "@haibun/web-playwright/adapters/rendering.js";
import { listenOn } from "@haibun/core/lib/adapters/listen.js";
import { LOOPBACK_INTERFACE } from "@haibun/core/lib/domains/local-origin.js";

/** The browser's rule that resolves no host but this machine's, so a page a test opens requests nothing of another, whatever it holds. */
const THIS_MACHINE_ALONE = `--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE ${LOOPBACK_INTERFACE}, EXCLUDE localhost`;

/** Builds the entry at `path` into one module, from the source of the modules it imports. */
export async function builtEntry(path: string): Promise<string> {
	const built = await build({
		entryPoints: [path],
		bundle: true,
		write: false,
		format: "esm",
		platform: "browser",
		target: "es2022",
		conditions: [HAIBUN_SOURCE],
		define: nodeEnvDefine(),
	});
	const [file] = built.outputFiles;
	if (file === undefined) throw new Error(`esbuild wrote an empty set of files for ${path}`);
	return file.text;
}

/** Writes the response to a request for `url`, and returns whether the page serves it. A request it doesn't serve is a 404. */
export type TRespond = (url: string, res: ServerResponse) => boolean;

/** An opened test page: its address, the page, what failed on it as a list for a failure message, and its close. */
export type TTestPage = { url: string; page: Page; pageErrors: string[]; failures(): string; close(): Promise<void> };

/** Serves `respond` at a local origin and opens a headless browser's page there, at `viewport` and `deviceScaleFactor`. `initScript` runs in
 *  the page before any of its own code, so a test states what the browser it opens gives the page, such as no WebGL adapter. */
export async function openTestPage(
	respond: TRespond,
	opts: { viewport: { width: number; height: number }; deviceScaleFactor: number; args?: string[]; initScript?: string },
): Promise<TTestPage> {
	const server: Server = createServer((req, res) => {
		if (req.url === undefined || !respond(req.url, res)) res.writeHead(404).end();
	});
	await listenOn(server, "a test page", 0, LOOPBACK_INTERFACE);
	// A run states HEADLESS=false to show the page in a visible browser, as an interactive debugging run does.
	const headless = process.env.HAIBUN_O_WEBPLAYWRIGHT_HEADLESS !== "false";
	const browser: Browser = await launchRendering(process.platform, { headless, args: [THIS_MACHINE_ALONE, ...(opts.args ?? [])] }, (launch) => chromium.launch(launch));
	const page = await browser.newPage({ viewport: opts.viewport, deviceScaleFactor: opts.deviceScaleFactor });
	if (opts.initScript !== undefined) await page.addInitScript(opts.initScript);
	const pageErrors: string[] = [];
	const consoleErrors: string[] = [];
	const failedRequests: string[] = [];
	page.on("pageerror", (e) => pageErrors.push(e.message));
	page.on("console", (message) => {
		if (message.type() === "error") consoleErrors.push(message.text());
	});
	page.on("requestfailed", (request) => failedRequests.push(`${request.method()} ${request.url()}: ${request.failure()?.errorText}`));
	page.on("response", (response) => {
		if (response.status() >= 400) failedRequests.push(`${response.request().method()} ${response.url()}: ${response.status()}`);
	});
	const listed = (held: string[]) => (held.length > 0 ? held.join(" | ") : "(empty)");
	return {
		url: `http://${LOOPBACK_INTERFACE}:${(server.address() as AddressInfo).port}/`,
		page,
		pageErrors,
		failures: () => `Page errors: ${listed(pageErrors)}. Console errors: ${listed(consoleErrors)}. Failed requests: ${listed(failedRequests)}.`,
		close: async () => {
			await browser.close();
			await new Promise<void>((res) => server.close(() => res()));
		},
	};
}
