/**
 * The directories a config's steppers keep outside the repository's tracked files: each option a stepper declares as a `directory`,
 * read from the options a run states, as a browser's profile. A run's record states each as a source with a digest.
 */
import type { AStepper, CStepper, IHasOptions } from "@haibun/core/lib/astepper.js";
import type { TModuleOptions } from "@haibun/core/lib/world.js";
import { getStepperOptionName } from "@haibun/core/lib/domains/util.js";

/** The name in the environment of each option `steppers` declare as a directory. */
export const declaredDirectories = (steppers: readonly CStepper[]): string[] =>
	steppers.flatMap((Stepper) => {
		const { options }: AStepper & IHasOptions = new Stepper();
		return options === undefined ? [] : Object.entries(options).flatMap(([name, { directory }]) => (directory !== true ? [] : [getStepperOptionName(Stepper, name)]));
	});

/** The directory each of `declared` states in `moduleOptions`, by path from the working directory; an option left unstated names none. */
export const externalDirectoriesOf = (moduleOptions: TModuleOptions, declared: readonly string[]): string[] =>
	declared.flatMap((option) => {
		const stated = moduleOptions[option];
		return stated === undefined ? [] : [String(stated)];
	});
