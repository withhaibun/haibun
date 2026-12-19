import type { TModuleOptions } from "./world.js";

let held: TModuleOptions | undefined;

/** Holds the module options that this process was given, the environment's over the config's, so a feature file reads them as it
 *  loads, before any stepper exists. The command line holds them once it has processed the environment and the config. */
export function holdModuleOptions(options: TModuleOptions): void {
	held = options;
}

/** Returns the value of a module option that the environment or the config states, or undefined where both leave it unstated. Throws
 *  where options aren't held yet, which is a read before the command line has processed the environment. */
export function heldModuleOption(name: string): string | undefined {
	if (held === undefined)
		throw new Error(
			`${name} was read before this process loaded its module options. Read it when a feature loads or later: by then the command line has processed the environment and the config.`,
		);
	return held[name];
}

/** Returns the value of a module option that a feature can't run without. Throws where the environment and the config both leave it unstated. */
export function requiredModuleOption(name: string): string {
	const value = heldModuleOption(name);
	if (value === undefined || value === "") throw new Error(`${name} isn't set. Set it in the moduleOptions of the config of this group, or in the environment.`);
	return value;
}

/** How far this process moves each port it opens, as PORT_OFFSET states it. A process that doesn't state it doesn't move its ports. */
let heldPortOffset = 0;

/** Holds PORT_OFFSET, which the command line reads with the module options. */
export function holdPortOffset(offset: number): void {
	heldPortOffset = offset;
}

/** Returns `port` moved by this process's PORT_OFFSET. A feature that states a port in place of deriving it from its config's, such as the
 *  port of an instance it launches, states it through this, so a run moved by PORT_OFFSET opens it moved too. */
export const movedPort = (port: number): number => port + heldPortOffset;

/** The environment this process runs with, which the command line holds. */
let heldEnvironmentOfRun: Record<string, string | undefined> | undefined;

/** Holds `env`, the environment this process runs with: the shell's, with its config's `.env` and env applied where the shell doesn't
 *  state a variable. The command line holds it and leaves `process.env` as the shell gave it, so a subprocess this process starts
 *  doesn't receive what the config states. */
export function holdEnvironment(env: Record<string, string | undefined>): void {
	heldEnvironmentOfRun = { ...env };
}

/** Returns the environment this process runs with: the one the command line holds, or `process.env` in a process the command line didn't
 *  start, such as a test runner's, whose environment is the shell's alone. */
export const heldEnvironment = (): Record<string, string | undefined> => (heldEnvironmentOfRun === undefined ? process.env : heldEnvironmentOfRun);

/** Returns the NODE_ENV this process runs with, as `heldEnvironment` does. It names `process.env.NODE_ENV` itself, which a browser bundle's
 *  build replaces with its own value, where a read of `process.env` as a whole has no `process` to read in a page. */
export const heldNodeEnv = (): string | undefined => (heldEnvironmentOfRun === undefined ? process.env.NODE_ENV : heldEnvironmentOfRun.NODE_ENV);

/** The environment the shell gave this process, which the command line holds. */
let heldShellOfRun: Record<string, string | undefined> | undefined;

/** Holds `env`, the environment the shell gave this process, which a subprocess it starts receives, so a reader takes it from here and
 *  this module and the composition root are the files that read `process.env` (review C19). */
export function holdShellEnvironment(env: Record<string, string | undefined>): void {
	heldShellOfRun = { ...env };
}

/** Returns the environment the shell gave this process: the one the command line holds, or `process.env` in a process the command line
 *  didn't start. */
export const shellEnvironment = (): Record<string, string | undefined> => (heldShellOfRun === undefined ? process.env : heldShellOfRun);
