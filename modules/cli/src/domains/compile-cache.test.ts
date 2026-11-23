/** The CLI's compile cache is the user's own, never in the shared temporary directory. */
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";
import { COMPILE_CACHE_MODE, compileCacheDir } from "./compile-cache.js";

describe("the compile cache's directory", () => {
	it("is in the user's cache directory, which another user doesn't write, and outside the shared temporary directory", () => {
		expect(compileCacheDir({ XDG_CACHE_HOME: "/home/u/.xdg-cache" }, "/home/u")).toBe("/home/u/.xdg-cache/haibun/node-compile-cache");
		expect(compileCacheDir({}, "/home/u")).toBe("/home/u/.cache/haibun/node-compile-cache");
		expect(compileCacheDir({}, "/home/u").startsWith(tmpdir())).toBe(false);
		expect(COMPILE_CACHE_MODE & 0o077, "a mode that admits another user").toBe(0);
	});
});
