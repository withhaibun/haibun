/** Chromium renders WebGL on the GPU of its platform where a page draws frames there, and launches again in software where it doesn't. */
import { describe, expect, it, vi } from "vitest";
import type { Page } from "playwright";
import { GPU_RENDERING, SOFTWARE_RENDERING, type TRendering, WHOLE_CHROMIUM } from "../domains/web-playwright.js";
import { launchRendering } from "./rendering.js";

const inSoftware = ({ args }: TRendering): boolean => SOFTWARE_RENDERING.args.every((arg) => args.includes(arg));

/** A launch whose options are kept in `taken`, and whose pages draw WebGL frames where `rendersWith` holds for them. */
function launches(rendersWith: (options: TRendering) => boolean) {
	const taken: TRendering[] = [];
	const closed = vi.fn();
	const launch = (options: TRendering) => {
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
		expect(taken).toEqual([GPU_RENDERING.linux]);
		expect(closed).not.toHaveBeenCalled();
	});

	it("launches the whole Chromium build on Linux's GPU, puts the caller's arguments after the rendering's, and keeps a build the caller names", async () => {
		const { launch, taken } = launches(() => true);
		await launchRendering("linux", { args: ["--mute-audio"] }, launch);
		await launchRendering("linux", { channel: "chrome-beta" }, launch);
		expect(taken).toEqual([
			{ args: [...(GPU_RENDERING.linux as TRendering).args, "--mute-audio"], channel: WHOLE_CHROMIUM },
			{ args: (GPU_RENDERING.linux as TRendering).args, channel: "chrome-beta" },
		]);
	});

	it("closes a GPU launch whose page draws no WebGL frame and launches again in software", async () => {
		const { launch, taken, closed } = launches(inSoftware);
		await launchRendering("darwin", {}, launch);
		expect(taken).toEqual([GPU_RENDERING.darwin, SOFTWARE_RENDERING]);
		expect(closed).toHaveBeenCalledWith(GPU_RENDERING.darwin);
	});

	it("takes what rendered on a platform at once, after its first launch probed them", async () => {
		const first = launches(() => true);
		await launchRendering("win32", {}, first.launch);
		const later = launches(() => false);
		await launchRendering("win32", {}, later.launch);
		expect(later.taken, "a later launch takes the GPU's launch without probing it again").toEqual([GPU_RENDERING.win32]);
	});

	it("launches in software on a platform whose GPU the table doesn't name", async () => {
		const { launch, taken } = launches(() => true);
		await launchRendering("freebsd", {}, launch);
		expect(taken).toEqual([SOFTWARE_RENDERING]);
	});
});
