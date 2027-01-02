/**
 * The paths that the options of an actuality state for what its steppers keep: what each option that states `leavesKept` leaves for a later config to read, as a browser's profile, which its record
 * states as a source with a digest, and each folder of state that an option names in place of its own under the root folder, which its process writes.
 */
import type { TDeclaredOptions, TOptionDeclaration, TStepperOption } from "@haibun/core/lib/steps/domains/stepper.js";
import { STATE_DIRECTORY } from "@haibun/core/lib/domains/protocol.js";
import type { TModuleOptions } from "@haibun/core/lib/world.js";

/** The paths `moduleOptions` state for what each of `options` keeps, of those that `selects` holds for, by path from the working directory; an option left unstated names none. */
const keptPathsOf = <O extends TOptionDeclaration>(moduleOptions: TModuleOptions, options: Readonly<Record<string, O>>, selects: (option: O) => boolean): string[] =>
	Object.entries(options).flatMap(([name, option]) => {
		const stated = moduleOptions[name];
		return option.keeps === undefined || stated === undefined || !selects(option) ? [] : option.keeps(String(stated));
	});

/** The paths of what an option leaves for a later config to read. */
export const externalDirectoriesOf = (moduleOptions: TModuleOptions, options: TDeclaredOptions): string[] =>
	keptPathsOf(moduleOptions, options, ({ leavesKept }) => leavesKept === true);

/** The folders of state that an option names: each option whose base is a folder under the root folder of state (`stateFolder`). */
export const stateFoldersOf = (moduleOptions: TModuleOptions, options: Readonly<Record<string, TStepperOption>>): string[] =>
	keptPathsOf(moduleOptions, options, ({ base }) => typeof base === "object" && base.option === STATE_DIRECTORY);
