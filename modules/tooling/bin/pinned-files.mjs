/**
 * Downloads files that are too large for git or npm, each by the size and the SHA-256 its repository states. An installation or a build calls
 * this: an instance fetches none of its own files, so it reads a file this wrote and refuses where one isn't there.
 */
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

/** The longest a download of one file takes, which a slow link reaches for a file of 300 MB. */
const DOWNLOAD_TIMEOUT_MS = 15 * 60 * 1000;
const megabytes = (bytes) => (bytes / 1024 / 1024).toFixed(1);

/** The refusal of a download that exceeds the size its file is listed with. */
export const longerThanStated = ({ url, path, bytes }) => `${url} sent more than the ${bytes} bytes expected for ${path}`;
/** The refusal of a download whose content isn't the one its file is listed with. */
export const contentDiffers = ({ url, path, sha256 }, digest) =>
	`the file downloaded from ${url} has the SHA-256 ${digest}, but ${sha256} is expected for ${path}. The upstream file has changed: check it, then update the digest it is listed with.`;

/** The SHA-256 of a file on disk, or undefined where it doesn't exist. */
async function digestOf(path) {
	const hash = createHash("sha256");
	try {
		for await (const chunk of createReadStream(path)) hash.update(chunk);
	} catch (error) {
		if (error.code === "ENOENT") return undefined;
		throw error;
	}
	return hash.digest("hex");
}

/** Downloads each of `files` to its path below `dir`, and skips one whose content there is the content it states, so a second run is fast. A
 *  download stops where it exceeds its stated size, and a file is kept only where its digest is the one stated. */
export async function fetchPinned(dir, files) {
	for (const file of files) await download(join(dir, file.path), file);
}

async function download(dest, file) {
	const { url, bytes, sha256 } = file;
	if ((await digestOf(dest)) === sha256) {
		console.log(`  skip ${dest} (already present and verified)`);
		return;
	}
	await mkdir(dirname(dest), { recursive: true });
	const res = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
	if (!res.ok) throw new Error(`fetching ${url} failed: ${res.status} ${res.statusText}`);
	if (!res.body) throw new Error(`the response from ${url} has no body`);
	const incoming = `${dest}.incoming`;
	const hash = createHash("sha256");
	let received = 0;
	const counted = new Transform({
		transform(chunk, _encoding, done) {
			received += chunk.length;
			if (received > bytes) return done(new Error(longerThanStated(file)));
			hash.update(chunk);
			process.stdout.write(`\r  ${dest} ${megabytes(received)} / ${megabytes(bytes)} MB`);
			done(null, chunk);
		},
	});
	try {
		await pipeline(Readable.fromWeb(res.body), counted, createWriteStream(incoming));
		process.stdout.write("\n");
		const digest = hash.digest("hex");
		if (digest !== sha256) throw new Error(contentDiffers(file, digest));
		await rename(incoming, dest);
	} catch (error) {
		await rm(incoming, { force: true });
		throw error;
	}
}
