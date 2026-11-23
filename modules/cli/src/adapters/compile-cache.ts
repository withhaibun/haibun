/** V8's compile cache for this process, in a directory the user alone reads and writes, which this adapter creates where it is absent. */
import { mkdirSync } from "node:fs";
import { enableCompileCache } from "node:module";
import { COMPILE_CACHE_MODE } from "../domains/compile-cache.js";

/** Creates `dir` with the cache's mode where it is absent, and enables the compile cache in it. */
export function enableCompileCacheIn(dir: string): void {
	mkdirSync(dir, { recursive: true, mode: COMPILE_CACHE_MODE });
	enableCompileCache(dir);
}
