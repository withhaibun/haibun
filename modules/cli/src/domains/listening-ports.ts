/**
 * The ports a run's steppers open: each option a stepper declares as a port, with the port it opens where the option is unset. A suite
 * reads them to run its configs at once where their ports differ, and PORT_OFFSET moves each of them, so two runs of one config on one
 * host open different ports.
 */
import type { AStepper, CStepper, IHasOptions } from "@haibun/core/lib/astepper.js";
import type { TModuleOptions } from "@haibun/core/lib/world.js";
import { getStepperOptionName } from "@haibun/core/lib/domains/util.js";

/** An option a stepper declares as a port, by its name in the environment, and the port the stepper opens where it is unset. */
export type TDeclaredPort = { option: string; unset?: number };

/** Whether `steppers` hold one that declares a port it opens: what makes a run one that serves, whatever else it does with the port. A
 *  stepper that opens its port only where its option is set, such as the monitor's, marks its run as serving either way, since the grants
 *  are stated before the options that would separate the two cases are merged. */
export const opensAPort = (steppers: readonly CStepper[]): boolean => declaredPorts(steppers).length > 0;

/** Each option `steppers` declare as a port. */
export const declaredPorts = (steppers: readonly CStepper[]): TDeclaredPort[] =>
	steppers.flatMap((Stepper) => {
		const { options }: AStepper & IHasOptions = new Stepper();
		return options === undefined
			? []
			: Object.entries(options).flatMap(([name, { port }]) => (port === undefined ? [] : [{ option: getStepperOptionName(Stepper, name), unset: port.unset }]));
	});

/** The message for a port option that states a value which isn't a positive integer, naming the option and the value it states. */
export const optionNotAPortRefusal = (option: string, stated: string): string => `${option} is set to "${stated}", which isn't a port. Set it to a positive integer.`;

/** Returns `moduleOptions` with each declared port moved by `offset`: the port an option states, or the port a stepper opens where its
 *  option is unset. An option that doesn't open a port unset stays unset. Throws where an option doesn't state a port. */
export function offsetPorts(moduleOptions: TModuleOptions, declared: readonly TDeclaredPort[], offset: number): TModuleOptions {
	const moved = declared.flatMap(({ option, unset }) => {
		const stated = moduleOptions[option];
		if (stated === undefined) return unset === undefined ? [] : [[option, String(unset + offset)] as const];
		const port = Number(stated);
		if (!Number.isInteger(port) || port <= 0) throw new Error(optionNotAPortRefusal(option, stated));
		return [[option, String(port + offset)] as const];
	});
	return { ...moduleOptions, ...Object.fromEntries(moved) };
}
