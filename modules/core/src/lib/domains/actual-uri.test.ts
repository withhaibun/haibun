import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { actualURI } from "./actual-uri.js";
import { TEST_BASE_OPTIONS } from "../test/lib.js";

describe("the address of a file a run reports", () => {
	it("is under the project's directory on the host, where the option names it, and otherwise under the working directory", () => {
		const hosted = { ...TEST_BASE_OPTIONS, HOST_PROJECT_DIR: "/home/person/project" };
		for (const file of ["capture/report.html", resolve("capture/report.html")]) {
			expect(actualURI(TEST_BASE_OPTIONS, file)).toEqual(pathToFileURL(resolve("capture/report.html")));
			expect(actualURI(hosted, file)).toEqual(pathToFileURL("/home/person/project/capture/report.html"));
		}
	});
});
