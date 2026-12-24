/** Chromium renders WebGL on the GPU of its platform where a page draws frames there, and launches again in software where it doesn't. */
import { describe, expect, it, vi } from "vitest";
import type { Page } from "playwright";
import { GPU_GL_ARGS, SOFTWARE_GL_ARGS } from "../domains/web-playwright.js";
import { launchRendering } from "./rendering.js";

/** A launch whose rendering arguments are kept in `taken`, and whose pages draw WebGL frames where `rendersWith` holds for them. */
function launches(rendersWith: (glArgs: readonly string[]) => boolean) {
	const taken: (readonly string[])[] = [];
	const closed = vi.fn();
	const launch = (glArgs: readonly string[]) => {
		taken.push(glArgs);
		const page = { evaluate: () => Promise.resolve(rendersWith(glArgs)), close: () => Promise.resolve() } as unknown as Page;
		return Promise.resolve({ newPage: () => Promise.resolve(page), close: () => Promise.resolve(closed(glArgs)) });
	};
	return { launch, taken, closed };
}

describe("launching Chromium to render WebGL", () => {
	it("keeps the launch on the platform's GPU where its page draws WebGL frames", async () => {
		const { launch, taken, closed } = launches(() => true);
		await launchRendering("linux", launch);
		expect(taken).toEqual([GPU_GL_ARGS.linux]);
		expect(closed).not.toHaveBeenCalled();
	});

	it("closes a GPU launch whose page draws no WebGL frame and launches again in software", async () => {
		const { launch, taken, closed } = launches((glArgs) => glArgs === SOFTWARE_GL_ARGS);
		await launchRendering("darwin", launch);
		expect(taken).toEqual([GPU_GL_ARGS.darwin, SOFTWARE_GL_ARGS]);
		expect(closed).toHaveBeenCalledWith(GPU_GL_ARGS.darwin);
	});

	it("takes the arguments that rendered on a platform at once, after its first launch probed them", async () => {
		const first = launches(() => true);
		await launchRendering("win32", first.launch);
		const later = launches(() => false);
		await launchRendering("win32", later.launch);
		expect(later.taken, "a later launch takes the GPU's arguments without probing them again").toEqual([GPU_GL_ARGS.win32]);
	});

	it("launches in software on a platform whose GPU arguments the table doesn't name", async () => {
		const { launch, taken } = launches(() => true);
		await launchRendering("freebsd", launch);
		expect(taken).toEqual([SOFTWARE_GL_ARGS]);
	});
});
