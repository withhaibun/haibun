/** The entries of the host's file system, by which a path is judged. */
import nodeFS, { existsSync, lstatSync, readdirSync, realpathSync } from "node:fs";
import { checkoutsOf } from "./source-files.js";
import { packageLocation } from "./workspace-lib.js";
import type { THostPaths } from "../domains/confine-path.js";

export const hostPaths: THostPaths = {
	holds: (path) => lstatSync(path, { throwIfNoEntry: false }) !== undefined,
	realPath: (path) => (existsSync(path) ? realpathSync.native(path) : undefined),
	entries: (dir) => readdirSync(dir),
	packageLocation: (name) => packageLocation(name, process.cwd(), nodeFS),
	checkouts: checkoutsOf,
};
