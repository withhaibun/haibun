/** A saved report as a person opens it: its file, from the disk, in a browser of its own. */
import { pathToFileURL } from "node:url";
import { chromium, type Page } from "playwright";
import { expect } from "vitest";

/** The schemes of an address that holds what it names, which no host serves. */
const HELD_SCHEMES: ReadonlySet<string> = new Set(["data:", "blob:"]);

/** Opens the report at `path`, runs `act` on its page, and returns what `act` returns. Fails where the page threw an error, or where the page, a frame or a worker of its browser context
 *  asked for anything but the report itself. The requests are read from the browser, so the check doesn't depend on what the page records. */
export async function inSavedReport<T>(path: string, act: (page: Page) => Promise<T>): Promise<T> {
	const report = pathToFileURL(path).href;
	const browser = await chromium.launch();
	try {
		const context = await browser.newContext();
		const [thrown, asked]: [string[], string[]] = [[], []];
		context.on("weberror", (error) => thrown.push(error.error().message));
		context.on("request", (request) => {
			const [url] = request.url().split("#");
			if (url !== undefined && url !== report && !HELD_SCHEMES.has(new URL(url).protocol)) asked.push(url);
		});
		const page = await context.newPage();
		await page.goto(report);
		const acted = await act(page);
		expect(thrown, "the errors the page threw").toEqual([]);
		expect(asked, "what the report asked of a host or of the disk").toEqual([]);
		return acted;
	} finally {
		await browser.close();
	}
}
