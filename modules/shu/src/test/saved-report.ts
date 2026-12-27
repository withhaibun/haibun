/** A saved report as a person opens it: its file, from the disk, in a browser of its own. */
import { pathToFileURL } from "node:url";
import { chromium, type Page, type Request } from "playwright";
import { expect } from "vitest";

/** The schemes of an address that holds what it names, which no host serves. */
const HELD_SCHEMES: ReadonlySet<string> = new Set(["data:", "blob:"]);

/** The failure the browser states of a request that a page's Content-Security-Policy refused, which it never sent. */
const POLICY_REFUSED = "csp";

/** Whether a document the report frames made `request`, which failed, and the report's policy refused it. A framed document is a text a record holds, such as a mail's, which names what its writer chose. */
const refusedToFramed = (request: Request): boolean =>
	request.failure()?.errorText === POLICY_REFUSED && request.serviceWorker() === null && request.frame().parentFrame() !== null;

/** Opens the report at `path`, runs `act` on its page, and returns what `act` returns. Fails where the page threw an error, or where the page, a frame or a worker of its browser context
 *  asked for anything but the report itself. What a framed document asks for counts unless the report's policy refused it, so a request still open at the end counts. The requests are read
 *  from the browser, so the check doesn't depend on what the page records, and they are judged once each frame has loaded, since a document's requests start as it loads. */
export async function inSavedReport<T>(path: string, act: (page: Page) => Promise<T>): Promise<T> {
	const report = pathToFileURL(path).href;
	const browser = await chromium.launch();
	try {
		const context = await browser.newContext();
		const [thrown, asked]: [string[], Map<Request, string>] = [[], new Map()];
		context.on("weberror", (error) => thrown.push(error.error().message));
		context.on("request", (request) => {
			const [url] = request.url().split("#");
			if (url !== undefined && url !== report && !HELD_SCHEMES.has(new URL(url).protocol)) asked.set(request, url);
		});
		context.on("requestfailed", (request) => void (refusedToFramed(request) && asked.delete(request)));
		const page = await context.newPage();
		await page.goto(report);
		const acted = await act(page);
		await Promise.all(
			context
				.pages()
				.flatMap((opened) => opened.frames())
				.map((frame) => frame.waitForLoadState()),
		);
		expect(thrown, "the errors the page threw").toEqual([]);
		const addresses = [...asked.values()];
		expect(addresses, `what the report asked of a host or of the disk: ${addresses.join(", ")}`).toEqual([]);
		return acted;
	} finally {
		await browser.close();
	}
}
