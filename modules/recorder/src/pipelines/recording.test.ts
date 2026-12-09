import { describe, expect, it } from "vitest";
import type { Page } from "playwright";
import type { TInteraction } from "../domains/interaction.js";
import { startRecording } from "./recording.js";
import { systemClock as clock } from "@haibun/core/lib/actuality/adapters/system-clock.js";

const log = { info: () => undefined };

describe("a recording", () => {
	it("refuses to start where its file isn't created, and holds each captured step its file didn't take", async () => {
		const refused = { start: () => Promise.reject(new Error("read-only")), append: () => Promise.resolve() };
		const idle = { instrument: () => Promise.resolve() };
		await expect(startRecording({ pages: idle, file: refused, clock, log }, "/a.feature", "A")).rejects.toThrow("read-only");

		let interact: (interaction: TInteraction) => void = () => undefined;
		const pages = {
			instrument: (_page: Page, on: (interaction: TInteraction) => void) => {
				interact = on;
				return Promise.resolve();
			},
		};
		const full = { start: () => Promise.resolve(), append: () => Promise.reject(new Error("disk full")) };
		const recording = await startRecording({ pages, file: full, clock, log }, "/a.feature", "A");
		await recording.instrument({} as Page);
		interact({ type: "navigation", url: "https://example.org/" });
		await new Promise((settled) => setImmediate(settled));
		expect(recording.unwritten).toEqual([expect.stringContaining("disk full")]);
	});
});
