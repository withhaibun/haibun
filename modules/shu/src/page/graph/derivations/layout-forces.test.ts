/** The room a node's label takes in the layout. */
import { describe, it, expect } from "vitest";
import { chipTextHeight, collideRadius, MAX_LABEL_CHARS, sameChipSize, truncateLabel } from "./layout-forces.js";

describe("label sizing: a long id can't inflate the chip or the footprint", () => {
	it("a chip whose text changes within its size keeps its place, and one whose lines are more or longer doesn't", () => {
		expect(sameChipSize("You\nends in 15s", "You\nends in 14s")).toBe(true);
		expect([sameChipSize("You\nends in 1m", "You\nends in 59s"), sameChipSize("You", "You\nwithdrawn")]).toEqual([false, false]);
	});

	it("chipTextHeight is 3 for a chip, 4 for a cluster", () => {
		expect(chipTextHeight({})).toBe(3);
		expect(chipTextHeight({ isCluster: true })).toBe(4);
	});

	it("collideRadius grows linearly with the label length BELOW the cap", () => {
		expect(collideRadius({ name: "x".repeat(10) })).toBeCloseTo(3 * 0.6 + 10 * 3 * 0.28, 9);
	});

	it("collideRadius is BOUNDED at MAX_LABEL_CHARS, past the cap a longer id doesn't add radius", () => {
		const capped = collideRadius({ name: "x".repeat(MAX_LABEL_CHARS) });
		expect(collideRadius({ name: "x".repeat(200) })).toBe(capped);
		expect(capped).toBeCloseTo(3 * 0.6 + MAX_LABEL_CHARS * 3 * 0.28, 9);
	});

	it("truncateLabel states a DID by its method and its end, since the DIDs of one method begin alike", () => {
		expect(["did:key:z6MkhaXgBZDvotDkL5257", "did:web:harbour.example"].map(truncateLabel)).toEqual(["did:key:…kL5257", "did:web:…xample"]);
	});

	it("truncateLabel caps the chip text at MAX_LABEL_CHARS with an ellipsis; a short label passes through verbatim", () => {
		expect(truncateLabel("short label")).toBe("short label");
		const longId = `u${"A".repeat(87)}`; // an 88-char base64-like @id
		const t = truncateLabel(longId);
		expect(t.length).toBe(MAX_LABEL_CHARS);
		expect(t.endsWith("…")).toBe(true);
	});
});
