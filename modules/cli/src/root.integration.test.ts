import { afterEach, describe, expect, it, vi } from "vitest";
import path from "node:path";
import { SOURCES_PATH } from "@haibun/core/lib/domains/served-paths.js";
import { sourcePathOfFile } from "@haibun/core/lib/adapters/source-files.js";
import { locatedBase, supervisorPorts } from "./root.js";

describe("locatedBase", () => {
	afterEach(() => vi.restoreAllMocks());
	const config = path.resolve("modules/cli/config.base.json");
	const elsewhere = path.resolve("e2e-tests");

	it("finds the file a source address names in the working directory's checkout, and doesn't look for a host's file at the address, which Node's permission model refuses", () => {
		const looked = vi.spyOn(supervisorPorts.fs, "existsSync");
		const address = `${SOURCES_PATH}${sourcePathOfFile(config)}`;
		expect(locatedBase(address, elsewhere)).toBe(config);
		expect(looked).not.toHaveBeenCalledWith(address);
	});

	it("reads an address that names no file of a checkout as a path of the host", () => {
		const absent = `${SOURCES_PATH}no-package/absent/config.json`;
		expect(locatedBase(absent, elsewhere)).toBe(absent);
	});

	it("looks for no file outside a checkout where an address names one, so a refused caller doesn't learn whether the host holds it", () => {
		const looked = vi.spyOn(supervisorPorts.fs, "existsSync");
		for (const outside of ["../../../../../../../../../etc/hostname", "a%2F..%2F..%2F..%2F..%2F..%2F..%2F..%2F..%2F..%2Fetc%2Fhostname"]) {
			const address = `${SOURCES_PATH}${outside}`;
			expect(locatedBase(address, elsewhere)).toBe(path.resolve(address));
		}
		expect(looked).not.toHaveBeenCalled();
	});

	it("finds a path from the directory it is named from", () => {
		expect(locatedBase("shu-self-test", elsewhere)).toBe(path.join(elsewhere, "shu-self-test"));
	});
});
