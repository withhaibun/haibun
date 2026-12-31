/**
 * Which files of the host a step opens, by a path its caller states. The configuration states the directories a step may read (`READ_DIRECTORIES`) and those it may write
 * (`WRITE_DIRECTORIES`), and neither has a default, so a step reaches a file only where a person stated its directory. The path is judged where it leads, with every link on it
 * followed, and the step receives that path in place of the caller's text, so what a link leads to later changes nothing. What the instance keeps for itself, which is each path a
 * stepper's option declares as kept, its artifacts and narration, the records of its runs, its temporary files, each settings file and git's own files, is never opened, whatever directory holds it. A feature's own lines have the same rule as another caller's.
 */
// C-DECISION: between the judgement and the open, a process that may write in a stated directory can replace a folder of the judged path with a link, since Node doesn't open a path
// beneath a directory. Such a process already writes there as the instance's user, and no step makes a link.
import { dirname, join, relative, resolve, sep } from "node:path";
import type { TWorld } from "../../actuality/domains/world.js";
import { runSteppers } from "../../actuality/domains/world.js";
import { namesPackage } from "../../actuality/domains/actuality.js";
import { ownCaptures } from "../../domains/capture-locator.js";
import { confinePath, isBelow, placeOf, type THostPaths } from "../../domains/confine-path.js";
import { DOTENV, GIT_DIR, READ_DIRECTORIES, STATE_DIRECTORY, WRITE_DIRECTORIES } from "../../domains/protocol.js";
import { fieldRefusal, type TFieldRefusal } from "../../domains/refusal-terms.js";
import { RECORDS_STORE_FILE } from "../../records/domains/suite.js";
import type { TAction } from "../../domains/actions.js";
import { READ_FILES_ACTION, WRITE_FILES_ACTION } from "../../domains/storage-port.js";
import { optionsByName } from "../../domains/util.js";
import { OUTSIDE_ACTION } from "../../domains/vocabularies.js";
import { stepsSource, type TStepperStep } from "./stepper.js";

/** What a step does with a file of the host. */
export const FILE_USE_NAMES = ["read", "write"] as const;
export type TFileUse = (typeof FILE_USE_NAMES)[number];

/** The action a use of the host's files requires, and the option that states the directories it reaches. */
export const FILE_USES = {
	read: { action: READ_FILES_ACTION, option: READ_DIRECTORIES },
	write: { action: WRITE_FILES_ACTION, option: WRITE_DIRECTORIES },
} as const satisfies Record<TFileUse, { action: TAction; option: string }>;

/** Whether what `step` leaves outside the store is the files its arguments name, which a trace states by their paths (`HostFiles`): it makes or changes something there, writes the host's files and doesn't start a process. */
export const leavesNamedFiles = ({ contract, alsoRequires = [], processGrants = [] }: Pick<TStepperStep, "contract" | "alsoRequires" | "processGrants">): boolean =>
	alsoRequires.includes(WRITE_FILES_ACTION) && processGrants.length === 0 && (contract?.actionType === OUTSIDE_ACTION.create || contract?.actionType === OUTSIDE_ACTION.update);

/** The refusal of a path a step may not open. It is the same for a file the instance keeps, a file outside the stated directories and one that doesn't exist there, so it states
 *  nothing of what the host has. */
export const unreachedPathRefusal = (use: TFileUse, path: string): string =>
	`can't ${use} ${JSON.stringify(path)}: it isn't in a directory that ${FILE_USES[use].option} states, or the instance keeps it for itself. State the directories of the files a step may ${use} as ${FILE_USES[use].option} in the configuration's options`;

/** The refusal of a path that no git repository below a stated directory holds. */
export const unheldRepositoryRefusal = (path: string): string =>
	`${JSON.stringify(path)} isn't in a git repository in a directory that ${READ_DIRECTORIES} states. State the directory that holds the repository's top`;

/** The refusal of a directory where a step takes one file. */
export const directoryRefusal = (path: string): string => `${JSON.stringify(path)} is a directory, and the step takes one file. Name a file in it`;

/** The refusal of a directory for a program that reads each entry of it, where a step may not read one of them. */
export const partlyReadDirectoryRefusal = (path: string): string =>
	`${JSON.stringify(path)} isn't a directory whose every entry a step may read: one of them leads out of it, or the instance keeps it for itself. Give a directory of its own to what the program reads`;

