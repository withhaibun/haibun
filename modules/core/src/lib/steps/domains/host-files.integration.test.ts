import { mkdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { hostPaths } from "../../adapters/host-paths.js";
import { artifactRootOf } from "../../domains/capture-locator.js";
import { fieldRefusal } from "../../domains/refusal-terms.js";
import type { TAction } from "../../domains/actions.js";
import { DOMAIN_FILE_PATH, DOMAIN_REPOSITORY, HOST_PATH_DOMAINS } from "../../domains/domains.js";
import { RECORDS_STORE_FILE } from "../../records/domains/suite.js";
import { OK, Origin } from "../../domains/protocol.js";
import { READ_FILES_ACTION, WRITE_FILES_ACTION } from "../../domains/storage-port.js";
import { getDefaultWorld, getTestWorldWithOptions, reachingFiles } from "../../test/lib.js";
import { TEST_STEP } from "../../test/test-step.js";
import { StepArguments } from "../pipelines/populate-action-args.js";
import { testTempDir } from "../../test/temp-dir.js";
import {
	directoryRefusal,
	FILE_USE_NAMES,
	HostFiles,
	hostFilesOf,
	unheldRepositoryRefusal,
	unlocatedPathRefusal,
	unreachedPathRefusal,
	unstatedUseRefusal,
	type TFileUse,
} from "./host-files.js";

const NAME = "where";
let host: string;
let files: HostFiles;
const at = (path: string) => join(host, path);
const judged = (path: string, ...uses: TFileUse[]) => files.judged(uses, NAME, path);

beforeEach(() => {
	host = realpathSync(testTempDir("host-files-"));
	for (const dir of ["in/deep", "in/kept", "in/whole/deep", "in/.git", "out/shots", "beside", "own"]) mkdirSync(at(dir), { recursive: true });
	for (const file of ["in/a.txt", "in/deep/b.txt", "in/kept/key", "in/.env", "in/.ENV.local", "in/.git/config", "in/whole/deep/d.txt", "in/held.sqlite", "beside/c.txt"])
		writeFileSync(at(file), "made up");
	symlinkSync(at("beside"), at("in/link"));
	symlinkSync(at("beside/c.txt"), at("in/c.txt"));
	symlinkSync(at("in/a.txt"), at("beside/to-a.txt"));
	symlinkSync(at("absent"), at("in/broken"));
	symlinkSync(at("in"), at("in/loop"));
	files = new HostFiles(hostPaths, { read: [at("in")], write: [at("out")] }, [at("in/kept"), at("in/held.sqlite")], new Set([at("own")]));
});

describe("a path of the host that a caller states", () => {
	it("is the path it leads to, where a stated directory holds that place", () => {
		expect(judged(at("in/a.txt"), "read")).toBe(at("in/a.txt"));
		expect(judged(at("in/deep/../a.txt"), "read")).toBe(at("in/a.txt"));
		expect(judged(at("beside/to-a.txt"), "read"), "a link's own place doesn't matter").toBe(at("in/a.txt"));
		expect(judged(at("in/absent.txt"), "read"), "a file it doesn't hold is the step's to refuse").toBe(at("in/absent.txt"));
		expect(judged(at("out/new/shot.png"), "write")).toBe(at("out/new/shot.png"));
	});

	it("is refused in the same words wherever it leads that a step may not open", () => {
		const refused = [
			"beside/c.txt",
			"in/../beside/c.txt",
			"in/link/c.txt",
			"in/c.txt",
			"in/broken",
			"in/kept/key",
			"in/kept",
			"in/.env",
			"in/.ENV.local",
			"in/.git/config",
			"in/.GIT/config",
			"in/held.sqlite",
			"in/held.sqlite-wal",
			"in/held.sqlite-shm",
			"in/held.sqlite-journal",
			"in/a.txt/under-a-file",
			`in/${"long".repeat(100)}`,
			"in/a.txt\0",
			"beside/absent.txt",
			"beside/c.txt/under-a-file",
			`beside/${"long".repeat(100)}`,
			"out/a.txt",
		];
		for (const path of refused) expect(judged(at(path), "read"), path).toEqual(fieldRefusal(NAME, unreachedPathRefusal("read", at(path))));
	});

	it("is one file, so a directory is refused, whatever it holds", () => {
		for (const path of ["in", "in/deep"]) expect(judged(at(path), "read"), path).toEqual(fieldRefusal(NAME, directoryRefusal(at(path))));
		expect(files.judgedTree(["read"], NAME, at("in/deep")), "a step that takes a directory's entries one by one").toBe(at("in/deep"));
		expect(files.judgedTree(["read"], NAME, at("in/kept"))).toEqual(fieldRefusal(NAME, unreachedPathRefusal("read", at("in/kept"))));
	});

	it("is judged only where each path the configuration states leads to a place, so none is left out unseen", () => {
		const broken = at("in/broken");
		expect(() => new HostFiles(hostPaths, { read: [at("in")], write: [] }, [broken], new Set())).toThrow(unlocatedPathRefusal(broken));
		expect(() => new HostFiles(hostPaths, { read: [broken], write: [] }, [], new Set())).toThrow(unlocatedPathRefusal(broken));
	});

	it("is judged for each use a step makes of it, so a file to read isn't one to write", () => {
		expect(judged(at("in/a.txt"), "write")).toEqual(fieldRefusal(NAME, unreachedPathRefusal("write", at("in/a.txt"))));
		expect(judged(at("in/a.txt"), "read", "write")).toEqual(fieldRefusal(NAME, unreachedPathRefusal("write", at("in/a.txt"))));
		expect(() => judged(at("in/a.txt"))).toThrow(unstatedUseRefusal(NAME));
	});

	it("is judged by the directory a package's export names, where the configuration states one so", () => {
		const stated = new HostFiles({ ...hostPaths, packageLocation: () => at("in") }, { read: ["@haibun/example/in"], write: [] }, [], new Set());
		expect(stated.judged(["read"], NAME, at("in/deep/b.txt"))).toBe(at("in/deep/b.txt"));
	});

	it("reaches nothing where the configuration states no directory", () => {
		const closed = new HostFiles(hostPaths, { read: [], write: [] }, [], new Set());
		for (const use of FILE_USE_NAMES) expect(closed.judged([use], NAME, at("in/a.txt")), use).toEqual(fieldRefusal(NAME, unreachedPathRefusal(use, at("in/a.txt"))));
	});

	it("isn't in the directory of the process's temporary files, unless the configuration states that directory or one below it", () => {
		const reading = (dir: string) => new HostFiles({ ...hostPaths, temporary: () => at("in/whole") }, { read: [at(dir)], write: [] }, [], new Set());
		const temporary = at("in/whole/deep/d.txt");
		expect(reading("in").judged(["read"], NAME, temporary)).toEqual(fieldRefusal(NAME, unreachedPathRefusal("read", temporary)));
		expect(reading("in").judged(["read"], NAME, at("in/a.txt"))).toBe(at("in/a.txt"));
		for (const stated of ["in/whole", "in/whole/deep"]) expect(reading(stated).judged(["read"], NAME, temporary), stated).toBe(temporary);
	});

	it("isn't what the instance writes for itself below the directory of its captures", () => {
		const world = getDefaultWorld();
		world.options = { ...world.options, READ_DIRECTORIES: ["capture"], WRITE_DIRECTORIES: ["capture"] };
		for (const path of [resolve(artifactRootOf(world.options), "act/f1/image/a.png"), resolve("capture/.said/a.wav")])
			for (const use of FILE_USE_NAMES) expect(hostFilesOf(world).judged([use], NAME, path), `${use} ${path}`).toEqual(fieldRefusal(NAME, unreachedPathRefusal(use, path)));
		expect(hostFilesOf(world).judged(["read"], NAME, "capture/report.html"), "a file a step wrote there").toBe("capture/report.html");
	});

	it("isn't the store of a checkout's records, or what SQLite keeps beside it, whether or not the checkout holds the instance's sources", () => {
		const open = new HostFiles(hostPaths, { read: [at("in")], write: [at("in")] }, [], new Set());
		for (const end of ["", "-wal", "-shm", "-journal"]) {
			const store = at(`in/checkout/${RECORDS_STORE_FILE}${end}`);
			for (const use of FILE_USE_NAMES) expect(open.judged([use], NAME, store), `${use} ${store}`).toEqual(fieldRefusal(NAME, unreachedPathRefusal(use, store)));
		}
	});

	it("isn't below the root folder of state, which holds each folder an option derives from it", () => {
		const world = getDefaultWorld();
		world.options = { ...world.options, READ_DIRECTORIES: ["capture"], WRITE_DIRECTORIES: ["capture"], STATE_DIRECTORY: "capture/state" };
		const key = resolve("capture/state/keys/instance.jwks");
		for (const use of FILE_USE_NAMES) expect(hostFilesOf(world).judged([use], NAME, key), use).toEqual(fieldRefusal(NAME, unreachedPathRefusal(use, key)));
	});

	it("is stated from the directory the process runs in where it is below it", () => {
		const here = new HostFiles(hostPaths, { read: [resolve()], write: [] }, [], new Set());
		expect(here.judged(["read"], NAME, resolve("package.json"))).toBe(relative(resolve(), resolve("package.json")));
	});
});

describe("a git repository a step reads", () => {
	it("is the top of one that holds the instance's own sources, or of one in a directory a step may read, which each path in it names", () => {
		for (const path of ["own", "own/src"]) expect(files.repository(NAME, at(path)), path).toBe(at("own"));
		for (const path of ["in", "in/deep"]) expect(files.repository(NAME, at(path)), path).toBe(at("in"));
		for (const path of ["beside", "in/kept"]) expect(files.repository(NAME, at(path)), path).toEqual(fieldRefusal(NAME, unreachedPathRefusal("read", at(path))));
	});

	it("isn't one above the directory the configuration states", () => {
		const below = new HostFiles(hostPaths, { read: [at("in/deep")], write: [] }, [], new Set());
		expect(below.repository(NAME, at("in/deep"))).toEqual(fieldRefusal(NAME, unheldRepositoryRefusal(at("in/deep"))));
	});
});

describe("the entries of a directory a step may read", () => {
	it("are those it may open, each by the path it leads to, and a link leads to an entry below the directory or to nothing", () => {
		expect(files.entries(at("in"))?.sort()).toEqual([at("in/a.txt"), at("in/deep"), at("in/whole")]);
		expect(files.entries(at("in/a.txt")), "a file has none").toBeUndefined();
		expect(files.within(at("in"))("deep/b.txt")).toBe(at("in/deep/b.txt"));
		for (const name of ["..", "../beside/c.txt", "link/c.txt", "loop", "kept/key", ".env"]) expect(files.within(at("in"))(name), name).toBeUndefined();
	});

	it("are found through a link to the directory, and stay those of the directory it led to first", () => {
		const entry = files.within(at("in/loop"));
		expect(entry("a.txt")).toBe(at("in/a.txt"));
		rmSync(at("in/loop"));
		symlinkSync(at("beside"), at("in/loop"));
		expect(entry("c.txt")).toBeUndefined();
	});
});

describe("a directory a program reads for itself", () => {
	it("is whole where a step may read every entry below it", () => {
		expect(files.isWhole(at("in/whole"))).toBe(true);
		expect(files.isWhole(at("in")), "it holds a file the instance keeps").toBe(false);
		symlinkSync(at("beside/c.txt"), at("in/whole/deep/out.txt"));
		expect(files.isWhole(at("in/whole")), "a link in it leads out of it").toBe(false);
	});
});

describe("a file the instance alone reads", () => {
	it("has a path only outside every stated directory, so no step opens it", () => {
		expect(files.apart(at("beside/key"))).toBe(at("beside/key"));
		for (const path of ["in/key", "in/kept/key", "out/key", "beside/../in/key"]) expect(files.apart(at(path)), path).toBeUndefined();
	});
});

describe("a path of the host, as a step's argument", () => {
	it("is the path it leads to in a directory the configuration states for what the step requires of it, or the refusal of another, in each domain of such a path", async () => {
		const world = getTestWorldWithOptions({ options: reachingFiles({ read: [at("in")] }), moduleOptions: {} });
		const received = async (domain: string, path: string, requires: TAction) => {
			const step = { description: TEST_STEP, alsoRequires: [requires], action: () => OK };
			const action = { actionName: "test", stepperName: "test", step, stepValuesMap: { [NAME]: { term: at(path), domain, origin: Origin.quoted } } };
			const read = await new StepArguments(world, { source: { path: "test" }, in: "", seqPath: [0], action, statements: new Map() }).read();
			return "refused" in read ? read.refused : read.args[NAME];
		};
		for (const domain of HOST_PATH_DOMAINS) {
			expect(await received(domain, "beside/to-a.txt", READ_FILES_ACTION), domain).toBe(at(domain === DOMAIN_REPOSITORY ? "in" : "in/a.txt"));
			expect(await received(domain, "beside/c.txt", READ_FILES_ACTION), domain).toContain(unreachedPathRefusal("read", at("beside/c.txt")));
		}
		expect(await received(DOMAIN_FILE_PATH, "in/a.txt", WRITE_FILES_ACTION)).toContain(unreachedPathRefusal("write", at("in/a.txt")));
	});
});
