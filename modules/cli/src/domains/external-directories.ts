/**
 * The directories a config's steppers keep outside the repository's tracked files: each option a stepper declares as a `directory`,
 * read from the options a run states, as a browser's profile. A run's record states each as a source with a digest.
 */
import type { TStepperOptions } from "@haibun/core/lib/steps/domains/stepper.js";
import type { TModuleOptions } from "@haibun/core/lib/world.js";

/** The directory `moduleOptions` state for each of `options` declared as a directory, by path from the working directory; an option left unstated names none. */
export const externalDirectoriesOf = (moduleOptions: TModuleOptions, options: TStepperOptions): string[] =>
	Object.entries(options).flatMap(([name, { directory }]) => {
		const stated = moduleOptions[name];
		return directory !== true || stated === undefined ? [] : [String(stated)];
	});
