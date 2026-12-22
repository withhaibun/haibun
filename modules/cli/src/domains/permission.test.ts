import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { LOOPBACK_HOSTS, NET_NARROWS_BY_HOST } from "@haibun/core/lib/domains/read-hosts.js";
import { PROCESS_GRANT } from "@haibun/core/lib/steps/domains/stepper.js";
import { exitCaller, forkedFlags, grantFlags, grantsOf, HOST_FACTS, NET_FLAG, NET_GRANT_NOTE, PERMISSION_FLAG } from "./permission.js";

describe("the grants of a run", () => {
	const sources = {
		configDir: "/repo/tests",
		clears: ["capture"],
		writes: ["../once"],
		hosts: ["nextcloud.example"],
		serves: false,
		codeRoots: ["/repo"],
		scratch: ["/tmp"],
		stores: ["/repo/capture"],
	};
	const grants = grantsOf({ ...sources, declared: [PROCESS_GRANT.childProcess, PROCESS_GRANT.addons, PROCESS_GRANT.worker] });

	it("write the config's directory, the paths it clears and writes, the scratch directories and the store's directory, and read those and the code", () => {
		expect(grants.write).toEqual(["/repo/tests", "/repo/tests/capture", "/repo/once", "/tmp", "/repo/capture"]);
		expect(grants.read).toEqual(["/repo", "/repo/tests", "/repo/tests/capture", "/repo/once", "/tmp", "/repo/capture", ...HOST_FACTS]);
	});

	it("are Node's flags of its permission model", () => {
		expect(grantFlags(grants)).toEqual([
			PERMISSION_FLAG,
			"--allow-fs-read=/repo",
			"--allow-fs-read=/repo/tests",
			"--allow-fs-read=/repo/tests/capture",
			"--allow-fs-read=/repo/once",
			"--allow-fs-read=/tmp",
			"--allow-fs-read=/repo/capture",
			...HOST_FACTS.map((at) => `--allow-fs-read=${at}`),
			"--allow-fs-write=/repo/tests",
			"--allow-fs-write=/repo/tests/capture",
			"--allow-fs-write=/repo/once",
			"--allow-fs-write=/tmp",
			"--allow-fs-write=/repo/capture",
			// The network the hosts its config names, held as this Node reads its flag.
			NET_NARROWS_BY_HOST ? `${NET_FLAG}=nextcloud.example,${LOOPBACK_HOSTS.join(",")}` : NET_FLAG,
			"--allow-child-process",
			"--disable-warning=PERM0002",
			"--allow-worker",
			"--disable-warning=PERM0006",
			"--allow-addons",
			"--disable-warning=PERM0001",
		]);
	});

	it("print no warning of a process grant in a process a permitted process forks with its own flags", () => {
		const forks = `require("node:child_process").fork("-e", ["0"], { execArgv: ${JSON.stringify(forkedFlags([...grantFlags(grants), "--import=a-loader"]))} });`;
		const { stderr, status } = spawnSync(process.execPath, [...grantFlags(grants), "-e", forks], { encoding: "utf-8" });
		expect(status, stderr).toBe(0);
		expect(stderr).not.toMatch(/PERM\d+/);
	});

	it("print no warning of a process grant on the main thread or in a worker, and print every other warning in both", () => {
		const WARNED = { main: "a warning of the main thread", worker: "a warning of the worker" };
		const warns = (said: string) => `process.emitWarning(${JSON.stringify(said)}, "SecurityWarning", "PROBE")`;
		const script = `${warns(WARNED.main)}; new (require("node:worker_threads").Worker)(${JSON.stringify(warns(WARNED.worker))}, { eval: true });`;
		const { stderr, status } = spawnSync(process.execPath, [...grantFlags(grants), "-e", script], { encoding: "utf-8" });
		expect(status, stderr).toBe(0);
		expect(stderr).not.toMatch(/PERM\d+/);
		expect(stderr).toContain(WARNED.main);
		expect(stderr).toContain(WARNED.worker);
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

	it("hold the network a config names hosts for, the network a config serves with, and none where it does neither", () => {
		const netFlags = (hosts: readonly string[], serves = false) => grantFlags(grantsOf({ ...sources, hosts, serves, declared: [] })).filter((flag) => flag.startsWith(NET_FLAG));
		expect(netFlags([]), "a config that names no host and opens no port is granted no network").toEqual([]);
		expect(netFlags([], true), "a config that names no host but serves is granted the network its server binds its port with").toEqual([NET_FLAG]);
		const named = netFlags(["nextcloud.example", "mail.example"]);
		expect(named, "the hosts a config names are the network its run holds, beside this machine's loopback").toEqual([
			NET_NARROWS_BY_HOST ? `${NET_FLAG}=nextcloud.example,mail.example,${LOOPBACK_HOSTS.join(",")}` : NET_FLAG,
		]);
		expect(netFlags(["nextcloud.example", "mail.example"], true), "a config that names hosts holds that network whether it serves or not").toEqual(named);
		expect(grantsOf({ ...sources, hosts: ["nextcloud.example", "nextcloud.example"], declared: [] }).net, "a host a config names twice is granted once").toEqual([
			"nextcloud.example",
		]);
	});

	it("state on the grant line whether the network it holds came from a bind", () => {
		expect(NET_GRANT_NOTE([], false), "a config that serves nothing states that it holds no network").toContain("granted no network");
		const serving = NET_GRANT_NOTE([], true);
		expect(serving, "a config that serves and names no host states the widening and what the actuality binds with it").toContain("bind");
		expect(serving, "and states that its egress gate is what holds the widening").toContain("egress gate");
	});

	it("states whether this Node narrows --allow-net by the hosts its value names, as its grant really holds", () => {
		// A permitted process holds a grant scoped to one host. Where the flag narrows, `process.permission.has` returns false for a host
		// the value doesn't name; where the flag grants every host or none, it returns true for every host, which is what Node v26.13.1
		// does with a value it reads as nothing. The grant must be held for that response to state narrowing, so the probe reads the host
		// the value names too.
		const named = "net-grant-probe-granted.invalid";
		const unlisted = "net-grant-probe-unlisted.invalid";
		const probe = `const has = (what) => { try { return String(process.permission.has("net", what)); } catch { return "throws"; } };
console.log(JSON.stringify([has(${JSON.stringify(named)}), has(${JSON.stringify(`${unlisted}:443`)})]));`;
		const { stdout } = spawnSync(process.execPath, ["--permission", `${NET_FLAG}=${named}`, "-e", probe], { encoding: "utf-8" });
		const [holdsNamed, holdsUnlisted] = (JSON.parse(stdout) as string[]).map((answer) => answer.trim());
		const narrows = holdsNamed === "true" && holdsUnlisted === "false";
		expect(
			narrows,
			`Node ${process.versions.node} held ${NET_FLAG}=${named}: ${holdsNamed} for the host it names, ${holdsUnlisted} for one it doesn't; NET_NARROWS_BY_HOST states ${NET_NARROWS_BY_HOST}`,
		).toBe(NET_NARROWS_BY_HOST);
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
