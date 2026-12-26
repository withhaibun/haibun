/**
 * Whether a path is in a directory. A path's text decides where it leads until a link on it does, so a caller that opens what a path names compares the place it reaches
 * (`placeOf`), with every link followed.
 */
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

/** Returns the absolute path that `candidate` names from `root`, or null where it leads out of `root`. The root itself is in it. It reads the text alone. */
export function confinePath(root: string, candidate: string): string | null {
	const at = resolve(root, candidate);
	const below = relative(resolve(root), at);
	return below === ".." || below.startsWith(`..${sep}`) || isAbsolute(below) ? null : at;
}

/** Returns whether `path` is below the directory `dir`, both absolute. A directory isn't below itself. */
export const isBelow = (dir: string, path: string): boolean => path !== dir && confinePath(dir, path) !== null;

/** The host's entries as a path is judged by them. */
export type THostPaths = {
	/** Whether the host has an entry at `path`, a link that reaches nothing among them. */
	holds(path: string): boolean;
	/** The path that `path` reaches with every link on it followed. Throws where a link on it reaches nothing. */
	realPath(path: string): string;
	/** Whether the host has a directory at `path`. */
	isDirectory(path: string): boolean;
	/** The names of the entries of the directory `dir`. */
	entries(dir: string): string[];
	/** The place the export `name` of a package names, such as `@haibun/shu/waypoints`, found from the directory the process runs in. */
	packageLocation(name: string): string;
	/** The directory of the process's temporary files. */
	temporary(): string;
	/** The top directories of the git checkouts an instance's sources are in: the one the process runs in, and each that holds one of `modules`. */
	checkouts(modules: readonly string[]): ReadonlySet<string>;
};

/** Where a path leads: the path with every link on it followed, and whether the host has an entry there. */
export type TPlace = { real: string; held: boolean };

/** Returns where the absolute path `path` leads, or undefined where the host doesn't tell this process, as for a link that reaches nothing, a path below a file, a name too long or a
 *  place the process may not read. A path without an entry leads below the nearest entry above it, so a link out of a directory is followed whether or not its target holds the rest
 *  of the path. */
// C-DECISION: every error of the host is the one result, since an error that names its cause tells a caller what the host has outside the directories stated.
export function placeOf(host: Pick<THostPaths, "holds" | "realPath">, path: string): TPlace | undefined {
	try {
		let entry = path;
		while (!host.holds(entry)) entry = dirname(entry);
		const real = host.realPath(entry);
		return host.holds(real) ? { real: join(real, relative(entry, path)), held: entry === path } : undefined;
	} catch {
		return undefined;
	}
}
