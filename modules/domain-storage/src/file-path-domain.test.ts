import { resolve } from "node:path";
import { Readable } from "node:stream";
import { describe, expect, it } from "vitest";
import { AStorage, noFileRefusal } from "./domains/storage.js";
import type { TStorageFiles } from "./ports.js";
import { ACCESS_BROADEST_FIRST } from "@haibun/core/lib/domains/access-levels.js";
import { requiredAction } from "@haibun/core/lib/domains/actions.js";
import { callerAt, mayRun, readerAt, runInCall } from "@haibun/core/lib/domains/capability-context.js";
import { lacksActionSaid } from "@haibun/core/lib/domains/refusal.js";
import type { TStepperStep } from "@haibun/core/lib/steps/domains/stepper.js";
import { READ_FILES_ACTION, STORAGE_FILES, storageMissingRefusal } from "@haibun/core/lib/domains/storage-port.js";
import { getCoreDomains } from "@haibun/core/lib/pipelines/core-domains.js";
import type { TRegisteredDomain, TSourceProperty } from "@haibun/core/lib/domains/resources.js";
import type { TWorld } from "@haibun/core/lib/actuality/domains/world.js";
import { getTestWorldWithOptions, reachingFiles } from "@haibun/core/lib/test/lib.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";
import { unreachedPathRefusal } from "@haibun/core/lib/steps/pipelines/host-files.js";
import { VERDICT, verdictOf } from "@haibun/core/lib/domains/protocol.js";

/** The files port over one in-memory file. */
function filesWith(content: string, at = "a.md"): TStorageFiles {
	const file = { name: at, isDirectory: false, isFile: true, created: 0, size: new TextEncoder().encode(content).length };
	return {
		readFile: (path) => (path === at ? content : "") as unknown as ReturnType<TStorageFiles["readFile"]>,
		readBytes: () => Readable.from([Buffer.from(content)]),
		lstatToIFile: async () => file,
		exists: (path) => path === at,
		isFile: (path) => path === at,
		rm: () => undefined,
		rmEmptyDirectory: () => false,
		readdir: async () => [],
		writeFileBuffer: () => undefined,
		writePrivateFile: () => undefined,
		requirePrivate: () => undefined,
		mkdir: () => undefined,
		mkdirp: () => undefined,
		realpath: (p) => p,
	};
}

/** A world whose runtime holds the storage's files, as the storage publishes them at each feature's start. */
async function worldWithStorage(content: string): Promise<TWorld> {
	const world = getTestWorldWithOptions({ options: reachingFiles({ read: [resolve()] }), moduleOptions: {} });
	world.runtime.steppers = [];
	const stepper = new (class extends AStorage {})(filesWith(content));
	await stepper.setWorld(world, []);
	await stepper.cycles.startFeature?.({ resolvedFeature: undefined as never, index: 0 });
	return world;
}

function filePathProperties(world: TWorld): Record<string, TSourceProperty> {
	const domain = getCoreDomains(world)["file-path"] as TRegisteredDomain;
	return domain.properties as Record<string, TSourceProperty>;
}

function property(properties: Record<string, TSourceProperty>, name: string): TSourceProperty {
	const found = properties[name];
	if (found === undefined) throw new Error(`missing property ${name}`);
	return found;
}

