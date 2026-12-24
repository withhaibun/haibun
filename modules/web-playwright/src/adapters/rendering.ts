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

/** Whether a page the launch opens renders a WebGL frame. A context alone is not proof: on a hybrid machine an ANGLE backend
 *  can hand out a context on a GPU that cannot present to the display, losing it on the first frame, so the probe draws
 *  frames and reads one back. */
async function rendersWebGL(launched: TLaunched): Promise<boolean> {
	const page = await launched.newPage();
	try {
		return await page.evaluate(async () => {
			const canvas = document.createElement("canvas");
			canvas.width = 16;
			canvas.height = 16;
			let lost = false;
			canvas.addEventListener("webglcontextlost", (event) => {
				lost = true;
				event.preventDefault();
			});
			const gl = canvas.getContext("webgl2", { antialias: true, alpha: false, powerPreference: "high-performance" }) ?? canvas.getContext("webgl");
			if (gl === null) return false;
			const { promise, resolve } = Promise.withResolvers<void>();
			let frames = 0;
			const draw = () => {
				if (lost) return resolve();
				gl.viewport(0, 0, 16, 16);
				gl.clearColor(1, 0, 0, 1);
				gl.clear(gl.COLOR_BUFFER_BIT);
				if (++frames >= 5) resolve();
				else requestAnimationFrame(draw);
			};
			requestAnimationFrame(draw);
			setTimeout(resolve, 2000);
			await promise;
			if (lost) return false;
			const pixels = new Uint8Array(4);
			gl.readPixels(8, 8, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
			return pixels[0] === 255 && pixels[3] === 255;
		});
	} finally {
		await page.close();
	}
}
