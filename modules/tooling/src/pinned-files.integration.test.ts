/** A download of a file by its size and digest: what it keeps, what it skips and what it refuses. */
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, onTestFinished } from "vitest";
import { contentDiffers, fetchPinned, longerThanStated, type TPinnedFile } from "../bin/pinned-files.mjs";

const CONTENT = "the weights of a model";
let server: Server;
let url: string;
let asked = 0;
beforeAll(async () => {
	server = createServer((_request, response) => {
		asked++;
		response.end(CONTENT);
	});
	await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
	url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/weights`;
});
afterAll(() => new Promise((closed) => server.close(closed)));

const digestOf = (content: string) => createHash("sha256").update(content).digest("hex");
const pinned = (stated: { bytes?: number; content?: string } = {}): TPinnedFile => {
	const { bytes, content } = { bytes: CONTENT.length, content: CONTENT, ...stated };
	return { url, path: "model/weights", bytes, sha256: digestOf(content) };
};

/** An empty folder that is removed when the test that called this ends. */
const emptyFolder = (): string => {
	const dir = mkdtempSync(join(tmpdir(), "pinned-"));
	onTestFinished(() => rmSync(dir, { recursive: true }));
	return dir;
};

it("keeps a file whose content is the content stated, and doesn't fetch it again", async () => {
	const dir = emptyFolder();
	const before = asked;
	await fetchPinned(dir, [pinned()]);
	await fetchPinned(dir, [pinned()]);
	expect(readFileSync(join(dir, "model", "weights"), "utf8")).toBe(CONTENT);
	expect(asked - before).toBe(1);
});

it("keeps nothing of a file that is longer than stated or whose content differs", async () => {
	const dir = emptyFolder();
	const [longer, differs] = [pinned({ bytes: 3 }), pinned({ content: "other weights" })];
	await expect(fetchPinned(dir, [longer])).rejects.toThrow(longerThanStated(longer));
	await expect(fetchPinned(dir, [differs])).rejects.toThrow(contentDiffers(differs, digestOf(CONTENT)));
	expect(readdirSync(join(dir, "model"))).toEqual([]);
});
