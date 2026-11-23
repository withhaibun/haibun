/**
 * Where the CLI keeps V8's compiled code: a directory in the user's own cache directory, `XDG_CACHE_HOME` or `~/.cache`, which only the
 * user writes. Node's own choice, where a process doesn't name a directory, is in the shared temporary directory, which another user
 * could create first and fill, and compiled code read from it runs as this process.
 */
import { join } from "node:path";

/** The directory of the CLI's compile cache, by the cache directory `env` states, or else the `.cache` of `home`. */
export const compileCacheDir = (env: NodeJS.ProcessEnv, home: string): string => join(env.XDG_CACHE_HOME ?? join(home, ".cache"), "haibun", "node-compile-cache");
/** The mode of the cache's directories: read, written and entered by the user alone. */
export const COMPILE_CACHE_MODE = 0o700;
