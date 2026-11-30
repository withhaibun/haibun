/**
 * The permissions a run holds under Node's permission model (review C1): the files it reads and writes, and whether it starts child
 * processes and worker threads. A run's grants come from its config, which states its directory, the paths it clears and the paths
 * outside its directory it writes, so the config stays the one source of what a run touches.
 */
import path from "node:path";

/** What a run holds: the paths it reads, the paths it writes, and whether it starts child processes and worker threads and loads native
 *  addons. */
export type TGrants = { read: readonly string[]; write: readonly string[]; childProcess: boolean; worker: boolean; addons: boolean };

/** Node's flag that turns its permission model on, which a run under it states on its command line. */
export const PERMISSION_FLAG = "--permission";

/** The files a library reads for facts of its host, such as Playwright's checks of whether it runs under WSL or in a container, which a
 *  run reads and doesn't write. */
export const HOST_FACTS = [
	"/proc/sys/fs/binfmt_misc/WSLInterop",
	"/proc/version",
	"/proc/self/cgroup",
	"/run/WSL",
	"/etc/wsl.conf",
	"/etc/os-release",
	"/.dockerenv",
	"/run/.containerenv",
];

/** What a run's grants come from: its config's directory, the paths its config clears and writes outside that directory, by their
 *  paths from it, the directories every run reads (the code it loads) and the directories every run reads and writes (the temporary
 *  directory and the compile cache). */
export type TGrantSources = { configDir: string; clears: readonly string[]; writes: readonly string[]; codeRoots: readonly string[]; scratch: readonly string[] };

/** Returns the grants of a run. A run writes its config's directory, the paths it clears or writes and its scratch directories, and reads
 *  those and its code. It starts worker threads, in which the logic engine proves; child processes, which its git reads of its
 *  dependency state and a browser's or an instance's launch need; and native addons, such as a document extractor's binding. A child
 *  process and an addon run outside the model, so these two grants open what the file grants close, until a run's git reads move to the
 *  process that starts it and a config states the steppers that need them. */
export function grantsOf({ configDir, clears, writes, codeRoots, scratch }: TGrantSources): TGrants {
	const written = [configDir, ...[...clears, ...writes].map((stated) => path.resolve(configDir, stated)), ...scratch];
	return { read: unique([...codeRoots, ...written, ...HOST_FACTS]), write: unique(written), childProcess: true, worker: true, addons: true };
}

/** Returns the flags of Node's command line that grant `grants`. */
export const grantFlags = ({ read, write, childProcess, worker, addons }: TGrants): string[] => [
	PERMISSION_FLAG,
	...read.map((at) => `--allow-fs-read=${at}`),
	...write.map((at) => `--allow-fs-write=${at}`),
	...(childProcess ? ["--allow-child-process"] : []),
	...(worker ? ["--allow-worker"] : []),
	...(addons ? ["--allow-addons"] : []),
];

const unique = (paths: readonly string[]): string[] => [...new Set(paths)];
