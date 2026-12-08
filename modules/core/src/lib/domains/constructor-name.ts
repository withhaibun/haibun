/**
 * The name of an instance's class. A module that names steps by their stepper imports this module rather than util.js, so it
 * imports no other module and a module that reads a step's method doesn't enter util.js's imports before that method's schema is defined.
 */

/** The name of an instance's class, such as a stepper's. Its parameter is an object rather than an AStepper: a stepper's steps
 *  name their stepper, and a check of the stepper as an AStepper there needs the type of the steps TypeScript is inferring. */
export function constructorName(instance: object): string {
	// Removes the trailing "2" that vitest/esbuild keepNames appends to class names.
	return instance.constructor.name.replace(/2$/, "");
}
