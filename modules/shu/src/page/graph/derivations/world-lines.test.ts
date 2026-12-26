/** The bundled coast and borders: each viewpoint draws its own borders from the same lines, a disputed one is dashed, and a choice of none draws none. */
import { describe, expect, it } from "vitest";
import { BORDER_CHOICES, bordersLabel, DEFAULT_BORDERS, NO_BORDERS, type TBorderChoice } from "../domains/borders.js";
import { DIFFERING_LINES, LINE_KIND } from "../domains/world-borders.js";
import { attributionOf, bordersOf, dashesOf } from "./world-lines.js";

type TPoint = [number, number];
const linesOf = (choice: TBorderChoice): TPoint[][] => (bordersOf(choice) as { coordinates: TPoint[][] } | undefined)?.coordinates ?? [];
const lengthOf = (lines: readonly TPoint[][]): number =>
	lines.reduce((sum, line) => sum + line.slice(1).reduce((of, [x, y], at) => of + Math.hypot(x - (line[at]?.[0] ?? 0), y - (line[at]?.[1] ?? 0)), 0), 0);

describe("the borders of a viewpoint", () => {
	it("states a kind for the same lines in every viewpoint", () => {
		const kinds = Object.values(DIFFERING_LINES);
		expect(new Set(kinds.map((stated) => stated.length)).size).toBe(1);
		expect(new Set(kinds.join(""))).toEqual(new Set(Object.values(LINE_KIND)));
	});

	it("draws no line for the choice of none", () => {
		expect(bordersOf(NO_BORDERS)).toBeUndefined();
	});

	it("draws a different set of lines where viewpoints differ, over the lines they agree on", () => {
		const [ofIndia, ofPakistan] = [linesOf("IN"), linesOf("PK")];
		expect(ofIndia).not.toEqual(ofPakistan);
		const agreed = linesOf(DEFAULT_BORDERS).slice(0, 300);
		expect(ofIndia.slice(0, 300)).toEqual(agreed);
		expect(ofPakistan.slice(0, 300)).toEqual(agreed);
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

	it("names each choice apart, and states the choice with the source of the lines", () => {
		expect(new Set(BORDER_CHOICES.map(bordersLabel)).size).toBe(BORDER_CHOICES.length);
		expect(attributionOf("IN")).toContain("Borders: India");
		expect(attributionOf(NO_BORDERS)).toContain("Borders: none");
	});
});
