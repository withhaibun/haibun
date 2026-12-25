/** Launching a browser held to this machine and the origins the deployment states. Each browser an instance launches is launched here. */
import type { LaunchOptions } from "playwright";
import { heldTo } from "../domains/browser-reach.js";
import type { TBrowserTypes } from "../domains/web-playwright.js";
import { launchRendering, type TLaunched } from "./rendering.js";

/** Launches a browser of `browserType` with `options`, held to this machine and `origins`. Chromium also renders WebGL on the machine's GPU where it
 *  reaches one (`launchRendering`). */
export function launchHeld<O extends LaunchOptions, T extends TLaunched>(
	browserType: TBrowserTypes,
	origins: readonly string[],
	options: O,
	launch: (options: O) => Promise<T>,
): Promise<T> {
	const held = heldTo(browserType, origins, options);
	return browserType === "chromium" ? launchRendering(process.platform, held, launch) : launch(held);
}
