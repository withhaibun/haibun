import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, it, onTestFinished } from "vitest";
import { updatesIn } from "./update-files.js";

it("loads the updates of each file in the order the files are named, and refuses a file that states none", async () => {
	const directory = mkdtempSync(join(tmpdir(), "haibun-update-files-"));
	onTestFinished(() => rmSync(directory, { recursive: true, force: true }));
	const file = (name: string, source: string): string => {
		writeFileSync(join(directory, name), source);
		return pathToFileURL(join(directory, name)).href;
	};
	const stating = (outcome: string) => `export const updates = [{ outcome: "${outcome}", from: {}, next: (record) => record }];`;
	const urls = [file("second.mjs", stating("second")), file("first.mjs", stating("first"))];
	expect((await updatesIn(urls)).map(({ outcome }) => outcome)).toEqual(["second", "first"]);
	await expect(updatesIn([file("none.mjs", "export const other = 1;")])).rejects.toThrow("updates");
});