/** The refusal of a path the configuration states that leads to no place, so what it covers can't be judged. */
export const unlocatedPathRefusal = (path: string): string =>
	`can't tell where ${JSON.stringify(path)}, which the configuration states, leads: a link on it reaches nothing, or this process may not read a directory of it. Make the directory, or state where it is`;

/** The refusal of a step that takes a path of the host as `name` and requires neither action of the host's files, so nothing states what it does there. */
export const unstatedUseRefusal = (name: string): string =>
	`{${name}} is a path of the host, and its step requires neither ${READ_FILES_ACTION} nor ${WRITE_FILES_ACTION}. State in the step's alsoRequires what it does with the file`;

/** The refusal of a path for a file the instance alone reads, where a step may open it. */
export const reachablePathRefusal = (path: string): string =>
	`can't keep a key in ${JSON.stringify(path)}: a step may open a file there, by ${READ_DIRECTORIES} or ${WRITE_DIRECTORIES}. Name a file outside the directories they state`;

/** The absolute path `real` as a step opens and states it: from the directory the process runs in where it is below it, so a message doesn't state where the host keeps that directory. */
const shown = (real: string): string => (isBelow(resolve(), real) ? relative(resolve(), real) : real);

/** The ends of the names of a kept file and of what SQLite writes beside it, which holds the same records: its write-ahead log, that log's index and its rollback journal. */
const KEPT_ENDS = ["", "-wal", "-shm", "-journal"];

/** Judges the paths a caller states against the directories a configuration states and what the instance keeps. */
export class HostFiles {
	private readonly directories: Record<TFileUse, readonly string[]>;
	private readonly kept: readonly string[];
	private readonly temporary: string;

	constructor(
		private readonly host: THostPaths,
		stated: Record<TFileUse, readonly string[]>,
		kept: readonly string[],
		/** The checkouts the instance's own sources are in. */
		private readonly checkouts: ReadonlySet<string>,
		/** Takes each use of a path that a step may make, as the trace of the feature in flight states it. */
		private readonly used?: (use: TFileUse, path: string) => void,
	) {
		const located = (path: string): string => {
			const real = this.realOf(path);
			if (real === undefined) throw new Error(unlocatedPathRefusal(path));
			return real;
		};
		const directories = (paths: readonly string[]) => paths.map((path) => located(namesPackage(path) ? host.packageLocation(path) : path));
		this.directories = { read: directories(stated.read), write: directories(stated.write) };
		this.temporary = located(host.temporary());
		this.kept = kept.flatMap((path) => KEPT_ENDS.map((end) => `${located(path)}${end}`));
	}

	/** Returns the path to open for the one file that the field `name` states as `path` (`judgedTree`), or its refusal. A directory is refused, since a program given one reads each
	 *  entry of it, one the instance keeps among them. */
	judged(uses: readonly TFileUse[], name: string, path: string): string | TFieldRefusal {
		const opened = this.judgedTree(uses, name, path);
		return typeof opened === "string" && this.host.isDirectory(opened) ? fieldRefusal(name, directoryRefusal(path)) : opened;
	}

	/** Returns the path to open for what the field `name` states as `path`, an absolute path or one from the directory the process runs in, where a step may make each of `uses` of it, or the refusal of the first it may not make. It may be a directory, whose contents a step reads by `entries`. */
	judgedTree(uses: readonly TFileUse[], name: string, path: string): string | TFieldRefusal {
		if (uses.length === 0) throw new Error(unstatedUseRefusal(name));
		const real = this.realOf(path);
		const refused = uses.find((use) => real === undefined || !this.reaches(use, real));
		if (real === undefined || refused !== undefined) return fieldRefusal(name, unreachedPathRefusal(refused ?? "read", path));
		for (const use of uses) this.used?.(use, real);
		return shown(real);
	}

	/** Returns where git reads the repository that holds what the field `name` states as `path`, or its refusal: the top directory of a repository of the instance's own sources, for each
	 *  path in it, or the top of the nearest one that holds the path in a directory a step may read. Git reads the repository's records there, and none of the files that git ignores. */
	repository(name: string, path: string): string | TFieldRefusal {
		const real = this.realOf(path);
		const own = real === undefined ? undefined : [...this.checkouts].find((top) => confinePath(top, real) !== null);
		if (own !== undefined) return own;
		const judged = this.judgedTree(["read"], name, path);
		if (typeof judged !== "string") return judged;
		const top = this.repositoryTop(resolve(judged));
		return top === undefined ? fieldRefusal(name, unheldRepositoryRefusal(path)) : shown(top);
	}

