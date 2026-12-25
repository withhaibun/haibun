import { describe, expect, it } from "vitest";
import { base64, base64Octets, base64url } from "./base64.js";

describe("octets in base64", () => {
	it("read back from base64 and from unpadded base64url", () => {
		// The octets whose base64 holds the two characters that base64url replaces, and padding.
		const octets = Uint8Array.of(251, 255, 191, 0);
		expect([base64(octets), base64url(octets)]).toEqual(["+/+/AA==", "-_-_AA"]);
		expect([base64Octets(base64(octets)), base64Octets(base64url(octets))]).toEqual([octets, octets]);
	});

	it("are written and read at a length past a call's most arguments", () => {
		const octets = Uint8Array.from({ length: 1_000_000 }, (_, at) => at % 256);
		expect(base64Octets(base64url(octets))).toEqual(octets);
	});
});
