/** The probe of a launch's rendering, run by a real browser's page, and the features Playwright turns off in the browser it launches. */
import { chromium } from "playwright";
import { describe, expect, it } from "vitest";
import { DISABLE_FEATURES, PLAYWRIGHT_DISABLED_FEATURES, SOFTWARE_RENDERING } from "../domains/web-playwright.js";
import { launchRendering, type TLaunched } from "./rendering.js";

/** Makes each WebGL context a page opens lose itself at the page's next frame, as a GPU that can't present its frames does. */
const LOSES_ITS_CONTEXT = `const opened = HTMLCanvasElement.prototype.getContext;
HTMLCanvasElement.prototype.getContext = function (...args) {
	const gl = opened.apply(this, args);
	requestAnimationFrame(() => gl?.getExtension("WEBGL_lose_context")?.loseContext());
	return gl;
};`;

/** Whether each launch of `platform` rendered in software, where a page of a launch on the GPU runs `script` first. Each browser renders in software. */
async function launchesInSoftware(platform: NodeJS.Platform, script: string): Promise<boolean[]> {
	const taken: boolean[] = [];
	const launched = await launchRendering<{ args?: string[] }, TLaunched>(platform, {}, async ({ args }) => {
		taken.push(SOFTWARE_RENDERING.every((arg) => args.includes(arg)));
		const browser = await chromium.launch({ headless: true, args: [...SOFTWARE_RENDERING] });
		const newPage = async () => {
			const page = await browser.newPage();
			await page.addInitScript(script);
			await page.goto("about:blank");
			return page;
		};
		return { newPage, close: () => browser.close() };
	});
	await launched.close();
	return taken;
}

describe("the probe of a launch that renders WebGL", () => {
	it("keeps a launch whose page draws its frames, and launches in software where the page loses its context as it draws", { timeout: 30_000 }, async () => {
		expect(await launchesInSoftware("win32", "")).toEqual([false]);
		expect(await launchesInSoftware("darwin", LOSES_ITS_CONTEXT)).toEqual([false, true]);
	});
});

describe("the features a launch turns off", () => {
	it("hold each feature Playwright turns off, which the launch's own switch replaces", { timeout: 30_000 }, async () => {
		const server = await chromium.launchServer();
		const stated = server.process().spawnargs.filter((arg) => arg.startsWith(DISABLE_FEATURES));
		await server.close();
		expect(stated, "PLAYWRIGHT_DISABLED_FEATURES states what the installed Playwright turns off: write its list again after an upgrade that changes it").toEqual([
			`${DISABLE_FEATURES}${PLAYWRIGHT_DISABLED_FEATURES.join(",")}`,
		]);
	});
});
