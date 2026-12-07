/**
 * The state of the directories a config's steppers keep outside the repository's tracked files, such as a browser's profile. Each
 * directory is a source with a digest over its regular files, so a run's record states the directory as it left it and a later run reads
 * whether it holds that state.
 */
import nodeFS from "node:fs";
import path from "node:path";
import { sha256 } from "@haibun/core/lib/domains/digest.js";
import type { TExternal } from "@haibun/core/lib/actuality/domains/feature-trace.js";

/** A directory a config's steppers keep, by the key its source has in a record and the absolute directory that key stands for. */
export type TExternalDirectory = { key: string; directory: string };

// X-DECISION: a file's identity is its path, size and modification time, not its content, since a browser's profile holds hundreds of
// megabytes that its own run changes constantly and a content digest of it reads each byte at every launch. A file that is rewritten
// to the same size within the clock's resolution is read as unchanged.
/** The digest of the regular files under `directory`, by each file's path from it, size and modification time. A directory that doesn't
 *  exist has the digest of an empty one. */
function directoryDigest(directory: string): string {
	const lines: string[] = [];
	const walk = (dir: string): void => {
		if (!nodeFS.existsSync(dir)) return;
		for (const entry of nodeFS.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
			const at = path.join(dir, entry.name);
			if (entry.isDirectory()) walk(at);
			else if (entry.isFile()) {
				const { size, mtimeMs } = nodeFS.statSync(at);
				lines.push(`${path.relative(directory, at)}\0${size}\0${mtimeMs}`);
			}
		}
	};
	walk(directory);
	return sha256(lines.join("\n"));
}

/** The digest of each of `directories`, by its key. */
export const externalState = (directories: readonly TExternalDirectory[]): TExternal =>
	Object.fromEntries(directories.map(({ key, directory }) => [key, directoryDigest(directory)]));
