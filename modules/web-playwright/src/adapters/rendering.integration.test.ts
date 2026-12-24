/** The probe of a launch's rendering, run by a real browser's page. */
import { chromium } from "playwright";
import { describe, expect, it } from "vitest";
import { GPU_GL_ARGS, SOFTWARE_GL_ARGS } from "../domains/web-playwright.js";
import { launchRendering, type TLaunched } from "./rendering.js";

/** Makes each WebGL context a page opens lose itself at the page's next frame, as a GPU that can't present its frames does. */
const LOSES_ITS_CONTEXT = `const opened = HTMLCanvasElement.prototype.getContext;
HTMLCanvasElement.prototype.getContext = function (...args) {
	const gl = opened.apply(this, args);
	requestAnimationFrame(() => gl?.getExtension("WEBGL_lose_context")?.loseContext());
	return gl;
};`;

/** The arguments the launches of `platform` took, where a page of a launch with the GPU's arguments runs `script` first. Each browser renders in software. */
async function launchesTaken(platform: NodeJS.Platform, script: string): Promise<(readonly string[])[]> {
	const taken: (readonly string[])[] = [];
	const launched = await launchRendering<TLaunched>(platform, async (glArgs) => {
		taken.push(glArgs);
		const browser = await chromium.launch({ headless: true, args: [...SOFTWARE_GL_ARGS] });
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
		expect(await launchesTaken("win32", "")).toEqual([GPU_GL_ARGS.win32]);
		expect(await launchesTaken("darwin", LOSES_ITS_CONTEXT)).toEqual([GPU_GL_ARGS.darwin, SOFTWARE_GL_ARGS]);
	});
});
