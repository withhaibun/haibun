/**
 * The permissions a run holds under Node's permission model (review C1): the files it reads and writes, the addresses it dials, and
 * whether it starts child processes and worker threads. A run's grants come from its config, which states its directory, the paths it
 * clears and the paths outside its directory it writes, and the addresses of the services its features use, so the config stays the one
 * source of what a run touches.
 */
import path from "node:path";
import { PROCESS_GRANT, type TProcessGrant } from "@haibun/core/lib/steps/domains/stepper.js";

/** What a run holds: the paths it reads, the paths it writes, the hosts it dials over the network, and whether it starts child processes
 *  and worker threads and loads native addons. */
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
 *  paths from it, the directories every run reads (the code it loads), the directories every run reads and writes (the temporary
 *  directory and the compile cache), the addresses its config states, and the process grants it needs. */
export type TGrantSources = {
	configDir: string;
	clears: readonly string[];
	writes: readonly string[];
	codeRoots: readonly string[];
	scratch: readonly string[];
	dials: readonly string[];
	declared: readonly TProcessGrant[];
};

/** The host names a run reaches without the network: its own address. */
const LOOPBACK = /^(?:localhost(?:\..*)?|127\.\d+\.\d+\.\d+|\[?::1\]?)$/i;

/** The address an absolute URL dials: its host, with the port it names, and undefined where `text` states no URL, or names this host's own
 *  address, which a run reaches without the network. */
const dialledHost = (text: string): string | undefined => {
	try {
		const { hostname, port } = new URL(text);
		if (hostname === "" || LOOPBACK.test(hostname)) return undefined;
		return port === "" ? hostname : `${hostname}:${port}`;
	} catch {
		return undefined;
	}
};

/** Returns the hosts a run dials: the host of each absolute URL among `values`, which are the addresses a config's environment, its module
 *  options and its `.env` files state, each origin of a comma-separated list apart, and none of a loopback address, since a config that
 *  states no address beyond this host dials no network. */
export const dialledHosts = (values: Iterable<string>): string[] =>
	unique([...values].flatMap((stated) => stated.split(",").map((part) => dialledHost(part.trim()))).filter((host): host is string => host !== undefined));

/** Returns the grants of a run. A run writes its config's directory, the paths it clears or writes and its scratch directories, and reads
 *  those and its code. It holds the network only where `dials` names an address beyond this host, and starts child processes and worker
 *  threads and loads native addons only where `declared` states the need: the grants of the steppers its config loads and of the steps its
 *  features reach, since a child process, a worker and an addon run outside the model. */
export function grantsOf({ configDir, clears, writes, codeRoots, scratch, dials, declared }: TGrantSources): TGrants {
	const written = [configDir, ...[...clears, ...writes].map((stated) => path.resolve(configDir, stated)), ...scratch];
	return {
		read: unique([...codeRoots, ...written, ...HOST_FACTS]),
		write: unique(written),
		net: dialledHosts(dials),
		childProcess: declared.includes(PROCESS_GRANT.childProcess),
		worker: declared.includes(PROCESS_GRANT.worker),
		addons: declared.includes(PROCESS_GRANT.addons),
	};
}

// X-DECISION: a haibun process a step forks holds the grants of the process that forks it, and a child can't widen them, so a step that
// forks one declares every process grant, which the child's features may need: a browser's launch, the logic engine's workers and an addon.
/** The grants of a step that forks a haibun process, an instance or a run. */
export const FORKS_HAIBUN = [PROCESS_GRANT.childProcess, PROCESS_GRANT.addons, PROCESS_GRANT.worker];

/** Returns the flags of Node's command line that grant `grants`. */
export const grantFlags = ({ read, write, net, childProcess, worker, addons }: TGrants): string[] => [
	PERMISSION_FLAG,
	...read.map((at) => `--allow-fs-read=${at}`),
	...write.map((at) => `--allow-fs-write=${at}`),
	// X-DECISION: Node v26 takes a host list with --allow-net but enforces none of it on an outbound connect or a bind, so naming the hosts
	// a config states dials grants the network as a whole. The flag is therefore absent for a config that dials nothing beyond this host,
	// which is the narrowest shape this Node version offers; the list states what its actuality is granted the network for.
	...(net.length === 0 ? [] : [`--allow-net=${net.join(",")}`]),
	...(childProcess ? ["--allow-child-process"] : []),
	...(worker ? ["--allow-worker"] : []),
	...(addons ? ["--allow-addons"] : []),
];

const unique = (paths: readonly string[]): string[] => [...new Set(paths)];
