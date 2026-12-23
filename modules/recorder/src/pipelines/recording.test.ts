import { describe, expect, it } from "vitest";
import type { Page } from "playwright";
import type { TInteraction } from "../domains/interaction.js";
import { startRecording } from "./recording.js";
import { systemClock as clock } from "@haibun/core/lib/actuality/adapters/system-clock.js";

const log = { info: () => undefined };
/** A page recorder that hands its capture to the test. */
const capturing = () => {
	const captured: { interact: (interaction: TInteraction) => void } = { interact: () => undefined };
	const pages = {
		instrument: (_page: Page, on: (interaction: TInteraction) => void) => {
			captured.interact = on;
			return Promise.resolve(() => void (captured.interact = () => undefined));
		},
	};
	return { pages, captured };
};

describe("a recording", () => {
	it("refuses to start where its file isn't created", async () => {
		const refused = { start: () => Promise.reject(new Error("read-only")), append: () => Promise.resolve() };
		await expect(startRecording({ pages: capturing().pages, file: refused, clock, log }, "/a.feature", "A")).rejects.toThrow("read-only");
	});

	it("appends each interaction's lines in order, and stops once its file holds them", async () => {
		const held: string[] = [];
		const { promise: opened, resolve: open } = Promise.withResolvers<void>();
		const heldUntilOpened = {
			start: () => Promise.resolve(),
			append: async (_path: string, lines: string[]) => {
				if (held.length === 0) await opened;
				held.push(...lines);
			},
		};
		const { pages, captured } = capturing();
		const recording = await startRecording({ pages, file: heldUntilOpened, clock, log }, "/a.feature", "A");
		await recording.instrument({} as Page);
		captured.interact({ type: "navigation", url: "https://example.org/" });
		captured.interact({ type: "navigation", url: "https://example.org/" });
		captured.interact({ type: "navigation", url: "about:blank" });
		captured.interact({ type: "keypress", key: "Enter" });
		const stopped = recording.stop();
		await Promise.resolve();
		expect(held).toEqual([]);
		open();
		const recorded = await stopped;
		expect(held).toEqual(['go to the "https://example.org/" webpage', 'press "Enter"']);
		expect(recorded.interactions.map(({ lines }) => lines)).toEqual([['go to the "https://example.org/" webpage'], ['press "Enter"']]);
		expect(recorded.unwritten).toEqual([]);
		captured.interact({ type: "keypress", key: "Escape" });
		expect(recorded.interactions, "a stopped recording captures no more").toHaveLength(2);
	});

	it("holds each interaction its file didn't take", async () => {
		const full = { start: () => Promise.resolve(), append: () => Promise.reject(new Error("disk full")) };
		const { pages, captured } = capturing();
		const recording = await startRecording({ pages, file: full, clock, log }, "/a.feature", "A");
		await recording.instrument({} as Page);
		captured.interact({ type: "navigation", url: "https://example.org/" });
		expect((await recording.stop()).unwritten).toEqual([expect.stringContaining("disk full")]);
	});
});
