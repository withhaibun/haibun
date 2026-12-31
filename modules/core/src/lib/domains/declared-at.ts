/**
 * Where a declaration is made. A declaring function, such as `declareSteps` or `declareDomain`, records the call site the stack names,
 * so a declaration links the source that makes it without the declaring code stating its own file. A domain's registration resolves
 * that call site to the module's source, as its package names it, so a built file's path doesn't reach a record.
 */
import * as z from "zod";
import type { TDomainDefinition } from "./resources.js";
import { ConcernTargetSchema, keyedTargetOf, type TConcernTarget, type TConcernTargetDeclaration, type TKeyedConcernTarget } from "./domain-definition.js";
import type { TVocabularyBinding } from "./vocabularies.js";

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
	if (caller === undefined) throw new Error(`the caller of ${declaring} couldn't be found in the stack trace. Call it from a module's top level or a class body.`);
	return caller;
}

/** The discriminator of a declaration's origin. */
export const ORIGIN_IN = { module: "module", feature: "feature", call: "call", stack: "stack" } as const;

/** The file that states a declaration, as a record states a source (`sourcePathOf`), where a package that states its repository holds it. */
const SourcePathSchema = z.string().min(1).optional();

/** Where a domain was declared: a module's call of declareDomain, as its source in its package names it, the step of a feature that
 *  states `declare type`, or the step a call made outside a feature, such as an RPC or MCP call. */
export const DeclarationOriginSchema = z.discriminatedUnion("in", [
	z.object({ in: z.literal(ORIGIN_IN.module), module: z.string().min(1), line: z.number().int(), column: z.number().int(), sourcePath: SourcePathSchema }).strict(),
	z.object({ in: z.literal(ORIGIN_IN.feature), path: z.string().min(1), seqPath: z.string().min(1), sourcePath: SourcePathSchema }).strict(),
	// U-DECISION: a domain a call declares outside a feature, such as an RPC's `declare type`, states the call's seqPath, since it doesn't have a feature's path.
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

/** A page target as a module declares it under its vocabulary: whether it is keyed, whether it is a fault, and what it is. */
type TTargetEntry = { readonly keyed: boolean; readonly fault?: true; readonly description: string };
/** The targets `declareTargets` returns, by each target's local name: as a line writes it, as a page's `data-concern` states its
 *  concern, and as the stepper's concerns declare it. */
export type TDeclaredTargets<T extends Readonly<Record<string, TTargetEntry>>> = {
	readonly targets: { readonly [K in keyof T]: T[K]["keyed"] extends true ? TKeyedConcernTarget : TConcernTarget };
	readonly concerns: { readonly [K in keyof T & string]: `${string}:${K}` };
	readonly declarations: readonly TConcernTargetDeclaration[];
};

/** Declares the page targets of a module under the prefix `vocabulary` binds, each by its local name, so each target's concern
 *  resolves to an IRI in the vocabulary's namespace. Refuses a local name or a description that `ConcernTargetSchema` refuses.
 *  It records where it is called as each declaration's origin. */
export function declareTargets<const T extends Readonly<Record<string, TTargetEntry>>>(vocabulary: TVocabularyBinding, entries: T): TDeclaredTargets<T> {
	const origin: TStackOrigin = { in: ORIGIN_IN.stack, site: declaringCaller("declareTargets", new Error().stack) };
	const declared = Object.entries(entries).map(([local, { keyed, fault, description }]) => ({
		local,
		...ConcernTargetSchema.parse({ concern: `${vocabulary.prefix}:${local}`, keyed, ...(fault && { fault }), description }),
	}));
	const lineOf = ({ concern, keyed }: { concern: string; keyed: boolean }): TConcernTarget | TKeyedConcernTarget =>
		keyed ? (key: string) => keyedTargetOf(concern, key) as TConcernTarget : (concern as TConcernTarget);
	return {
		targets: Object.fromEntries(declared.map((target) => [target.local, lineOf(target)])) as TDeclaredTargets<T>["targets"],
		concerns: Object.fromEntries(declared.map(({ local, concern }) => [local, concern])) as TDeclaredTargets<T>["concerns"],
		declarations: declared.map(({ local: _, ...declaration }) => ({ ...declaration, origin })),
	};
}

/** Returns a declaration's origin, resolving a call site to its module's source through `resolve`. */
export const resolvedOrigin = (origin: TDeclaredOrigin, resolve: TResolveOrigin): TDeclarationOrigin => (origin.in === ORIGIN_IN.stack ? resolve(origin.site) : origin);

/** Returns the source of the file that states a declaration, as a field of its record, or no field where no package's file states it, as where
 *  a call does. */
export const originSource = (origin: TDeclarationOrigin): { sourcePath?: string } =>
	origin.in === ORIGIN_IN.call || origin.sourcePath === undefined ? {} : { sourcePath: origin.sourcePath };

/** Returns a declaration's origin as text: a module's source and line, a feature's path and step, or a call's step. */
export const originSaid = (origin: TDeclarationOrigin): string =>
	origin.in === ORIGIN_IN.module ? `${origin.module}:${origin.line}` : origin.in === ORIGIN_IN.feature ? `${origin.path} at step ${origin.seqPath}` : `the step ${origin.seqPath}`;

/** Returns a definition with its origin resolved through `resolve`, where declareDomain recorded a call site. */
export const withResolvedOrigin = <T extends { origin: TDeclaredOrigin }>(definition: T, resolve: TResolveOrigin): Omit<T, "origin"> & { origin: TDeclarationOrigin } => ({
	...definition,
	origin: resolvedOrigin(definition.origin, resolve),
});
