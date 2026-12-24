/**
 * This specification runs against every storage. A stepper writes an artifact, reads a file and lists a directory through
 * `AStorage`. The stepper doesn't depend on which storage implements `AStorage`. Actuality uses StorageFS, and many tests
 * use StorageMem. A behaviour that differs between them lets a test pass in memory while the same code fails on the
 * filesystem. The tests of both storages run these cases, so a difference in a checked behaviour fails at least one of
 * the two tests.
 *
 * `@haibun/domain-storage` declares `AStorage` and exports this specification. A test of any implementation calls
 * `describeStorage` with its own factory and a writable directory.
 */
import { describe, it, expect } from "vitest";
import { CAPTURE, DEFAULT_DEST } from "@haibun/core/lib/domains/protocol.js";
import { getDefaultWorld, getTestWorldWithOptions, TEST_BASE_OPTIONS } from "@haibun/core/lib/test/lib.js";
import { dirname, relative, resolve } from "path";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { artifactOutsideRefusal, notAnArtifactPathRefusal, type AStorage } from "../domains/storage.js";
import { saveStepArtifact } from "../pipelines/step-artifact.js";
import { OBSCURED_VALUE } from "@haibun/core/lib/steps/domains/secrets.js";

/**
 * Runs the specification against one storage. Each case calls `make` once and uses the storage it returns. The directory
 * and file cases create their paths under `root`. The test of StorageFS passes a temporary directory as `root`, and the
 * test of StorageMem passes `/`. The `ensureCaptureLocation` case creates the capture location under the working
 * directory.
 */
