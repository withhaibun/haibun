/**
 * Where a declaration is made. A declaring function, such as `declareSteps` or `declareDomain`, records the call site the stack names,
 * so a declaration links the source that makes it without the declaring code stating its own file. A domain's registration resolves
 * that call site to the module's source, as its package names it, so a built file's path doesn't reach a record.
 */
import * as z from "zod";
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

/** Returns where the caller of the declaring function that calls it is, refusing a stack that doesn't name that frame. */
export function declaringCaller(declaring: string, stack: string | undefined): TCallSite {
	const caller = callerOf(stack);
	if (caller === undefined) throw new Error(`${declaring} was called from a frame the stack doesn't name. Call it from a module's top level or a class body.`);
	return caller;
}

/** The discriminator of a declaration's origin. */
export const ORIGIN_IN = { module: "module", feature: "feature", call: "call", stack: "stack" } as const;

/** Where a domain was declared: a module's call of declareDomain, as its source in its package names it, the step of a feature that
 *  states `set of … by …`, or the step a call made outside a feature, such as an RPC or MCP call. */
export const DeclarationOriginSchema = z.discriminatedUnion("in", [
	z.object({ in: z.literal(ORIGIN_IN.module), module: z.string().min(1), line: z.number().int(), column: z.number().int() }).strict(),
	z.object({ in: z.literal(ORIGIN_IN.feature), path: z.string().min(1), seqPath: z.string().min(1) }).strict(),
	// U-DECISION: a domain a call declares outside a feature, such as an RPC's `set of … by …`, states the call's seqPath, since it doesn't have a feature's path.
	z.object({ in: z.literal(ORIGIN_IN.call), seqPath: z.string().min(1) }).strict(),
]);
export type TDeclarationOrigin = z.infer<typeof DeclarationOriginSchema>;
export type TModuleOrigin = Extract<TDeclarationOrigin, { in: typeof ORIGIN_IN.module }>;

/** Where declareDomain was called, as the stack names it, before registration resolves it to its module's source. */
export type TStackOrigin = { in: typeof ORIGIN_IN.stack; site: TCallSite };
/** The origin a definition states: a declaration's origin, or the call site declareDomain recorded, which registration resolves. */
export type TDeclaredOrigin = TDeclarationOrigin | TStackOrigin;

/** Resolves the call site the stack names to the module's source, as its package names it. Actuality's composition root builds it. */
export type TResolveOrigin = (site: TCallSite) => TModuleOrigin;

/** Declares a domain. It records where it is called on the definition, which registration resolves to the module's source, and
 *  which the domain's class node and each axiom it states cite. */
export const declareDomain = <T extends Omit<TDomainDefinition, "origin">>(definition: T): NoInfer<T> & { origin: TStackOrigin } => ({
	...definition,
	origin: { in: ORIGIN_IN.stack, site: declaringCaller("declareDomain", new Error().stack) },
});

/** Returns a declaration's origin, resolving a call site to its module's source through `resolve`. */
export const resolvedOrigin = (origin: TDeclaredOrigin, resolve: TResolveOrigin): TDeclarationOrigin => (origin.in === ORIGIN_IN.stack ? resolve(origin.site) : origin);

/** Returns a declaration's origin as text: a module's source and line, a feature's path and step, or a call's step. */
export const originSaid = (origin: TDeclarationOrigin): string =>
	origin.in === ORIGIN_IN.module ? `${origin.module}:${origin.line}` : origin.in === ORIGIN_IN.feature ? `${origin.path} at step ${origin.seqPath}` : `the step ${origin.seqPath}`;

/** Returns a definition with its origin resolved through `resolve`, where declareDomain recorded a call site. */
export const withResolvedOrigin = <T extends { origin: TDeclaredOrigin }>(definition: T, resolve: TResolveOrigin): Omit<T, "origin"> & { origin: TDeclarationOrigin } => ({
	...definition,
	origin: resolvedOrigin(definition.origin, resolve),
});