describe("the FilePath domain's readable properties", () => {
	it("reads a file's text, its size, its presence, and its type through the loaded storage", async () => {
		const world = await worldWithStorage("hello α");
		const properties = filePathProperties(world);
		await expect(property(properties, "text").read("a.md", world)).resolves.toBe("hello α");
		await expect(property(properties, "size").read("a.md", world)).resolves.toBe(8);
		await expect(property(properties, "exists").read("a.md", world)).resolves.toBe(true);
		await expect(property(properties, "mediaType").read("a.md", world)).resolves.toBe("text/markdown");
	});

	it("checks is, contains and exists at the file, counting its bytes without carrying them", async () => {
		const world = await worldWithStorage("hello α");
		const evaluate = property(filePathProperties(world), "text").evaluate as NonNullable<TSourceProperty["evaluate"]>;
		expect(await evaluate("a.md", "eq", "hello α", world)).toEqual({ matches: true, byteLength: 8 });
		expect(await evaluate("a.md", "contains", "llo", world)).toMatchObject({ matches: true });
		expect(await evaluate("a.md", "exists", undefined, world)).toMatchObject({ matches: true });
	});

	it("compiles a pattern through the matches evaluator, counting the bytes without carrying them", async () => {
		const world = await worldWithStorage("hello");
		const evaluate = property(filePathProperties(world), "text").evaluate as NonNullable<TSourceProperty["evaluate"]>;
		expect(await evaluate("a.md", "matches", "h*", world)).toMatchObject({ matches: true, byteLength: 5 });
	});

	it("refuses each read of a file outside the directories a step may read, and of one the instance keeps, in the words a step's argument is refused in", async () => {
		const world = await worldWithStorage("hello");
		for (const [name, { read }] of Object.entries(filePathProperties(world)).filter(([name]) => name !== "mediaType"))
			for (const path of ["../beside/a.md", ".env"]) await expect((async () => read(path, world))(), `${name} of ${path}`).rejects.toThrow(unreachedPathRefusal("read", path));
	});

	it("refuses a property read before any storage loaded, naming what to run", () => {
		const bare = { runtime: {}, domains: {}, resolveOrigin } as unknown as TWorld;
		expect(() => property(filePathProperties(bare), "text").read("a.md", bare)).toThrow(storageMissingRefusal("a.md"));
	});

	it("refuses each read of the host's files to a caller that holds only reads of records, and allows it to one that holds the files' read", async () => {
		const world = await worldWithStorage("hello");
		const properties = filePathProperties(world);
		const stepper = new (class extends AStorage {})(filesWith("hello"));
		for (const name of ["text", "size", "exists"]) {
			const read = () => property(properties, name).read("a.md", world);
			for (const level of ACCESS_BROADEST_FIRST)
				await expect(
					runInCall(readerAt(level), async () => read()),
					`${name} at ${level}`,
				).rejects.toThrow(lacksActionSaid(READ_FILES_ACTION));
			await expect(runInCall(callerAt({ held: [READ_FILES_ACTION], principal: undefined }), async () => read())).resolves.toBeDefined();
		}
		for (const name of ["readFile", "listFiles", "isTheSame"] as const) {
			const step: TStepperStep = stepper.steps[name];
			const called = { capability: requiredAction("StorageFS", name, step) };
			for (const level of ACCESS_BROADEST_FIRST) expect(mayRun(readerAt(level), called), `${name} at ${level}`).toBe(READ_FILES_ACTION);
		}
	});

	it("publishes its files on the runtime as each feature starts", async () => {
		const world = { runtime: {}, domains: {}, resolveOrigin } as unknown as TWorld;
		const files = filesWith("x");
		const stepper = new (class extends AStorage {})(files);
		await stepper.setWorld(world, []);
		await stepper.cycles.startFeature?.({ resolvedFeature: undefined as never, index: 0 });
		expect(world.runtime[STORAGE_FILES]).toBe(files);
	});
});

describe("a check that the file system holds a path", () => {
	it("passes where it holds the path, and is unknown and untested, naming the path, where it doesn't", async () => {
		const stepper = new (class extends AStorage {})(filesWith("x"));
		const { action } = stepper.steps.fileIsHeld;
		expect(await action({ where: "a.md" }, undefined as never)).toMatchObject({ ok: true });
		const missing = await action({ where: "t/specs/missing.pdf" }, undefined as never);
		expect({ verdict: verdictOf(missing), ...missing }).toMatchObject({ ok: false, verdict: VERDICT.unknown, untested: true, errorMessage: noFileRefusal("t/specs/missing.pdf") });
	});
});
