import { describe, expect, it } from "vitest";
import { locateQuoteOffsets } from "./quote-anchor.js";

/** A heading as an extraction of a PDF writes it, with two spaces after its number, and the clause's references to it. */
const EXTRACTED = "modules.\n\n7.1.3  Signatures, certificates and keys\nin accordance with Clause\n7.1.3 of this Specification.";

describe("locateQuoteOffsets", () => {
	it("locates a quote whose suffix states one space where the text holds a run of whitespace, as a TextQuoteSelector matches rendered text", () => {
		const at = EXTRACTED.indexOf("7.1.3");
		expect(locateQuoteOffsets(EXTRACTED, "7.1.3", undefined, " Signatures")).toEqual({ start: at, end: at + "7.1.3".length });
	});
	it("matches a line break in the text by a space in the prefix, and picks the occurrence the context names", () => {
		const at = EXTRACTED.lastIndexOf("7.1.3");
		expect(locateQuoteOffsets(EXTRACTED, "7.1.3", "with Clause ", " of this")).toEqual({ start: at, end: at + "7.1.3".length });
	});
	it("states the range of the text's own words where the quote spaces them otherwise", () => {
		const at = EXTRACTED.indexOf("7.1.3  Signatures");
		expect(locateQuoteOffsets(EXTRACTED, "7.1.3 Signatures")).toEqual({ start: at, end: at + "7.1.3  Signatures".length });
	});
	it("reads the quote's characters literally, not as a pattern", () => {
		expect(locateQuoteOffsets("7x1x3 Signatures", "7.1.3")).toBeNull();
	});
	it("doesn't locate a quote whose context the text doesn't hold", () => {
		expect(locateQuoteOffsets(EXTRACTED, "7.1.3", undefined, " Annexes")).toBeNull();
	});
	it("refuses an empty quote", () => {
		expect(() => locateQuoteOffsets(EXTRACTED, "")).toThrow(/empty/);
	});
});
