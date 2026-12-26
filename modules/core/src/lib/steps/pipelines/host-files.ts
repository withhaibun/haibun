/**
 * Which files of the host a step opens, by a path its caller states. The configuration states the directories a step may read (`READ_DIRECTORIES`) and those it may write
 * (`WRITE_DIRECTORIES`), and neither has a default, so a step reaches a file only where a person stated its directory. The path is judged where it leads, with every link on it
 * followed, and the step receives that path in place of the caller's text, so what a link leads to later changes nothing. What the instance keeps for itself, which is each path a
 * stepper's option declares as kept and each settings file, is never opened, whatever directory holds it. A feature's own lines have the same rule as another caller's.
 */
// C-DECISION: between the judgement and the open, a process that may write in a stated directory can replace a folder of the judged path with a link, since Node doesn't open a path
// beneath a directory. Such a process already writes there as the instance's user, and no step makes a link.
import { join, relative, resolve, sep } from "node:path";
import type { TWorld } from "../../actuality/domains/world.js";
import { runSteppers } from "../../actuality/domains/world.js";
import { namesPackage } from "../../actuality/domains/actuality.js";
import { confinePath, isBelow, placeOf, type THostPaths } from "../../domains/confine-path.js";
import { DOTENV, READ_DIRECTORIES, WRITE_DIRECTORIES } from "../../domains/protocol.js";
import { fieldRefusal, type TFieldRefusal } from "../../domains/refusal-terms.js";
import type { TAction } from "../../domains/actions.js";
import { READ_FILES_ACTION, WRITE_FILES_ACTION } from "../../domains/storage-port.js";
import { optionsByName } from "../../domains/util.js";
import { stepsSource } from "../domains/stepper.js";

/** What a step does with a file of the host. */
export const FILE_USE_NAMES = ["read", "write"] as const;
export type TFileUse = (typeof FILE_USE_NAMES)[number];

/** The action a use of the host's files requires, and the option that states the directories it reaches. */
export const FILE_USES = {
	read: { action: READ_FILES_ACTION, option: READ_DIRECTORIES },
	write: { action: WRITE_FILES_ACTION, option: WRITE_DIRECTORIES },
} as const satisfies Record<TFileUse, { action: TAction; option: string }>;

/** The refusal of a path a step may not open. It is the same for a file the instance keeps, a file outside the stated directories and one that doesn't exist there, so it states
 *  nothing of what the host has. */
export const unreachedPathRefusal = (use: TFileUse, path: string): string =>
	`can't ${use} ${JSON.stringify(path)}: it isn't in a directory that ${FILE_USES[use].option} states, or the instance keeps it for itself. State the directories of the files a step may ${use} as ${FILE_USES[use].option} in the configuration's options`;

/** The refusal of a step that takes a path of the host as `name` and requires neither action of the host's files, so nothing states what it does there. */
export const unstatedUseRefusal = (name: string): string =>
	`{${name}} is a path of the host, and its step requires neither ${READ_FILES_ACTION} nor ${WRITE_FILES_ACTION}. State in the step's alsoRequires what it does with the file`;

/** The refusal of a path for a file the instance alone reads, where a step may open it. */
export const reachablePathRefusal = (path: string): string =>
	`can't keep a key in ${JSON.stringify(path)}: a step may open a file there, by ${READ_DIRECTORIES} or ${WRITE_DIRECTORIES}. Name a file outside the directories they state`;

/** The absolute path `real` as a step opens and states it: from the directory the process runs in where it is below it, so a message doesn't state where the host keeps that directory. */
const shown = (real: string): string => (isBelow(resolve(), real) ? relative(resolve(), real) : real);

/** Judges the paths a caller states against the directories a configuration states and what the instance keeps. */
export class HostFiles {
	private readonly directories: Record<TFileUse, readonly string[]>;
	private readonly kept: readonly string[];

	constructor(
		private readonly host: THostPaths,
		stated: Record<TFileUse, readonly string[]>,
		kept: readonly string[],
		/** Returns the checkouts the instance's own sources are in. */
		private readonly checkouts: () => ReadonlySet<string>,
	) {
		const real = (paths: readonly string[]) => paths.flatMap((path) => this.realOf(path) ?? []);
		const located = (paths: readonly string[]) => real(paths.map((path) => (namesPackage(path) ? host.packageLocation(path) : path)));
		this.directories = { read: located(stated.read), write: located(stated.write) };
		this.kept = real(kept);
	}

	/** Returns the path to open for what the field `name` states as `path`, an absolute path or one from the directory the process runs in, where a step may make each of `uses` of it, or the refusal of the first it may not make. */
	judged(uses: readonly TFileUse[], name: string, path: string): string | TFieldRefusal {
		if (uses.length === 0) throw new Error(unstatedUseRefusal(name));
		const real = this.realOf(path);
		const refused = uses.find((use) => real === undefined || !this.reaches(use, real));
		return real === undefined || refused !== undefined ? fieldRefusal(name, unreachedPathRefusal(refused ?? "read", path)) : shown(real);
	}

	/** Returns where git reads the repository that holds what the field `name` states as `path`, or its refusal: the top directory of a repository of the instance's own sources, for each
	 *  path in it, or the judged path where it is in a directory a step may read. Git reads the repository's records there, and none of the files that git ignores. */
	repository(name: string, path: string): string | TFieldRefusal {
		const real = this.realOf(path);
		const own = real === undefined ? undefined : [...this.checkouts()].find((top) => confinePath(top, real) !== null);
		return own ?? this.judged(["read"], name, path);
	}

	/** Returns the path to open for each entry of the directory at `dir`, a judged path, that a step may read (`entry`). */
	entries(dir: string): string[] {
		return this.host.entries(dir).flatMap((name) => this.entry(dir, name) ?? []);
	}

	/** Returns the path to open for what `name` names in the directory at `dir`, a judged path, or undefined where a step may not read it. A link leads to an entry below `dir` or
	 *  to nothing, so a walk of the directory ends and stays in it. */
	entry(dir: string, name: string): string | undefined {
		const real = this.realOf(join(dir, name));
		return real !== undefined && isBelow(resolve(dir), real) && this.reaches("read", real) ? shown(real) : undefined;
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
		return this.directories[use].some((directory) => confinePath(directory, real) !== null);
	}

	private keeps(real: string): boolean {
		return this.kept.some((path) => confinePath(path, real) !== null) || real.split(sep).some((segment) => segment.toLowerCase().startsWith(DOTENV));
	}
}

/** The paths the loaded steppers' options declare that the instance keeps, and the settings file it loads. */
function keptPaths(world: TWorld): string[] {
	const kept = Object.entries(optionsByName(runSteppers(world))).flatMap(([name, { keeps, default: unset }]) => {
		const value = world.moduleOptions[name] ?? unset;
		return keeps === undefined || value === undefined ? [] : keeps(value);
	});
	return [DOTENV, ...kept];
}

/** The files of the host the steps of `world` may open. */
export const hostFilesOf = (world: TWorld): HostFiles =>
	new HostFiles(world.hostPaths, { read: world.options.READ_DIRECTORIES ?? [], write: world.options.WRITE_DIRECTORIES ?? [] }, keptPaths(world), () =>
		world.hostPaths.checkouts(runSteppers(world).map(({ steps }) => stepsSource(steps).module)),
	);