export function describeStorage(name: string, make: () => AStorage, root: string): void {
	const at = (path: string): string => `${root.replace(/\/$/, "")}/${path}`;

	describe(`the storage (${name})`, () => {
		it("returns the capture location for a world's tag and returns the same location on a second call", async () => {
			const storage = make();
			const world = getDefaultWorld();
			const asked = world;
			expect(await storage.getCaptureLocation(asked, "test")).toEqual(`./${CAPTURE}/default/${world.tag.key}/featn-0/test`);
			expect(await storage.getCaptureLocation(asked, "test")).toEqual(await storage.getCaptureLocation(asked, "test"));
		});

		it("returns the capture location under the destination in a world's options", async () => {
			const world = getTestWorldWithOptions();
			expect(await make().getCaptureLocation(world, "test")).toEqual(`./${CAPTURE}/${DEFAULT_DEST}/${world.tag.key}/featn-0/test`);
		});

		it("creates the capture location through ensureCaptureLocation and returns that location", async () => {
			const storage = make();
			const world = getDefaultWorld();
			const location = await storage.getCaptureLocation(world, "test");
			const ensured = await storage.ensureCaptureLocation(world, "test");
			expect(ensured, "ensureCaptureLocation returns the location getCaptureLocation returns").toEqual(location);
			expect(storage.exists(location)).toBe(true);
		});

		it("creates a directory and a nested directory with its parents and reports that each exists", () => {
			const storage = make();
			expect(storage.exists(at("made")), "the directory doesn't exist before mkdir creates it").toBe(false);
			storage.mkdir(at("made"));
			expect(storage.exists(at("made"))).toBe(true);
			storage.mkdirp(at("made/under/here"));
			expect(storage.exists(at("made/under/here"))).toBe(true);
		});

		it("writes a file and reads its contents", () => {
			const storage = make();
			storage.mkdirp(at("written"));
			storage.writeFileBuffer(at("written/one.txt"), Buffer.from("what was written"));
			expect(storage.readFile(at("written/one.txt"), "utf-8")).toEqual("what was written");
		});

		it("writes a private file in a new directory and refuses to replace an existing file", () => {
			const storage = make();
			storage.writePrivateFile(at("kept/under/here/a.key"), "what is kept");
			expect(storage.readFile(at("kept/under/here/a.key"), "utf-8")).toEqual("what is kept");
			expect(() => storage.writePrivateFile(at("kept/under/here/a.key"), "another"), "writePrivateFile doesn't replace an existing file").toThrow();
			expect(storage.readFile(at("kept/under/here/a.key"), "utf-8")).toEqual("what is kept");
		});

		it("lists the files a directory holds and states the whole text of a file, and refuses a text that differs", async () => {
			const storage = make();
			storage.mkdirp(at("counted"));
			storage.writeFileBuffer(at("counted/one.txt"), Buffer.from("the whole text"));
			expect(await storage.steps.listFiles.action({ where: at("counted") })).toEqual({ ok: true, products: { files: [{ name: "one.txt" }], total: 1, saturated: false } });
			expect(await storage.steps.readFile.action({ where: at("counted/one.txt") })).toEqual({ ok: true, products: { contents: "the whole text" } });
		});

		it("lists what a directory holds", async () => {
			const storage = make();
			storage.mkdirp(at("listed/within"));
			expect(await storage.readdir(at("listed"))).toEqual(["within"]);
		});

		it("reports whether a path is a directory or a file through lstatToIFile and readdirStat", async () => {
			const storage = make();
			storage.mkdirp(at("walked/within"));
			storage.writeFileBuffer(at("walked/one.txt"), Buffer.from("a file"));
			const directory = await storage.lstatToIFile(at("walked/within"));
			expect(directory.isDirectory).toBe(true);
			const listed = await storage.readdirStat(at("walked"));
			expect(listed.find((f) => f.name.endsWith("within"))?.isDirectory, "readdirStat reports the directory").toBe(true);
			expect(listed.find((f) => f.name.endsWith("one.txt"))?.isFile, "readdirStat reports the file").toBe(true);
		});

		it("reads and removes the file an artifact path names, and finds a file already gone", async () => {
			const storage = withWorld(make());
			const { absolutePath, path } = await storage.saveArtifact("a file 100%.png", Buffer.from("an artifact"), "image");
			expect(path, "the path is part of a web address as it is").toBe(`${storage.getWorld().tag.key}/featn-0/image/a%20file%20100%25.png`);
			const held = await storage.heldArtifact(path);
			expect([held?.size, await textOf(held?.bytes()), await textOf(held?.bytes({ start: 3, end: 5 })), await textOf(held?.bytes({ start: 10, end: 10 }))]).toEqual([
				"an artifact".length,
				"an artifact",
				"art",
				"t",
			]);
			const unread = held?.bytes();
			expect(storage.removeArtifactFile(path)).toEqual({ removed: absolutePath });
			expect(storage.exists(absolutePath)).toBe(false);
			await expect(textOf(unread), "the file is opened where its first bytes are read").rejects.toMatchObject({ code: "ENOENT" });
			expect(await storage.heldArtifact(path)).toBeUndefined();
			expect(storage.removeArtifactFile(path), "a file already gone isn't an error").toEqual({ gone: absolutePath });
		});

		it("keeps the file of each step that saves one name, and removes the directory a removed file leaves empty", async () => {
			const storage = withWorld(make());
			const saving = (step: number, contents: string, filename = "same.txt") =>
				saveStepArtifact(storage.getWorld(), storage, [0, 1, 1, step], { artifactType: "file", filename, contents, mimetype: MEDIA_TYPE.plain });
			const [first, second] = [await saving(1, "first"), await saving(2, "second")];
			expect(await Promise.all([first, second].map(async ({ path }) => await textOf((await storage.heldArtifact(path))?.bytes())))).toEqual(["first", "second"]);
			expect(first.path, "a reader sees the name").toMatch(/\/0\.1\.1\.1\/same\.txt$/);
			await expect(saving(3, "third", "../0.1.1.1/same.txt"), "a name doesn't lead to another step's file").rejects.toThrow();
			const removal = storage.removeArtifactFile(first.path);
			expect("removed" in removal && storage.exists(dirname(removal.removed))).toBe(false);
			expect(await textOf((await storage.heldArtifact(second.path))?.bytes())).toBe("second");
		});

		it("saves an artifact while the removal of its directory's last one is made, at whichever turn of the save it comes", async () => {
			const storage = withWorld(make());
			for (let turns = 0; turns < 10; turns++) {
				const earlier = await storage.saveArtifact("earlier.txt", "earlier", "shared");
				const saving = storage.saveArtifact("later.txt", "later", "shared");
				for (let turn = 0; turn < turns; turn++) await Promise.resolve();
				storage.removeArtifactFile(earlier.path);
				const later = await saving;
				expect(storage.readFile(later.absolutePath, "utf-8"), `removed after ${turns} turns`).toBe("later");
				storage.removeArtifactFile(later.path);
			}
		});

		it("saves an artifact in a recording's container under the working directory, which its container mounts, and removes it there", async () => {
			const storage = withWorld(make(), getTestWorldWithOptions({ options: { ...TEST_BASE_OPTIONS, HOST_PROJECT_DIR: "/home/person/project" }, moduleOptions: {} }));
			const { absolutePath, path } = await storage.saveArtifact("hosted.png", Buffer.from("an artifact"), "image");
			expect(absolutePath).toBe(resolve(CAPTURE, DEFAULT_DEST, storage.getWorld().tag.key, "featn-0", "image", "hosted.png"));
			expect(storage.removeArtifactFile(path)).toEqual({ removed: absolutePath });
		});

		it("saves a text artifact with each of actuality's secrets obscured, and a binary artifact as it is", async () => {
			const storage = withWorld(make());
			const secret = "s3cr3t-pass";
			storage.getWorld().options.envVariables = { NC_PASSWORD: secret };
			const page = await storage.saveArtifact("report.html", `<p>signed in with ${secret}</p>`);
			expect(storage.readFile(page.absolutePath, "utf-8")).toBe(`<p>signed in with ${OBSCURED_VALUE}</p>`);
			const image = await storage.saveArtifact("held.png", Buffer.from(secret), "image");
			expect(storage.readFile(image.absolutePath, "utf-8")).toBe(secret);
		});

		it("refuses to save an artifact under a name that addresses a file outside its directory, and leaves that file", async () => {
			const storage = withWorld(make());
			storage.writeFileBuffer(at("kept.txt"), Buffer.from("kept"));
			const dir = await storage.getCaptureLocation(storage.getWorld(), "file");
			for (const name of [resolve(at("kept.txt")), relative(resolve(dir), resolve(at("kept.txt")))])
				await expect(storage.saveArtifact(name, Buffer.from("replaced"), "file"), name).rejects.toThrow(artifactOutsideRefusal(name, dir));
			expect(storage.readFile(at("kept.txt"), "utf-8")).toBe("kept");
		});

		it("refuses a path that isn't the artifact path of a file, and leaves what it names", async () => {
			const storage = withWorld(make());
			storage.writeFileBuffer(at("outside.png"), Buffer.from("not an artifact"));
			const outside = resolve(at("outside.png"));
			const { absolutePath, path } = await storage.saveArtifact("held.png", Buffer.from("an artifact"), "image");
			const root = resolve(CAPTURE, storage.getWorld().options.DEST);
			const climbing = relative(root, outside);
			const respelled = [path.replace("/image/", "/image/../image/"), path.replace("/image/", "%2Fimage%2F"), `/${path}`, `${path}/`, `${path}%`];
			for (const text of [climbing, climbing.replaceAll("..", "%2E%2E"), outside, "", ...respelled]) {
				const refusal = notAnArtifactPathRefusal(text, root);
				expect(storage.removeArtifactFile(text), text).toEqual({ refused: refusal });
				await expect(storage.heldArtifact(text), text).rejects.toThrow(refusal);
			}
			expect([storage.exists(outside), storage.exists(absolutePath)]).toEqual([true, true]);
		});

		it("refuses the path of each directory that holds an artifact, and leaves the artifact", async () => {
			const storage = withWorld(make());
			const { absolutePath, path } = await storage.saveArtifact("held.png", Buffer.from("an artifact"), "image");
			const root = resolve(CAPTURE, storage.getWorld().options.DEST);
			for (let directory = dirname(path); directory !== "."; directory = dirname(directory)) {
				const refusal = notAnArtifactPathRefusal(directory, root);
				expect(storage.removeArtifactFile(directory), directory).toEqual({ refused: refusal });
				await expect(storage.heldArtifact(directory), directory).rejects.toThrow(refusal);
			}
			expect(storage.exists(absolutePath)).toBe(true);
		});

		it("reports which storage entries exist at their paths", () => {
			const storage = withWorld(make());
			storage.mkdirp(at("checked"));
			storage.writeFileBuffer(at("checked/photo.png"), Buffer.from("png data"));
			storage.writeFileBuffer(at("checked/notes.txt"), Buffer.from("text data"));
			expect(storage.exists(at("checked/missing.png"))).toBe(false);
			expect(storage.exists(at("checked/notes.txt"))).toBe(true);
			expect(storage.exists(at("checked/photo.png"))).toBe(true);
		});
	});
}

/** Returns the text of the bytes an artifact's read returns. */
const textOf = async (bytes: AsyncIterable<Uint8Array> | undefined): Promise<string | undefined> =>
	bytes === undefined ? undefined : Buffer.concat(await Array.fromAsync(bytes)).toString();

/** Returns `storage` with a world, whose options and tag locate the artifact directory. */
function withWorld(storage: AStorage, world = getDefaultWorld()): AStorage {
	storage.world = world;
	return storage;
}
