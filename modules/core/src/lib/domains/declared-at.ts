/**
 * Where a declaration is made: the module, line and column of the call to a declaring function, as the stack names them. A declaring
 * function, such as `declareSteps` or `declareDomain`, records where it is called, so a declaration links the source that makes it
 * without the declaring code stating its own file.
 */
import type { TDomainDefinition } from "./resources.js";

/** The module, as a file URL or a path, and the line and column, counted from 1, of a call. */
export type TCallSite = { module: string; line: number; column: number };

/** A frame of a V8 stack, `at name (location:line:column)` or `at location:line:column`. */
const STACK_FRAME = /^\s*at (?:.*\()?(.+?):(\d+):(\d+)\)?$/;

/** Returns where the caller of a declaring function is: the second frame of `stack`, which the declaring function creates, since its
 *  first frame is the declaring function. A stack another engine writes doesn't name its frames this way, and returns undefined. */
export function callerOf(stack: string | undefined): TCallSite | undefined {
	if (stack === undefined) return undefined;
	const [, caller] = stack.split("\n").flatMap((line) => {
		const frame = STACK_FRAME.exec(line);
		return frame === null ? [] : [{ module: String(frame[1]), line: Number(frame[2]), column: Number(frame[3]) }];
	});
	return caller;
}

/** Where each domain definition was declared, by the definition. */
const declaredAt = new WeakMap<TDomainDefinition, TCallSite>();

/** Declares a domain. It records where it is called, which the registered domain links as the source of its declaration, and returns
 *  the definition as written. */
export const declareDomain = <T extends TDomainDefinition>(definition: T): T => {
	const caller = callerOf(new Error().stack);
	if (caller !== undefined) declaredAt.set(definition, caller);
	return definition;
};

/** Returns where `declareDomain` declared a definition, or undefined where the definition wasn't declared through it. */
export const domainDeclaredAt = (definition: TDomainDefinition): TCallSite | undefined => declaredAt.get(definition);
