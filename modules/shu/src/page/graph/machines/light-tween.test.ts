import { EFFECT_MS } from "../domains/effects.js";
import { describe, expect, it } from "vitest";
import { LightTween } from "./light-tween.js";

/** A mark fully lit, and a tween of its light by a clock the test turns. */
function lit({ moves = true } = {}) {
	const time = { now: 1000, moves };
	const [mark, tween] = [
		{ opacity: 1 },
		new LightTween(
			() => time.now,
			() => time.moves,
		),
	];
	const after = (ms: number): number => {
		time.now += ms;
		tween.update();
		return mark.opacity;
	};
	return { mark, tween, after, time };
}

describe("LightTween", () => {
	it("eases a mark's light to its aim, and rests there", () => {
		const { mark, tween, after } = lit();
		tween.aim(mark, 0.2);
		expect(mark.opacity, "it starts from what it is").toBe(1);
		const halfway = after(EFFECT_MS.light / 2);
		expect([halfway < 1, halfway > 0.2, tween.running]).toEqual([true, true, true]);
		expect(after(EFFECT_MS.light / 2)).toBe(0.2);
		expect(tween.running).toBe(false);
	});

	it("turns back from where the light is", () => {
		const { mark, tween, after } = lit();
		tween.aim(mark, 0.2);
		const halfway = after(EFFECT_MS.light / 2);
		tween.aim(mark, 1);
		expect(after(0)).toBe(halfway);
		expect(after(EFFECT_MS.light / 10)).toBeGreaterThan(halfway);
		expect(after(EFFECT_MS.light)).toBe(1);
	});

	it("goes on where the same aim is stated again, and doesn't start where the light is at its aim", () => {
		const { mark, tween, after } = lit();
		tween.aim(mark, 1);
		expect(tween.running).toBe(false);
		tween.aim(mark, 0.2);
		after(EFFECT_MS.light / 2);
		tween.aim(mark, 0.2);
		expect(after(EFFECT_MS.light / 2)).toBe(0.2);
	});

	it("takes its aim at once where motion rests, also when it comes to rest on the way", () => {
		const still = lit({ moves: false });
		still.tween.aim(still.mark, 0.2);
		expect([still.mark.opacity, still.tween.running]).toEqual([0.2, false]);
		const { mark, tween, after, time } = lit();
		tween.aim(mark, 0.2);
		time.moves = false;
		expect([after(1), tween.running]).toEqual([0.2, false]);
	});

	it("goes out once, and then calls what releases the mark", () => {
		for (const moves of [true, false]) {
			const { mark, tween, after } = lit({ moves });
			let released = 0;
			tween.goOut([mark], () => released++);
			after(EFFECT_MS.light / 2);
			expect(released).toBe(moves ? 0 : 1);
			after(EFFECT_MS.light);
			after(EFFECT_MS.light);
			expect([mark.opacity, released]).toEqual([0, 1]);
		}
	});

	it("gives a mark drawn anew the light, and the aim, of the one it replaces", () => {
		const { mark, tween, after } = lit();
		tween.aim(mark, 0.2);
		const halfway = after(EFFECT_MS.light / 2);
		const anew = { opacity: 1 };
		tween.replace(mark, anew);
		expect(anew.opacity).toBe(halfway);
		after(EFFECT_MS.light / 2);
		expect(anew.opacity).toBe(0.2);
	});
});
