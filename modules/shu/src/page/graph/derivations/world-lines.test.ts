/** The bundled coast and borders: the ISO borders are drawn, with a disputed one dashed, and a choice of none draws none. */
import { describe, expect, it } from "vitest";
import { ISO_BORDERS, NO_BORDERS } from "../domains/borders.js";
import { BORDERS_B64, DISPUTED_BORDERS_B64 } from "../domains/world-borders.js";
import { attributionOf, bordersOf, dashesOf, decodedLines } from "./world-lines.js";

type TPoint = [number, number];
const lengthOf = (lines: readonly TPoint[][]): number =>
	lines.reduce((sum, line) => sum + line.slice(1).reduce((of, [x, y], at) => of + Math.hypot(x - (line[at]?.[0] ?? 0), y - (line[at]?.[1] ?? 0)), 0), 0);

describe("the borders of a map", () => {
	it("draws each border whole and each disputed one in dashes", () => {
		const [borders, disputed] = [decodedLines(BORDERS_B64), decodedLines(DISPUTED_BORDERS_B64)];
		expect(disputed.length).toBeGreaterThan(0);
		expect(bordersOf(ISO_BORDERS)).toEqual({ type: "MultiLineString", coordinates: [...borders, ...disputed.flatMap(dashesOf)] });
	});

	it("draws no line for the choice of none", () => {
		expect(bordersOf(NO_BORDERS)).toBeUndefined();
	});

	it("cuts a line into dashes that begin and end on it, with gaps between them", () => {
		const line: TPoint[] = [
			[0, 0],
			[1, 0],
			[10, 0],
		];
		const dashes = dashesOf(line);
		expect(dashes.length).toBeGreaterThan(5);
		expect(dashes[0]?.[0]).toEqual([0, 0]);
		expect(dashes.flat().every(([x, y]) => x >= 0 && x <= 10 && y === 0)).toBe(true);
		expect(lengthOf(dashes)).toBeGreaterThan(5);
		expect(lengthOf(dashes)).toBeLessThan(7);
	});

	it("states the choice with the source of the lines", () => {
		expect(attributionOf(ISO_BORDERS)).toContain("Borders: ISO");
		expect(attributionOf(NO_BORDERS)).toContain("Borders: none");
	});
});
