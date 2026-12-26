/** A saved report as a person opens it: its file, from the disk, in a browser of its own. */
import { pathToFileURL } from "node:url";
import { chromium, type Page, type Request } from "playwright";
import { expect } from "vitest";

/** The schemes of an address that holds what it names, which no host serves. */
const HELD_SCHEMES: ReadonlySet<string> = new Set(["data:", "blob:"]);

/** The failure the browser states of a request that a page's Content-Security-Policy refused, which it never sent. */
const POLICY_REFUSED = "csp";

/** Whether a document the report frames made `request` and the report's policy refused it. A framed document is a text a record holds, such as a mail's, which names what its writer chose. */
async function refusedToFramed(request: Request): Promise<boolean> {
	if (request.serviceWorker() !== null || request.frame().parentFrame() === null) return false;
	await request.response();
	return request.failure()?.errorText === POLICY_REFUSED;
}

/** Opens the report at `path`, runs `act` on its page, and returns what `act` returns. Fails where the page threw an error, or where the page, a frame or a worker of its browser context
 *  asked for anything but the report itself. What a framed document asks for counts only where the report's policy lets it out. The requests are read from the browser, so the check doesn't
 *  depend on what the page records. */
export async function inSavedReport<T>(path: string, act: (page: Page) => Promise<T>): Promise<T> {
	const report = pathToFileURL(path).href;
	const browser = await chromium.launch();
	try {
		const context = await browser.newContext();
		const [thrown, asked]: [string[], { url: string; refused: Promise<boolean> }[]] = [[], []];
		context.on("weberror", (error) => thrown.push(error.error().message));
		context.on("request", (request) => {
			const [url] = request.url().split("#");
			if (url !== undefined && url !== report && !HELD_SCHEMES.has(new URL(url).protocol)) asked.push({ url, refused: refusedToFramed(request) });
		});
		const page = await context.newPage();
		await page.goto(report);
		const acted = await act(page);
		expect(thrown, "the errors the page threw").toEqual([]);
		const sent = await Promise.all(asked.map(async ({ url, refused }) => ((await refused) ? [] : [url])));
		expect(sent.flat(), "what the report asked of a host or of the disk").toEqual([]);
		return acted;
	} finally {
		await browser.close();
	}
}
