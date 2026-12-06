import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { actualURI } from "./actual-uri.js";
import { TEST_BASE_OPTIONS } from "../test/lib.js";

describe("the address of a file a run reports", () => {
	it("is from the directory where a recording's container mounts the project, where the option names it, and otherwise from the working directory", () => {
		expect(actualURI(TEST_BASE_OPTIONS, "capture/report.html")).toEqual(pathToFileURL(resolve("capture/report.html")));
		expect(actualURI({ ...TEST_BASE_OPTIONS, HOST_PROJECT_DIR: "/home/person/project" }, "capture/report.html")).toEqual(pathToFileURL("/home/person/project/capture/report.html"));
	});
});
