/**
 * The permissions a run holds under Node's permission model (review C1): the files it reads and writes, the hosts it reaches over the
 * network, and whether it starts child processes and worker threads. A run's grants come from its config, which states its directory, the
 * paths it clears, the paths outside its directory it writes and the hosts its features read, so the config stays the one source of what a
 * run touches.
 */
import path from "node:path";
import { PROCESS_GRANT, type TProcessGrant } from "@haibun/core/lib/steps/domains/stepper.js";

/** What a run holds: the paths it reads, the paths it writes, the hosts its features reach, and whether it starts child processes and
 *  worker threads and loads native addons. */
export type TGrants = { read: readonly string[]; write: readonly string[]; net: readonly string[]; childProcess: boolean; worker: boolean; addons: boolean };

/** What a permitted process shows of its output: all of it, as a run does, or its errors alone, as the process that reports a run's grants
 *  does, which reads no input, so a run that serves on its standard streams, such as a language server, has them to itself. */
export const PERMITTED_OUTPUT = { all: "all", errors: "errors" } as const;
export type TPermittedOutput = (typeof PERMITTED_OUTPUT)[keyof typeof PERMITTED_OUTPUT];

/** The frame of `stack` that called process.exit, where a call did, which states where a library ended a process that hadn't reported. */
export const exitCaller = (stack: string | undefined): string | undefined => {
	const frames = stack === undefined ? [] : stack.split("\n");
	const exit = frames.findIndex((frame) => frame.includes("at process.exit "));
	return exit < 0 ? undefined : frames[exit + 1]?.trim();
};

/** Node's flag that turns its permission model on, which a run under it states on its command line. */
export const PERMISSION_FLAG = "--permission";

/** Node's flag that grants a permitted process the network. Node states it as a boolean and reads no host in it; see NET_NARROWS_BY_HOST. */
export const NET_FLAG = "--allow-net";

/** Whether the Node that runs this code narrows `--allow-net` by the hosts its value names. Node v26.13.1 doesn't: node(1) and
 *  `node --help` state the flag as a boolean ("allow use of network when any permissions are set") with no value grammar, and its
 *  `=value` form is accepted and ignored. `=example.com`, `=127.0.0.1:8099`, `=443`, `=*` and even `=###` all behave as the bare flag,
 *  the nonsense value isn't rejected, `server.listen` takes any port under `--allow-net=127.0.0.1:8099`, and while the grant is held
 *  `process.permission.has("net", "<any host>")` is true where `has("net/connect", "example.com:443")` is false. So a host list on the
 *  flag would read as a scope in the process's own flags while granting every host, which states a grant the process doesn't hold: the
 *  scoping is refused, the flag states only what Node expresses, and the actuality states the widening (NET_GRANT_NOTE).
 *  `permission.test.ts` measures the flag on the Node that runs the suite and fails where this constant states otherwise, so the day
 *  Node narrows by host the constant flips to true and the config's hosts ride the flag. */
export const NET_NARROWS_BY_HOST = false;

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
 *  paths from it, the hosts its features reach, the directories every run reads (the code it loads), the directories every run reads and
 *  writes (the temporary directory and the compile cache), and the process grants it needs. */
export type TGrantSources = {
	configDir: string;
	clears: readonly string[];
	writes: readonly string[];
	hosts: readonly string[];
	codeRoots: readonly string[];
	scratch: readonly string[];
	declared: readonly TProcessGrant[];
};

/** Returns the grants of a run. A run writes its config's directory, the paths it clears or writes and its scratch directories, and reads
 *  those and its code. It reaches the network only where its config names a host, and starts child processes and worker threads and loads
 *  native addons only where `declared` states the need: the grants of the steppers its config loads and of the steps its features reach,
 *  since a child process, a worker and an addon run outside the model. */
export function grantsOf({ configDir, clears, writes, hosts, codeRoots, scratch, declared }: TGrantSources): TGrants {
	const written = [configDir, ...[...clears, ...writes].map((stated) => path.resolve(configDir, stated)), ...scratch];
	return {
		read: unique([...codeRoots, ...written, ...HOST_FACTS]),
		write: unique(written),
		net: unique(hosts),
		childProcess: declared.includes(PROCESS_GRANT.childProcess),
		worker: declared.includes(PROCESS_GRANT.worker),
		addons: declared.includes(PROCESS_GRANT.addons),
	};
}

// X-DECISION: a haibun process a step forks holds the grants of the process that forks it, and a child can't widen them, so a step that
// forks one declares every process grant, which the child's features may need: a browser's launch, the logic engine's workers and an addon.
/** The grants of a step that forks a haibun process, an instance or a run. */
export const FORKS_HAIBUN = [PROCESS_GRANT.childProcess, PROCESS_GRANT.addons, PROCESS_GRANT.worker];

/** What a run states of the network its config names: that a config naming no host is granted none, and the widening a Node that can't
 *  scope the flag forces on a config that names hosts. An actuality states it beside the permissions it holds, so an operator reads the
 *  remedy, naming the host in the config's `readsHosts`, rather than a raw `ERR_ACCESS_DENIED` from inside a feature. */
export const NET_GRANT_NOTE = (hosts: readonly string[]): string =>
	hosts.length === 0
		? "its config names no host, so the actuality is granted no network; a feature that dials an address names its host in the config's readsHosts"
		: NET_NARROWS_BY_HOST
			? `its config names the hosts it reaches: ${hosts.join(", ")}`
			: `its config names ${hosts.join(", ")} for the network, but Node ${process.versions.node}'s ${NET_FLAG} narrows by no host, so the actuality holds network beyond what its config states`;

/** Returns the flags of Node's command line that grant `grants`. */
export const grantFlags = ({ read, write, net, childProcess, worker, addons }: TGrants): string[] => [
	PERMISSION_FLAG,
	...read.map((at) => `--allow-fs-read=${at}`),
	...write.map((at) => `--allow-fs-write=${at}`),
	// A Node that narrows by host is given the config's hosts; one that doesn't is given the boolean alone, never a value it would ignore.
	...(net.length === 0 ? [] : [NET_NARROWS_BY_HOST ? `${NET_FLAG}=${net.join(",")}` : NET_FLAG]),
	...(childProcess ? ["--allow-child-process"] : []),
	...(worker ? ["--allow-worker"] : []),
	...(addons ? ["--allow-addons"] : []),
];

const unique = (paths: readonly string[]): string[] => [...new Set(paths)];
