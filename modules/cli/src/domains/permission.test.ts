import { describe, expect, it } from "vitest";
import { grantFlags, grantsOf, HOST_FACTS, PERMISSION_FLAG } from "./permission.js";

describe("the grants of a run", () => {
	const grants = grantsOf({ configDir: "/repo/tests", clears: ["capture"], writes: ["../once"], codeRoots: ["/repo"], scratch: ["/tmp"] });

	it("write the config's directory, the paths it clears and writes, and the scratch directories, and read those and the code", () => {
		expect(grants.write).toEqual(["/repo/tests", "/repo/tests/capture", "/repo/once", "/tmp"]);
		expect(grants.read).toEqual(["/repo", "/repo/tests", "/repo/tests/capture", "/repo/once", "/tmp", ...HOST_FACTS]);
	});

	it("are Node's flags of its permission model", () => {
		expect(grantFlags(grants)).toEqual([
			PERMISSION_FLAG,
			"--allow-fs-read=/repo",
			"--allow-fs-read=/repo/tests",
			"--allow-fs-read=/repo/tests/capture",
			"--allow-fs-read=/repo/once",
			"--allow-fs-read=/tmp",
			...HOST_FACTS.map((at) => `--allow-fs-read=${at}`),
			"--allow-fs-write=/repo/tests",
			"--allow-fs-write=/repo/tests/capture",
			"--allow-fs-write=/repo/once",
			"--allow-fs-write=/tmp",
			"--allow-child-process",
			"--allow-worker",
			"--allow-addons",
		]);
	});
});
