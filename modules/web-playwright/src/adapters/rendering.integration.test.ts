/** The probe of a launch's rendering, run by a real browser's page. */
import { chromium } from "playwright";
import { describe, expect, it } from "vitest";
import { GPU_RENDERING, SOFTWARE_RENDERING, type TRendering } from "../domains/web-playwright.js";
import { launchRendering, type TLaunched } from "./rendering.js";

/** Makes each WebGL context a page opens lose itself at the page's next frame, as a GPU that can't present its frames does. */
const LOSES_ITS_CONTEXT = `const opened = HTMLCanvasElement.prototype.getContext;
HTMLCanvasElement.prototype.getContext = function (...args) {
	const gl = opened.apply(this, args);
	requestAnimationFrame(() => gl?.getExtension("WEBGL_lose_context")?.loseContext());
	return gl;
};`;

/** The options the launches of `platform` took, where a page of a launch on the GPU runs `script` first. Each browser renders in software. */
async function launchesTaken(platform: NodeJS.Platform, script: string): Promise<TRendering[]> {
	const taken: TRendering[] = [];
	const launched = await launchRendering<Partial<TRendering>, TLaunched>(platform, {}, async (options) => {
		taken.push(options);
		const browser = await chromium.launch({ headless: true, args: [...SOFTWARE_RENDERING.args] });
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
		expect(await launchesTaken("win32", "")).toEqual([GPU_RENDERING.win32]);
		expect(await launchesTaken("darwin", LOSES_ITS_CONTEXT)).toEqual([GPU_RENDERING.darwin, SOFTWARE_RENDERING]);
	});
});