	/** Returns the nearest directory from `at` upward that holds a git repository, of those a step may read, or undefined where none does. */
	private repositoryTop(at: string): string | undefined {
		if (!this.reaches("read", at)) return undefined;
		if (placeOf(this.host, join(at, GIT_DIR))?.held) return at;
		const above = dirname(at);
		return above === at ? undefined : this.repositoryTop(above);
	}

	/** Returns the path to open for each entry of the directory at `dir`, a judged path, that `within` finds, or undefined where `dir` isn't a directory. */
	entries(dir: string): string[] | undefined {
		const entry = this.within(dir);
		return this.host.isDirectory(dir) ? this.host.entries(dir).flatMap((name) => entry(name) ?? []) : undefined;
	}

	/** Returns whether a step may read every entry below the directory at `dir`, a judged path, so a program that reads the directory for itself, such as a browser, reads nothing else. */
	isWhole(dir: string): boolean {
		const entries = this.entries(dir);
		return entries !== undefined && entries.length === this.host.entries(dir).length && entries.every((entry) => !this.host.isDirectory(entry) || this.isWhole(entry));
	}

	/** Returns what finds the path to open for a name in the directory that `dir` leads to now, a path judged already or one of the instance's own sources, or undefined where the name leads
	 *  to what the instance keeps or out of the directory. A link leads to an entry below it or to nothing, so a walk of the directory ends and stays in it. */
	within(dir: string): (name: string) => string | undefined {
		const top = this.realOf(dir);
		return (name) => {
			const real = this.realOf(join(dir, name));
			return top !== undefined && real !== undefined && isBelow(top, real) && this.holds(top, real) && !this.keeps(real) ? shown(real) : undefined;
		};
	}

	/** Returns the path to open for a file the instance alone reads, or undefined where a step may open a file there. */
	apart(path: string): string | undefined {
		const real = this.realOf(path);
		return real !== undefined && !this.isStated("read", real) && !this.isStated("write", real) ? shown(real) : undefined;
	}

	private realOf(path: string): string | undefined {
		return placeOf(this.host, resolve(path))?.real;
	}

	private reaches(use: TFileUse, real: string): boolean {
		return this.isStated(use, real) && !this.keeps(real);
	}

	private isStated(use: TFileUse, real: string): boolean {
		return this.directories[use].some((directory) => this.holds(directory, real));
	}

	/** Whether `directory` holds `real` for a step. One that holds the directory of the temporary files doesn't hold those files. */
	private holds(directory: string, real: string): boolean {
		return confinePath(directory, real) !== null && !(isBelow(directory, this.temporary) && confinePath(this.temporary, real) !== null);
	}

	/** Whether the instance keeps `real` for itself: a path its options keep, the store of the runs' records of any checkout, and what git or a settings file holds, each by its name. */
	private keeps(real: string): boolean {
		const segments = real.split(sep).map((segment) => segment.toLowerCase());
		const isStore = KEPT_ENDS.some((end) => segments.join("/").endsWith(`/${RECORDS_STORE_FILE}${end}`));
		return isStore || this.kept.some((path) => confinePath(path, real) !== null) || segments.some((segment) => segment === GIT_DIR || segment.startsWith(DOTENV));
	}
}

/** The paths the loaded steppers' options declare that the instance keeps, what it writes below its captures, and the settings file it loads. */
function keptPaths(world: TWorld): string[] {
	const kept = Object.entries(optionsByName(runSteppers(world))).flatMap(([name, { keeps, default: unset }]) => {
		const value = world.moduleOptions[name] ?? unset;
		return keeps === undefined || value === undefined ? [] : keeps(value);
	});
	// The root folder of state holds each folder an option derives from it, so no step opens a file below it by a path its caller states.
	const root = world.options[STATE_DIRECTORY];
	return [DOTENV, ...ownCaptures(world.options), ...kept, ...(root === undefined ? [] : [root])];
}

/** The files of the host the steps of `world` may open. */
export function hostFilesOf(world: TWorld): HostFiles {
	const { options, hostPaths } = world;
	const checkouts = hostPaths.checkouts(runSteppers(world).map(({ steps }) => stepsSource(steps).module));
	return new HostFiles(hostPaths, { read: options.READ_DIRECTORIES ?? [], write: options.WRITE_DIRECTORIES ?? [] }, keptPaths(world), checkouts, (use, path) =>
		world.runtime.featureEffects?.file(use, path),
	);
}
