/**
 * The permissions a run holds under Node's permission model (review C1): the files it reads and writes, the hosts it reaches over the
 * network, whether it binds a port of its own, and whether it starts child processes and worker threads. A run's grants come from its
 * config, which states its directory, the paths it clears, the paths outside its directory it writes, the directories whose files its steps
 * open, the hosts its features read and the steppers that open its ports, so the config stays the one source of what a run touches.
 */
import path from "node:path";
import { BASE_PREFIX, READS_HOSTS } from "@haibun/core/lib/domains/protocol.js";
import { LOOPBACK_HOSTS, NET_NARROWS_BY_HOST } from "@haibun/core/lib/domains/read-hosts.js";
import type { TFileUse } from "@haibun/core/lib/steps/domains/host-files.js";
import { PROCESS_GRANT, type TProcessGrant } from "@haibun/core/lib/steps/domains/stepper.js";

/** What a run holds: the paths it reads, the paths it writes, the hosts its features reach, whether it serves on a port of its own, and
 *  whether it starts child processes and worker threads and loads native addons. */
export type TGrants = { read: readonly string[]; write: readonly string[]; net: readonly string[]; serves: boolean; childProcess: boolean; worker: boolean; addons: boolean };

/** What a permitted process shows of its output: all of it, as a run does; all of it beside its events, which it writes to its supervisor
 *  (`EVENTS_DESCRIPTOR`), as a supervised run does; or its errors alone, as the process that reports a run's grants does, which reads no
 *  input, so a run that serves on its standard streams, such as a language server, has them to itself. */
export const PERMITTED_OUTPUT = { all: "all", supervised: "supervised", errors: "errors" } as const;
export type TPermittedOutput = (typeof PERMITTED_OUTPUT)[keyof typeof PERMITTED_OUTPUT];

/** The frame of `stack` that called process.exit, where a call did, which states where a library ended a process that hadn't reported. */
export const exitCaller = (stack: string | undefined): string | undefined => {
	const frames = stack === undefined ? [] : stack.split("\n");
	const exit = frames.findIndex((frame) => frame.includes("at process.exit "));
	return exit < 0 ? undefined : frames[exit + 1]?.trim();
};

/** Node's flag that turns its permission model on, which a run under it states on its command line. */
export const PERMISSION_FLAG = "--permission";

/** Node's flag that grants a permitted process the network. Where Node scopes it by host it carries the actuality's entries; where it
 *  doesn't (`NET_NARROWS_BY_HOST`, read from core) it carries no value Node reads as nothing, and the actuality's egress gate is the
 *  host check. */
export const NET_FLAG = "--allow-net";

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
	// A native addon's platform detection reads the executable's own path and the dynamic linker, and the
	// `prebuilds` directory beside the executable (the Node image's install layout).
	"/proc/self/exe",
	"/usr/bin/ldd",
	"/usr/local/bin",
	// The repository-root walk stats `/.git` at the filesystem root where no checkout holds one, as in an image.
	"/.git",
];

/** What a run's grants come from: its config's directory, the paths its config clears and writes outside that directory, by their
 *  paths from it, the directories whose files its steps may read and may write (`HostFiles`), the hosts its features reach, whether its steppers state a server it opens a port for, the directories every run reads
 *  (the code it loads), the directories every run reads and writes (the temporary directory and the compile cache), the directory of the
 *  store of records it writes, which holds the store's write-ahead log beside the store, and the process grants it needs. */
export type TGrantSources = {
	configDir: string;
	clears: readonly string[];
	writes: readonly string[];
	directories: Record<TFileUse, readonly string[]>;
	hosts: readonly string[];
	serves: boolean;
	codeRoots: readonly string[];
	scratch: readonly string[];
	stores: readonly string[];
	declared: readonly TProcessGrant[];
};

/** Returns the grants of a run. A run writes its config's directory, the paths it clears or writes, the directories its steps may write
 *  and its scratch directories, and reads those, the directories its steps may read and its code. It holds the network where its config names a host for it to reach, and where `serves` states that its steppers
 *  open a port, since binding one is a call the model holds. It starts child processes and worker threads and loads native addons only
 *  where `declared` states the need: the grants of the steppers its config loads and of the steps its features reach, since a child
 *  process, a worker and an addon run outside the model. */
export function grantsOf({ configDir, clears, writes, directories, hosts, serves, codeRoots, scratch, stores, declared }: TGrantSources): TGrants {
	const placed = (stated: readonly string[]) => stated.map((dir) => path.resolve(configDir, dir));
	const written = [configDir, ...placed([...clears, ...writes, ...directories.write]), ...scratch, ...stores];
	return {
		read: unique([...codeRoots, ...written, ...placed(directories.read), ...HOST_FACTS]),
		write: unique(written),
		net: unique(hosts),
		serves,
		childProcess: declared.includes(PROCESS_GRANT.childProcess),
		worker: declared.includes(PROCESS_GRANT.worker),
		addons: declared.includes(PROCESS_GRANT.addons),
	};
}

