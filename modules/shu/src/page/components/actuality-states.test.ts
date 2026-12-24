// @vitest-environment jsdom
/** What a view that reads actuality states where it has nothing to show: the monitor as its next step, or why actuality couldn't be read. */
import { render } from "lit";
import { describe, expect, it, vi } from "vitest";
import { SHU_TAG } from "../../domains/elements.js";
import { refusalsIn } from "../../test/setup.js";
import type { ActualitySource } from "../client-cache/ports.js";
import { readAgainOf, readPageAgain, type TPageRefusal } from "../domains/refusal.js";
import { actualityStepsNext, actualityUnavailable } from "./actuality-states.js";

/** The elements `drawn` renders. */
const rendered = (drawn: Parameters<typeof render>[0]): HTMLElement => {
	const root = document.createElement("div");
	render(drawn, root);
	return root;
};

/** A source of actuality whose last read ended with `refused`. */
const reading = (refused: TPageRefusal | null) => ({ refused, readAt: vi.fn(() => Promise.resolve()) });

describe("a view that has nothing of actuality to show", () => {
	it("links the monitor, which reads actuality, as the next step", () => {
		expect(rendered(actualityStepsNext()).querySelector("a")?.getAttribute("href")).toContain(SHU_TAG.MONITOR_COLUMN);
	});

	it("states nothing of a refusal where actuality was read", () => {
		expect(actualityUnavailable(reading(null) as unknown as ActualitySource)).toBeUndefined();
	});

	it("shows the refusal of a read, whose remedy reads actuality again", () => {
		const remedy = readPageAgain("actuality", () => undefined);
		const source = reading({ error: "the device's store is closed", remedy });
		const unavailable = actualityUnavailable(source as unknown as ActualitySource);
		expect(refusalsIn(rendered(unavailable?.next))).toEqual([{ error: "the device's store is closed", remedy }]);
		readAgainOf(remedy)?.();
		expect(source.readAt).toHaveBeenCalledOnce();
	});
});
