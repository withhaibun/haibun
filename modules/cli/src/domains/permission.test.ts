import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { PROCESS_GRANT } from "@haibun/core/lib/steps/domains/stepper.js";
import { exitCaller, grantFlags, grantsOf, HOST_FACTS, NET_FLAG, NET_NARROWS_BY_HOST, PERMISSION_FLAG } from "./permission.js";

describe("the grants of a run", () => {
	const sources = { configDir: "/repo/tests", clears: ["capture"], writes: ["../once"], hosts: ["nextcloud.example"], codeRoots: ["/repo"], scratch: ["/tmp"] };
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
			// The network the config's hosts name, held as this Node reads its flag.
			NET_NARROWS_BY_HOST ? `${NET_FLAG}=nextcloud.example` : NET_FLAG,
			"--allow-child-process",
			"--allow-worker",
			"--allow-addons",
		]);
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

	it("hold the network a config names hosts for, and no network where it names none", () => {
		const netFlags = (hosts: readonly string[]) => grantFlags(grantsOf({ ...sources, hosts, declared: [] })).filter((flag) => flag.startsWith(NET_FLAG));
		expect(netFlags([]), "a config that names no host is granted no network").toEqual([]);
		expect(netFlags(["nextcloud.example", "mail.example"]), "the hosts a config names are the network its run holds").toEqual([
			NET_NARROWS_BY_HOST ? `${NET_FLAG}=nextcloud.example,mail.example` : NET_FLAG,
		]);
		expect(grantsOf({ ...sources, hosts: ["nextcloud.example", "nextcloud.example"], declared: [] }).net, "a host a config names twice is granted once").toEqual([
			"nextcloud.example",
		]);
	});

	it("states whether this Node narrows --allow-net by host, as its flag really behaves", () => {
		// A permitted process holds a grant for a host it never dials. Where the flag narrows by host, the dial of a closed port on
		// another host is refused (ERR_ACCESS_DENIED); where the flag grants every host, Node reaches the port and the port refuses
		// (ECONNREFUSED), which is what Node v26.13.1 does with a value it reads as nothing.
		const dial =
			'import("node:net").then(({ default: net }) => { const s = net.createConnection({ host: "127.0.0.1", port: 9 }); s.on("connect", () => { console.log("connected"); s.destroy(); }); s.on("error", (e) => console.log(e.code)); });';
		const { stdout } = spawnSync(process.execPath, ["--permission", `${NET_FLAG}=net-grant-probe.invalid`, "-e", dial], { encoding: "utf-8" });
		expect(stdout.includes("ECONNREFUSED"), `Node ${process.versions.node} held --allow-net as ${stdout.trim()}; NET_NARROWS_BY_HOST states ${NET_NARROWS_BY_HOST}`).toBe(
			!NET_NARROWS_BY_HOST,
		);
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
