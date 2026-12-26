/** The entries of the host's file system, by which a path is judged. */
import nodeFS, { lstatSync, readdirSync, realpathSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { checkoutsOf } from "./source-files.js";
import { packageLocation } from "./workspace-lib.js";
import type { THostPaths } from "../domains/confine-path.js";

export const hostPaths: THostPaths = {
	holds: (path) => lstatSync(path, { throwIfNoEntry: false }) !== undefined,
	realPath: (path) => realpathSync.native(path),
	isDirectory: (path) => statSync(path, { throwIfNoEntry: false })?.isDirectory() === true,
	entries: (dir) => readdirSync(dir),
	packageLocation: (name) => packageLocation(name, process.cwd(), nodeFS),
	temporary: tmpdir,
	checkouts: checkoutsOf,
};
