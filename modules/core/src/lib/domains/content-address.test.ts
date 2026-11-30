import { describe, expect, it } from "vitest";
import { octetsHash, octetsHasher } from "./content-address.js";

describe("a hash of octets that arrive in parts", () => {
	it("states the hash of the parts joined, as a download's chunks name the file they make", () => {
		const parts = ["a download ", "in three ", "chunks"].map((part) => new TextEncoder().encode(part));
		const hasher = octetsHasher();
		for (const part of parts) hasher.update(part);
		expect(hasher.digest()).toBe(octetsHash(new TextEncoder().encode("a download in three chunks")));
	});
});
