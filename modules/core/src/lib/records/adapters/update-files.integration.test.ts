import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, it } from "vitest";
import { octetsHash } from "../../domains/content-address.js";
import { testTempDir } from "../../test/temp-dir.js";
import { filesIn, updatesIn } from "./update-files.js";

it("loads the updates of each file in the order the files are named, and refuses a file that states none", async () => {
	const directory = testTempDir("update-files-");
	const file = (name: string, source: string): string => {
		writeFileSync(join(directory, name), source);
		return pathToFileURL(join(directory, name)).href;
	};
	const stating = (outcome: string) => `export const updates = [{ outcome: "${outcome}", from: {}, next: (record) => record }];`;
	const urls = [file("second.mjs", stating("second")), file("first.mjs", stating("first"))];
	expect((await updatesIn(urls)).map(({ outcome }) => outcome)).toEqual(["second", "first"]);
	await expect(updatesIn([file("none.mjs", "export const other = 1;")])).rejects.toThrow("updates");
});

it("gives a file of the instance's directory its next path beside the one it has, where it is the content stated, and removes the paths it returned", () => {
	const [directory, elsewhere] = [testTempDir("kept-"), testTempDir("elsewhere-")];
	const [text, files] = ["a kept text", filesIn(directory)];
	const at = (dir: string, name: string) => {
		writeFileSync(join(dir, name), text);
		return relative(process.cwd(), join(dir, name));
	};
	const digest = octetsHash(Buffer.from(text));
	const [kept, next] = [at(directory, "1.txt"), join(directory, "files/kept")];
	for (const time of ["first", "again"]) {
		expect(files.place(kept, "files/kept", digest), time).toEqual(["1.txt"]);
		expect(
			[kept, next].map((path) => readFileSync(path, "utf8")),
			time,
		).toEqual([text, text]);
	}
	writeFileSync(at(directory, "files/kept.2"), "other words");
	expect([files.place(kept, "files/kept.2", digest), readFileSync(join(directory, "files/kept.2"), "utf8")], "in place of other content").toEqual([["1.txt"], text]);
	files.remove(["1.txt", "1.txt", relative(directory, at(elsewhere, "2.txt"))]);
	expect([kept, next, join(elsewhere, "2.txt")].map(existsSync), "a path outside the directory isn't removed").toEqual([false, true, true]);
	const [outside, other] = [join(elsewhere, "2.txt"), at(directory, "3.txt")];
	expect([files.place(outside, "files/2", digest), files.place(other, "../3.txt", digest), filesIn(undefined).place(other, "files/3", digest)]).toEqual([
		undefined,
		undefined,
		undefined,
	]);
	expect([files.place(other, "files/3", octetsHash(Buffer.from("other words"))), files.place(kept, "files/3", digest), files.place(next, "files/kept", digest)]).toEqual([
		[],
		[],
		[],
	]);
	expect([other, outside].map(existsSync)).toEqual([true, true]);
});
