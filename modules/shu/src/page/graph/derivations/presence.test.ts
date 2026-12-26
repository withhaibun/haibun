import { EFFECT_MS } from "../domains/effects.js";
import { describe, expect, it } from "vitest";
import { ABSENT, entering, going, leaving, lightAt, presenceEnded, shareAt, SHIMMER_DEPTH } from "./presence.js";

const START = 1000;
const shown = entering(ABSENT, START);
const IN = START + EFFECT_MS.comes;

describe("a presence", () => {
	it("fades in, and rests once it is present", () => {
		expect([shareAt(shown, START), shareAt(shown, IN)]).toEqual([0, 1]);
		expect([presenceEnded(shown, START), presenceEnded(shown, IN)]).toEqual([false, true]);
		expect(entering(shown, IN), "one that fades in already is left as it is").toBe(shown);
	});

	it("shimmers in place while it is about to go, and only then fades out", () => {
		const goes = leaving(shown, IN);
		const during = Array.from({ length: 12 }, (_, i) => IN + (i * EFFECT_MS.leaves) / 12);
		expect(new Set(during.map((now) => shareAt(goes, now)))).toEqual(new Set([1]));
		const lights = during.map((now) => lightAt(goes, now, true));
		expect([Math.max(...lights), Math.min(...lights) < 1 - SHIMMER_DEPTH / 2]).toEqual([1, true]);
		expect(
			during.some((now) => presenceEnded(goes, now)),
			"what draws it draws through the shimmer",
		).toBe(false);
		expect(shareAt(goes, IN + EFFECT_MS.leaves + EFFECT_MS.goes)).toBe(0);
		expect(leaving(goes, IN + 10), "one that is going already isn't given longer").toBe(goes);
	});

	it("dims and holds still while it is about to go where decoration rests", () => {
		const goes = leaving(shown, IN);
		expect([0.1, 0.5, 0.9].map((share) => lightAt(goes, IN + share * EFFECT_MS.leaves, false))).toEqual([1, 1, 1].map((full) => full - SHIMMER_DEPTH));
	});

	it("is present again, in full light, as soon as it is kept", () => {
		const now = IN + EFFECT_MS.leaves / 2;
		const kept = entering(leaving(shown, IN), now);
		expect([shareAt(kept, now), lightAt(kept, now, true), presenceEnded(kept, now)]).toEqual([1, 1, true]);
	});

	it("turns back from where a fade-out is, without a jump", () => {
		const out = going(shown, IN);
		const half = IN + EFFECT_MS.goes / 2;
		expect(shareAt(entering(out, half), half)).toBe(shareAt(out, half));
	});

	it("goes at once from a shimmer that is cut short", () => {
		const goes = going(leaving(shown, IN), IN + 100);
		expect(shareAt(goes, IN + 100 + EFFECT_MS.goes)).toBe(0);
	});
});
