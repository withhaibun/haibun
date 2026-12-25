/** Launching Chromium to render WebGL on the machine's GPU where it reaches one, and in software otherwise. */
import type { Page } from "playwright";
import { DISABLED_FEATURES, DISABLE_FEATURES, GPU_RENDERING, SOFTWARE_RENDERING } from "../domains/web-playwright.js";

/** What a launch returns: a browser or a persistent context, each of which opens a page and closes. */
export type TLaunched = { newPage(): Promise<Page>; close(): Promise<void> };

/** The arguments that rendered on each platform, once a launch has probed them, so a later launch takes them at once. */
const rendered = new Map<NodeJS.Platform, readonly string[]>();

const namesFeatures = (arg: string): boolean => arg.startsWith(DISABLE_FEATURES);

/** `args` with every feature they turn off, and `DISABLED_FEATURES`, in one switch. */
function withFeaturesOff(args: readonly string[]): string[] {
	const stated = args.filter(namesFeatures).flatMap((arg) => arg.slice(DISABLE_FEATURES.length).split(","));
	return [...args.filter((arg) => !namesFeatures(arg)), `${DISABLE_FEATURES}${[...new Set([...DISABLED_FEATURES, ...stated])].join(",")}`];
}

/** Launches on the GPU of `platform`, and launches again in software where a page of the browser it launched doesn't draw WebGL frames, as
 *  on a machine whose GPU the browser can't reach: ANGLE doesn't take software by itself where its arguments name a graphics API. The
 *  first launch on a platform probes, and each later one takes what rendered. `launchWith` takes the caller's `own` options with the
 *  rendering's arguments before their own. */
export async function launchRendering<O extends { args?: readonly string[] }, T extends TLaunched>(
	platform: NodeJS.Platform,
	own: O,
	launchWith: (options: O & { args: string[] }) => Promise<T>,
): Promise<T> {
	const ownArgs = own.args === undefined ? [] : own.args;
	const launch = (rendering: readonly string[]) => launchWith({ ...own, args: withFeaturesOff([...rendering, ...ownArgs]) });
	const known = rendered.get(platform);
	if (known !== undefined) return await launch(known);
	const gpu = GPU_RENDERING[platform];
	if (gpu !== undefined) {
		const launched = await launch(gpu);
		if (await rendersWebGL(launched)) {
			rendered.set(platform, gpu);
			return launched;
		}
		await launched.close();
	}
	rendered.set(platform, SOFTWARE_RENDERING);
	return await launch(SOFTWARE_RENDERING);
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
