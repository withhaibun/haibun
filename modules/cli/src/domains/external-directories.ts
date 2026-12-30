/**
 * What a config's steppers keep outside the repository's tracked files for a later config to read: what each option that states `leavesKept` keeps,
 * read from the options a run states, as a browser's profile. A run's record states each as a source with a digest.
 */
import type { TDeclaredOptions } from "@haibun/core/lib/steps/domains/stepper.js";
import type { TModuleOptions } from "@haibun/core/lib/world.js";

/** The paths `moduleOptions` state for each of `options` that leaves what it keeps, by path from the working directory; an option left unstated names none. */
export const externalDirectoriesOf = (moduleOptions: TModuleOptions, options: TDeclaredOptions): string[] =>
	Object.entries(options).flatMap(([name, option]) => {
		const stated = moduleOptions[name];
		return option.leavesKept !== true || stated === undefined ? [] : option.keeps(String(stated));
	});
