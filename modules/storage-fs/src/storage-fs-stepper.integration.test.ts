import { describe, it, expect, afterAll } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

import { getDefaultWorld } from "@haibun/core/lib/test/lib.js";
import StorageFS from "./storage-fs-stepper.js";
import { linkedArtifactRefusal } from "@haibun/domain-storage/domains/storage.js";
import { describeStorage } from "@haibun/domain-storage/test/storage-conformance.js";

// What this storage shares with every other is the specification below; what is here is its own: where an artifact
// lands on a filesystem. The capture key is the WORLD's own tag.key (getCaptureLocation reads loc.tag.key), so assert
// against that, never a separately-imported Timer.key, which is a different value when the module loads twice under
// vitest (its own static startTime), the source of the historic flake.

const scratch = mkdtempSync(join(tmpdir(), "haibun-storage-fs-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));
describeStorage("the filesystem", () => new StorageFS(), scratch);

describe("a private file on the filesystem", () => {
	it("is readable and writable by its owner alone, in a directory only its owner enters", () => {
		const file = join(scratch, "private", "a.key");
		new StorageFS().writePrivateFile(file, "kept");
		expect(statSync(file).mode & 0o777, "the file").toBe(0o600);
		expect(statSync(join(scratch, "private")).mode & 0o777, "the directory it made").toBe(0o700);
	});
});

describe("an artifact's file reached through a link on the filesystem", () => {
	it("is refused wherever the link leads, and stays", async () => {
		const storageFS = new StorageFS();
		storageFS.world = getDefaultWorld();
		const held = await storageFS.saveArtifact("held.png", Buffer.from("another artifact"), "image");
		const elsewhere = join(scratch, "elsewhere");
		mkdirSync(elsewhere, { recursive: true });
		writeFileSync(join(elsewhere, "held.png"), "not an artifact");
		const link = resolve(held.absolutePath, "../../linked");
		for (const directory of [elsewhere, dirname(held.absolutePath)]) {
			symlinkSync(directory, link);
			try {
				const refusal = linkedArtifactRefusal(join(link, "held.png"), realpathSync(join(directory, "held.png")));
				const path = held.path.replace("/image/", "/linked/");
				expect(storageFS.removeArtifactFile(path), directory).toEqual({ refused: refusal });
				expect(() => storageFS.readArtifact(path), directory).toThrow(refusal);
				expect(existsSync(join(directory, "held.png")), directory).toBe(true);
			} finally {
				unlinkSync(link);
			}
		}
		storageFS.rm(held.absolutePath);
	});
});
