import { describe, it, expect } from "vitest";
import { assertSingleCopy, SINGLE_COPY_COMMAND } from "./single-copy.js";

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
			new RegExp(`file:///a/core/src/lib/domains/domains\\.ts.*file:///a/core/build/lib/domains/domains\\.js.*${SINGLE_COPY_COMMAND.slice(0, 20)}`),
		);
	});
	it("records this process's copy when domains.ts loads, so a second copy of it is refused", async () => {
		await import("./domains.js");
		expect(() => assertSingleCopy("file:///elsewhere/domains.js")).toThrow(/domains\.ts|domains\.js/);
	});
	it("refuses the built copy of core when the source copy is loaded, naming both paths", async () => {
		await import("./domains.js");
		const built = new URL("../../../build/lib/domains/domains.js", import.meta.url).href;
		await expect(import(/* @vite-ignore */ built)).rejects.toThrow(/domains\.ts and again from .*build\/lib\/domains\/domains\.js/);
	});
});
