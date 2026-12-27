/** The bundled coast and borders: the ISO borders are drawn, with a disputed one dashed, and a choice of none draws none. */
import { describe, expect, it } from "vitest";
import { ISO_BORDERS, NO_BORDERS } from "../domains/borders.js";
import { BORDERS_B64, COASTLINE_B64, DISPUTED_BORDERS_B64 } from "../domains/world-borders.js";
import { attributionOf, bordersOf, dashesOf, decodedLines, landRings, ringsOf } from "./world-lines.js";

type TPoint = [number, number];
const lengthOf = (lines: readonly TPoint[][]): number =>
	lines.reduce((sum, line) => sum + line.slice(1).reduce((of, [x, y], at) => of + Math.hypot(x - (line[at]?.[0] ?? 0), y - (line[at]?.[1] ?? 0)), 0), 0);

describe("the borders of a map", () => {
	it("draws each border whole and each disputed one in dashes", () => {
		const [borders, disputed] = [decodedLines(BORDERS_B64), decodedLines(DISPUTED_BORDERS_B64)];
		expect(disputed.length).toBeGreaterThan(0);
		expect(bordersOf(ISO_BORDERS)).toEqual({ type: "MultiLineString", coordinates: [...borders, ...disputed.flatMap(dashesOf)] });
	});

	it("ends each line at the 180th meridian, so none of its segments goes around the globe on a flat map", () => {
		const lines = [COASTLINE_B64, BORDERS_B64, DISPUTED_BORDERS_B64].flatMap(decodedLines);
		expect(lines.filter((line) => line.slice(1).some(([longitude], at) => Math.abs(longitude - (line[at]?.[0] ?? longitude)) > 180))).toEqual([]);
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

/** Whether a point lies within an odd number of `rings`, as the fill of the water's picture judges it. */
const within = (rings: readonly TPoint[][], [x, y]: TPoint): boolean =>
	rings.reduce(
		(odd, ring) =>
			ring.reduce((inside, [ax, ay], at) => {
				const [bx, by] = ring[(at + 1) % ring.length] ?? [ax, ay];
				return ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !inside : inside;
			}, odd),
		false,
	);

describe("the land of a map", () => {
	it("joins lines whose ends meet, in either direction, and leaves out a line that encloses nothing", () => {
		const [west, east]: TPoint[][] = [
			[
				[0, 0],
				[0, 5],
				[0, 9],
				[5, 10],
			],
			[
				[0, 0],
				[5, 0],
				[9, 5],
				[5, 10],
			],
		];
		const [ring, ...others] = ringsOf([
			west ?? [],
			[
				[20, 20],
				[21, 21],
			],
			east ?? [],
		]);
		expect(others).toEqual([]);
		expect(ring?.[0]).toEqual(ring?.at(-1));
		expect(ring).toHaveLength(7);
	});

	it.each<[string, TPoint, boolean]>([
		["Toronto", [-79.4, 44.2], true],
		["the Amazon", [-60, -5], true],
		["Patagonia", [-69, -45], true],
		["the Sahara", [10, 23], true],
		["eastern Siberia", [170, 66], true],
		["Chukotka, across the 180th meridian", [-177, 66.5], true],
		["Australia", [134, -25], true],
		["the south pole", [0, -89.5], true],
		["the Atlantic", [-35, 30], false],
		["the Pacific", [-150, 0], false],
		["Hudson Bay", [-85, 60], false],
		["the Caspian Sea", [51, 41], false],
		["the Arctic Ocean", [0, 88], false],
	])("tells land from water at %s", (_place, at, land) => {
		expect(within(landRings(), at)).toBe(land);
	});
});
