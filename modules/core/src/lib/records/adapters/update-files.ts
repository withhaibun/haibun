/** Moves the files that an update's records name, and loads the files that state a module's updates, which its stepper's concerns name. A file is loaded where a store needs an update, so no page and no start of a current store loads one. */
import { linkSync, mkdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import * as z from "zod";
import { confinePath } from "../../domains/confine-path.js";
import { octetsHash } from "../../domains/content-address.js";
import type { TMovedFiles, TStatedUpdate } from "../domains/record-updates.js";

/** What a file of updates exports: its updates, in the order they were made. */
const UpdateFileSchema = z.object({
	updates: z.array(z.custom<TStatedUpdate>((each) => typeof each === "object" && each !== null && "outcome" in each && (("from" in each && "next" in each) || "earlier" in each))),
});

/** Returns the files an instance keeps in the directory `dir`, as an update moves them. An instance without a directory keeps none. */
export function filesIn(dir: string | undefined): TMovedFiles {
	const at = (path: string) => (dir === undefined ? null : confinePath(dir, path));
	const holds = (path: string, digest: string) => statSync(path, { throwIfNoEntry: false })?.isFile() === true && octetsHash(readFileSync(path)) === digest;
	return {
		place: (from, to, digest) => {
			const [held, next] = [at(resolve(from)), at(to)];
			if (dir === undefined || held === null || next === null) return undefined;
			if (held === next || !holds(held, digest)) return [];
			if (!holds(next, digest)) {
				mkdirSync(dirname(next), { recursive: true });
				rmSync(next, { force: true });
				linkSync(held, next);
			}
			return [relative(dir, held)];
		},
		remove: (paths) => {
			for (const path of paths.map(at)) if (path !== null) rmSync(path, { force: true });
		},
	};
}

/** Returns the updates the files at `urls` state, in their order. */
export async function updatesIn(urls: readonly string[]): Promise<TStatedUpdate[]> {
	return (await Promise.all(urls.map(async (url) => UpdateFileSchema.parse(await import(url)).updates))).flat();
}
