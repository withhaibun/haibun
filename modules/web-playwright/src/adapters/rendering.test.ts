/** Chromium renders WebGL on the GPU of its platform where a page draws frames there, and launches again in software where it doesn't. Each launch turns off the same features. */
import { describe, expect, it, vi } from "vitest";
import type { Page } from "playwright";
import { DISABLED_FEATURES, DISABLE_FEATURES, GPU_RENDERING, SOFTWARE_RENDERING } from "../domains/web-playwright.js";
import { launchRendering } from "./rendering.js";

type TOptions = { args: string[]; channel?: string };
/** The arguments of a launch that renders by `rendering`, with the caller's own after them and every feature it turns off in one switch. */
const launchOf = (rendering: readonly string[] | undefined, own: string[] = [], ownFeatures: string[] = []) => {
	if (rendering === undefined) throw new Error("the platform has no arguments that render on its GPU");
	return [...rendering, ...own, `${DISABLE_FEATURES}${[...DISABLED_FEATURES, ...ownFeatures].join(",")}`];
};
const inSoftware = ({ args }: TOptions): boolean => SOFTWARE_RENDERING.every((arg) => args.includes(arg));

/** A launch whose options are kept in `taken`, and whose pages draw WebGL frames where `rendersWith` holds for them. */
function launches(rendersWith: (options: TOptions) => boolean) {
	const taken: TOptions[] = [];
	const closed = vi.fn();
	const launch = (options: TOptions) => {
		taken.push(options);
		const page = { evaluate: () => Promise.resolve(rendersWith(options)), close: () => Promise.resolve() } as unknown as Page;
		return Promise.resolve({ newPage: () => Promise.resolve(page), close: () => Promise.resolve(closed(options)) });
	};
	return { launch, taken, closed };
}

describe("launching Chromium to render WebGL", () => {
	it("keeps the launch on the platform's GPU where its page draws WebGL frames", async () => {
		const { launch, taken, closed } = launches(() => true);
		await launchRendering("linux", {}, launch);
		expect(taken).toEqual([{ args: launchOf(GPU_RENDERING.linux) }]);
		expect(closed).not.toHaveBeenCalled();
	});

	it("puts the caller's arguments after the rendering's, joins the features the caller turns off to its own, and keeps the caller's other options", async () => {
		const { launch, taken } = launches(() => true);
		await launchRendering("linux", { args: ["--mute-audio", `${DISABLE_FEATURES}Translate,${DISABLED_FEATURES[0]}`], channel: "chrome-beta" }, launch);
		expect(taken).toEqual([{ args: launchOf(GPU_RENDERING.linux, ["--mute-audio"], ["Translate"]), channel: "chrome-beta" }]);
	});

	it("closes a GPU launch whose page draws no WebGL frame and launches again in software", async () => {
		const { launch, taken, closed } = launches(inSoftware);
		await launchRendering("darwin", {}, launch);
		expect(taken).toEqual([{ args: launchOf(GPU_RENDERING.darwin) }, { args: launchOf(SOFTWARE_RENDERING) }]);
		expect(closed).toHaveBeenCalledWith({ args: launchOf(GPU_RENDERING.darwin) });
	});

	it("takes what rendered on a platform at once, after its first launch probed them", async () => {
		const first = launches(() => true);
		await launchRendering("win32", {}, first.launch);
		const later = launches(() => false);
		await launchRendering("win32", {}, later.launch);
		expect(later.taken, "a later launch takes the GPU's launch without probing it again").toEqual([{ args: launchOf(GPU_RENDERING.win32) }]);
	});

	it("launches in software on a platform whose GPU the table doesn't name", async () => {
		const { launch, taken } = launches(() => true);
		await launchRendering("freebsd", {}, launch);
		expect(taken).toEqual([{ args: launchOf(SOFTWARE_RENDERING) }]);
	});
});
