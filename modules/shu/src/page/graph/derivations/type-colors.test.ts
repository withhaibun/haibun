import { afterEach, describe, expect, it } from "vitest";
import { colorForType, giveTypeColors, TYPE_PALETTE } from "./type-colors.js";

const types = (count: number): string[] => Array.from({ length: count }, (_, at) => `Type${at}`);

describe("a type's colour", () => {
	afterEach(() => giveTypeColors([]));

	it("is its own among the types of the catalog, while the palette has one for each", () => {
		const declared = types(TYPE_PALETTE.length);
		expect(new Set(declared.map(colorForType)).size, "two names hash to one place").toBeLessThan(declared.length);
		giveTypeColors(declared);
		expect(new Set(declared.map(colorForType)).size).toBe(declared.length);
	});

	it("is the same in each page that holds the same types, and that of the type's name where the catalog doesn't declare it", () => {
		const undeclared = colorForType("Undeclared");
		giveTypeColors(types(50));
		const first = types(50).map(colorForType);
		giveTypeColors(types(50));
		expect(types(50).map(colorForType)).toEqual(first);
		expect(colorForType("Undeclared")).toBe(undeclared);
	});
});
