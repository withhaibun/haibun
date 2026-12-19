import { describe, it, expect } from "vitest";
import { assertSingleCopy, singleCopyRefusal } from "./single-copy.js";

const SOURCE_COPY = new URL("./domains.ts", import.meta.url).href;

describe("a process reads one copy of core", () => {
	it("accepts the same copy again", () => {
		const holder = {};
		assertSingleCopy("file:///a/core/build/lib/domains/domains.js", holder);
		expect(() => assertSingleCopy("file:///a/core/build/lib/domains/domains.js", holder)).not.toThrow();
	});
	it("refuses a second copy, naming both paths and the root's command", () => {
		const holder = {};
		assertSingleCopy("file:///a/core/src/lib/domains/domains.ts", holder);
		expect(() => assertSingleCopy("file:///a/core/build/lib/domains/domains.js", holder)).toThrow(
			singleCopyRefusal("file:///a/core/src/lib/domains/domains.ts", "file:///a/core/build/lib/domains/domains.js"),
		);
	});
	it("records this process's copy when domains.ts loads, so a second copy of it is refused", async () => {
		await import("./domains.js");
		expect(() => assertSingleCopy("file:///elsewhere/domains.js")).toThrow(singleCopyRefusal(SOURCE_COPY, "file:///elsewhere/domains.js"));
	});
	it("refuses the built copy of core when the source copy is loaded, naming both paths", async () => {
		await import("./domains.js");
		const built = new URL("../../../build/lib/domains/domains.js", import.meta.url).href;
		await expect(import(/* @vite-ignore */ built)).rejects.toThrow(singleCopyRefusal(SOURCE_COPY, built));
	});
});
