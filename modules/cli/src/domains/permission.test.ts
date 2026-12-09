import { describe, expect, it } from "vitest";
import { PROCESS_GRANT } from "@haibun/core/lib/steps/domains/stepper.js";
import { grantFlags, grantsOf, HOST_FACTS, PERMISSION_FLAG, QUIET_GRANT_WARNING } from "./permission.js";

describe("the grants of a run", () => {
	const sources = { configDir: "/repo/tests", clears: ["capture"], writes: ["../once"], codeRoots: ["/repo"], scratch: ["/tmp"] };
	const grants = grantsOf({ ...sources, declared: [PROCESS_GRANT.childProcess, PROCESS_GRANT.addons] });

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
			QUIET_GRANT_WARNING,
		]);
	});

	it("start a child process and load an addon only where a stepper the config loads declares the need", () => {
		const undeclared = grantsOf({ ...sources, declared: [] });
		expect(undeclared).toMatchObject({ childProcess: false, worker: true, addons: false });
		expect(grantFlags(undeclared)).not.toContain("--allow-child-process");
		expect(grantFlags(undeclared), "a run that grants neither keeps Node's SecurityWarning").not.toContain(QUIET_GRANT_WARNING);
		expect(grantsOf({ ...sources, declared: [PROCESS_GRANT.childProcess] })).toMatchObject({ childProcess: true, addons: false });
	});
});
