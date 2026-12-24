import { describe, expect, it } from "vitest";
import { requestedRange } from "./byte-range.js";

describe("the bytes a Range header asks for of a file of 10 bytes", () => {
	it.each([
		["bytes=0-0", { start: 0, end: 0 }],
		["bytes=2-5", { start: 2, end: 5 }],
		["Bytes=7-", { start: 7, end: 9 }],
		["bytes=7-400", { start: 7, end: 9 }],
		["bytes=-3", { start: 7, end: 9 }],
		["bytes=-400", { start: 0, end: 9 }],
	])("%s are bytes the file holds", (header, range) => {
		expect(requestedRange(header, 10)).toEqual(range);
	});

	it.each(["bytes=10-", "bytes=10-12", `bytes=${"9".repeat(400)}-`, "bytes=-0"])("%s are past its end", (header) => {
		expect(requestedRange(header, 10)).toBe("none");
	});

	it.each([undefined, "", "bytes=", "bytes=-", "bytes=5-2", "bytes=0-1,4-5", "bytes=a-b", "items=0-1", "0-1"])(
		"%s asks for no one range, so the whole file is served",
		(header) => {
			expect(requestedRange(header, 10)).toBeUndefined();
		},
	);

	it("an empty file is served whole, since it has no range of bytes", () => {
		expect([requestedRange("bytes=0-", 0), requestedRange("bytes=-1", 0)]).toEqual([undefined, undefined]);
	});
});
