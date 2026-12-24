/** Launching Chromium to render WebGL on the machine's GPU where it reaches one, and in software otherwise. */
import type { Page } from "playwright";
import { GPU_GL_ARGS, SOFTWARE_GL_ARGS } from "../domains/web-playwright.js";

/** What a launch returns: a browser or a persistent context, each of which opens a page and closes. */
export type TLaunched = { newPage(): Promise<Page>; close(): Promise<void> };

/** The rendering arguments that rendered on each platform, once a launch has probed them, so a later launch takes them at once. */
const rendered = new Map<NodeJS.Platform, readonly string[]>();

/** Launches with the GPU arguments of `platform`, and launches again in software where a page of the browser it launched doesn't draw
 *  WebGL frames, as on a machine whose GPU the browser can't reach: ANGLE doesn't take software by itself where its arguments name a
 *  graphics API. The first launch on a platform probes, and each later one takes the arguments that rendered. `launch` takes the
 *  rendering arguments, which come before the caller's own. */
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

/** The frames the probe draws, and the longest it waits for them, since a page that doesn't present draws none. */
const PROBED = { frames: 5, withinMs: 2000 };

/** Whether a page the launch opens draws WebGL frames. A browser can open a context on a GPU that can't present to the display, and lose
 *  the context at its first frame, so the probe draws frames and reads a pixel of the last. A lost context's pixel reads as zeros. */
async function rendersWebGL(launched: TLaunched): Promise<boolean> {
	const page = await launched.newPage();
	try {
		return await page.evaluate(async ({ frames, withinMs }) => {
			const canvas = document.createElement("canvas");
			const gl = canvas.getContext("webgl2", { antialias: true, alpha: false, powerPreference: "high-performance" }) ?? canvas.getContext("webgl");
			if (gl === null) return false;
			const drawsRed = async () => {
				const pixel = new Uint8Array(4);
				for (let frame = 0; frame < frames; frame++) {
					await new Promise(requestAnimationFrame);
					gl.clearColor(1, 0, 0, 1);
					gl.clear(gl.COLOR_BUFFER_BIT);
				}
				gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
				return pixel[0] === 255;
			};
			return await Promise.race([drawsRed(), new Promise<false>((resolve) => setTimeout(resolve, withinMs, false))]);
		}, PROBED);
	} finally {
		await page.close();
	}
}