// X-DECISION: a haibun process a step forks holds the grants of the process that forks it, and a child can't widen them, so a step that
// forks one declares every process grant, which the child's features may need: a browser's launch, the logic engine's workers and an addon.
/** The grants of a step that forks a haibun process, an instance or a run. */
export const FORKS_HAIBUN = [PROCESS_GRANT.childProcess, PROCESS_GRANT.addons, PROCESS_GRANT.worker];

/** The two settings that state the hosts a process reaches. */
const STATES_HOSTS = `the config's readsHosts and ${BASE_PREFIX}${READS_HOSTS}`;

/** What a run states of the network it holds: that one for which no host is stated and that opens no port is granted none, that one whose
 *  steppers open a port is granted the flag alone so its server has something to bind with, and the widening a Node that can't scope its
 *  flag forces where hosts are stated. An actuality states it beside the permissions it holds, so an operator reads the remedy, the
 *  settings that state a host, rather than a raw `ERR_ACCESS_DENIED` from inside a feature, and reads that its egress gate is what holds
 *  the widened grant to the hosts stated. */
export const NET_GRANT_NOTE = (hosts: readonly string[], serves: boolean): string => {
	const binds = serves ? ", and its server binds its port with the grant this states" : "";
	if (hosts.length === 0)
		return serves
			? `${STATES_HOSTS} name no host, but its steppers open a port, so ${NET_FLAG} carries no host list and the actuality holds network beyond what these state: Node ${process.versions.node} admits a bind by this flag alone, and its egress gate refuses every host these don't name`
			: `${STATES_HOSTS} name no host and its steppers open no port, so the actuality is granted no network; a feature that dials an address needs its host in one of these`;
	return NET_NARROWS_BY_HOST
		? `${STATES_HOSTS} name the hosts it reaches: ${hosts.join(", ")}, and this machine's loopback, which its egress gate holds to the same list${binds}`
		: `${STATES_HOSTS} name ${hosts.join(", ")} for the network, but Node ${process.versions.node}'s ${NET_FLAG} narrows by no host, so the actuality holds network beyond what these state, and its egress gate refuses every host these don't name${binds}`;
};

/** Node's flag for each process grant, and the code of the security warning Node prints where the flag is passed, on the main thread and
 *  again as each worker thread starts. */
const PROCESS_GRANT_FLAGS = {
	childProcess: { flag: "--allow-child-process", warning: "PERM0002" },
	worker: { flag: "--allow-worker", warning: "PERM0006" },
	addons: { flag: "--allow-addons", warning: "PERM0001" },
} as const;

/** Node's flag that prints no warning of the code its value names. */
const DISABLE_WARNING_FLAG = "--disable-warning=";

/** Returns the flags of `execArgv`, this process's own, that a process it forks states again. Node passes a permitted process's grants to
 *  each process it starts, and not the warnings it disables. */
export const forkedFlags = (execArgv: readonly string[]): string[] => execArgv.filter((flag) => flag.startsWith(DISABLE_WARNING_FLAG));

/** Returns the flags that pass a process grant, where a run is `granted` it, without the warning that only restates the grant. Node's other
 *  warnings still print. */
const processGrantFlags = (granted: boolean, { flag, warning }: (typeof PROCESS_GRANT_FLAGS)[keyof typeof PROCESS_GRANT_FLAGS]): string[] =>
	granted ? [flag, `${DISABLE_WARNING_FLAG}${warning}`] : [];

/** Returns the flags of Node's command line that grant `grants`. */
export const grantFlags = ({ read, write, net, serves, childProcess, worker, addons }: TGrants): string[] => [
	PERMISSION_FLAG,
	...read.map((at) => `--allow-fs-read=${at}`),
	...write.map((at) => `--allow-fs-write=${at}`),
	// A run that serves binds a port, which the model refuses a process that holds no network, so a config whose steppers open a port holds
	// the flag where its config names no host too. It holds the flag alone, since a value names the hosts a run reaches, not an address it
	// binds. Where the config names hosts the value stays the list its egress gate checks, which is also what its server binds with on the
	// Node that reads the flag as a boolean; NET_NARROWS_BY_HOST flipping is where a scoped value and a bind are weighed again, and
	// permission.integration.test.ts's probe of this Node fails there.
	...(net.length === 0 ? (serves ? [NET_FLAG] : []) : [NET_NARROWS_BY_HOST ? `${NET_FLAG}=${[...net, ...LOOPBACK_HOSTS].join(",")}` : NET_FLAG]),
	...processGrantFlags(childProcess, PROCESS_GRANT_FLAGS.childProcess),
	...processGrantFlags(worker, PROCESS_GRANT_FLAGS.worker),
	...processGrantFlags(addons, PROCESS_GRANT_FLAGS.addons),
];

const unique = (paths: readonly string[]): string[] => [...new Set(paths)];
