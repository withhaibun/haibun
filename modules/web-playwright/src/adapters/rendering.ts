/** Launching Chromium to render WebGL on the machine's GPU where it reaches one, and in software otherwise. */
import type { Page } from "playwright";
import { GPU_GL_ARGS, SOFTWARE_GL_ARGS } from "../domains/web-playwright.js";

/** What a launch returns: a browser or a persistent context, each of which opens a page and closes. */
export type TLaunched = { newPage(): Promise<Page>; close(): Promise<void> };

/** The rendering arguments that rendered on each platform, once a launch has probed them, so a later launch takes them at once. */
const rendered = new Map<NodeJS.Platform, readonly string[]>();

/** Launches with the GPU arguments of `platform`, and launches again in software where a page of the browser it launched lacks a
 *  WebGL context, as it does on a machine whose GPU the browser can't reach. The first launch on a platform probes, and each later
 *  one takes the arguments that rendered. `launch` takes the rendering arguments, which come
 *  before the caller's own. Vulkan's ANGLE doesn't fall back to software by itself, so the probe stands in for that fallback. */
export async function launchRendering<T extends TLaunched>(platform: NodeJS.Platform, launch: (glArgs: readonly string[]) => Promise<T>): Promise<T> {
	const known = rendered.get(platform);
	if (known !== undefined) return await launch(known);
	const gpu = GPU_GL_ARGS[platform];
	if (gpu !== undefined) {
		const launched = await launch(gpu);
		if (await rendersWebGL(launched)) {
			rendered.set(platform, gpu);
			return launched;
		}
		await launched.close();
	}
	rendered.set(platform, SOFTWARE_GL_ARGS);
	return await launch(SOFTWARE_GL_ARGS);
}

/** Whether a page the launch opens has a WebGL context. */
async function rendersWebGL(launched: TLaunched): Promise<boolean> {
	const page = await launched.newPage();
	try {
		return await page.evaluate(() => document.createElement("canvas").getContext("webgl") !== null);
	} finally {
		await page.close();
	}
}
