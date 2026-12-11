import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { PROCESS_GRANT } from "@haibun/core/lib/steps/domains/stepper.js";
import { exitCaller, grantFlags, grantsOf, HOST_FACTS, PERMISSION_FLAG } from "./permission.js";

describe("the grants of a run", () => {
	const sources = { configDir: "/repo/tests", clears: ["capture"], writes: ["../once"], codeRoots: ["/repo"], scratch: ["/tmp"], dials: [] };
	const grants = grantsOf({ ...sources, declared: [PROCESS_GRANT.childProcess, PROCESS_GRANT.addons, PROCESS_GRANT.worker] });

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

	it("hold the network for the hosts its config states it dials, and none of the loopback address it reaches itself", () => {
		const dials = grantsOf({
			...sources,
			dials: ["https://nc.example/remote.php/dav", "http://localhost:8727,https://c2.zooid.org", "https://cloud.host.test:8443/index.php", "8727", "did:key:z6Mk"],
			declared: [],
		});
		expect(dials.net).toEqual(["nc.example", "c2.zooid.org", "cloud.host.test:8443"]);
		expect(grantFlags(dials)).toContain("--allow-net=nc.example,c2.zooid.org,cloud.host.test:8443");
		expect(grantFlags(grantsOf({ ...sources, dials: ["http://localhost:8727"], declared: [] })), "a config that dials only this host holds no network").not.toContain(
			"--allow-net",
		);
	});

	it("start a child process or a worker and load an addon only where a stepper or a step a run states declares the need", () => {
		const undeclared = grantsOf({ ...sources, declared: [] });
		expect(undeclared).toMatchObject({ childProcess: false, worker: false, addons: false });
		expect(grantFlags(undeclared), "a run that declares no grant holds none, so Node prints no SecurityWarning").toEqual(
			expect.not.arrayContaining(["--allow-child-process", "--allow-worker", "--allow-addons"]),
		);
		expect(grantsOf({ ...sources, declared: [PROCESS_GRANT.childProcess] })).toMatchObject({ childProcess: true, worker: false, addons: false });
		expect(grantsOf({ ...sources, declared: [PROCESS_GRANT.worker] })).toMatchObject({ childProcess: false, worker: true, addons: false });
	});
});

describe("the frame that ended a process", () => {
	it("is the frame that called process.exit, as Node states it to an exit listener", () => {
		const ends = 'process.once("exit", () => process.stdout.write(new Error().stack)); (function libraryEnds() { process.exit(1); })();';
		const { stdout } = spawnSync(process.execPath, ["-e", ends], { encoding: "utf-8" });
		expect(exitCaller(stdout)).toMatch(/^at libraryEnds /);
	});
	it("is unstated where nothing called process.exit", () => expect(exitCaller(new Error().stack)).toBeUndefined());
});
