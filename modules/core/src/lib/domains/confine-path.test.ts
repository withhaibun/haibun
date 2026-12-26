import { describe, expect, it } from "vitest";
import { confinePath, isBelow, placeOf, type THostPaths } from "./confine-path.js";

const ROOT = "/home/proj";

describe("a path in a directory", () => {
	it("is the absolute path it names there, held or not, and the directory itself is in it", () => {
		expect(["src/a.ts", "src/../b.ts", `${ROOT}/src/a.ts`, ".", "..notes"].map((path) => confinePath(ROOT, path))).toEqual([
			`${ROOT}/src/a.ts`,
			`${ROOT}/b.ts`,
			`${ROOT}/src/a.ts`,
			ROOT,
			`${ROOT}/..notes`,
		]);
	});

	it("is none where it leads out, by `..`, by an absolute path or by a name that begins as the directory does", () => {
		expect(["..", "../other/x.ts", "src/../../x.ts", "/etc/passwd", `${ROOT}-other/x.ts`].map((path) => confinePath(ROOT, path))).toEqual([null, null, null, null, null]);
	});

	it("is below it where it isn't the directory itself", () => {
		expect([`${ROOT}/a`, ROOT, "/home"].map((path) => isBelow(ROOT, path))).toEqual([true, false, false]);
	});
});

describe("where a path leads", () => {
	const LINKS: Record<string, string | undefined> = { "/in/link": "/out", "/in/broken": undefined };
	const host: Pick<THostPaths, "holds" | "realPath"> = {
		holds: (path) => ["/", "/in", "/out", "/out/file", "/in/link", "/in/broken", "/in/link/file"].includes(path),
		realPath: (path) => (path in LINKS ? LINKS[path] : path.replace("/in/link", "/out")),
	};

	it("follows a link to an entry, and to where a missing entry would be", () => {
		expect(placeOf(host, "/in/link/file")).toEqual({ real: "/out/file", held: true });
		expect(placeOf(host, "/in/link/new/file")).toEqual({ real: "/out/new/file", held: false });
	});

	it("is nowhere for a link that reaches nothing", () => {
		expect(placeOf(host, "/in/broken")).toBeUndefined();
		expect(placeOf(host, "/in/broken/file")).toBeUndefined();
	});
});
