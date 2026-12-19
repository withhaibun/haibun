/**
 * The tickers steppers declare in their concerns, as actuality's Tickers phase reads them before a feature runs: the types of the
 * records each writes, attempts or removes, resolved against the declared domains, and why a declaration is refused. A ticker that
 * starts needs the stepper that owns the urakata registry, and every declared ticker needs an id that another ticker doesn't state
 * and types the domains declare as persisted.
 */
import { getPersistedDomains, persistedDomainOf } from "../../domains/domains.js";
import type { TRegisteredDomain } from "../../domains/resources.js";
import { RETAINED_TYPES, type TTargetCollection } from "../../domains/urakata.js";

/** A declared ticker as the phase reads it: the stepper that declares it, its id, its target types, and whether the options start it. */
export type TDeclaredTicker = { readonly stepper: string; readonly id: string; readonly targetCollection: TTargetCollection; readonly starts: boolean };

/** The refusal of a ticker that names types no stepper declares as persisted, naming them. */
export const undeclaredTickerTypesRefusal = (ticker: string, outside: string[]): string =>
	`the ticker ${ticker} names ${outside.join(", ")}, which a stepper doesn't declare as a persisted type`;
/** The refusal of a ticker that works over the retained types where no loaded stepper declares one. */
export const retainedTypesRefusal = (ticker: string): string => `the ticker ${ticker} works over the ${RETAINED_TYPES}, and a loaded stepper doesn't declare one`;
/** The refusal of a ticker that names no type of record. */
export const emptyTargetRefusal = (ticker: string): string => `the ticker ${ticker} doesn't name a type of record`;
/** Resolves the persisted types `target` names among `domains`, each retained type or each type it names, or returns why
 *  `ticker`'s target is refused: a type the domains don't declare as persisted, an empty list, or retained types the domains don't
 *  declare. */
export function resolveTargetTypes(target: TTargetCollection, domains: Record<string, TRegisteredDomain>, ticker: string): TResolvedTypes {
	if (target === RETAINED_TYPES) {
		const types = getPersistedDomains(domains).flatMap(({ topology }) => (topology.instrumentation === true || topology.retention !== undefined ? [topology.persistedAs] : []));
		return types.length > 0 ? { types } : { refused: retainedTypesRefusal(ticker) };
	}
	const outside = target.filter((label) => persistedDomainOf(domains, label) === undefined);
	if (outside.length > 0) return { refused: undeclaredTickerTypesRefusal(ticker, outside) };
	if (target.length === 0) return { refused: emptyTargetRefusal(ticker) };
	return { types: [...target] };
}

/** The resolved types of a target, or why they are refused. */
type TResolvedTypes = { types: string[] } | { refused: string };
/** Whether `resolved` states a refusal. */
const isRefused = (resolved: TResolvedTypes): resolved is { refused: string } => "refused" in resolved;

/** Returns the persisted types `target` names among `domains`. Throws the refusal of `resolveTargetTypes`. */
export function requireTargetTypes(target: TTargetCollection, domains: Record<string, TRegisteredDomain>, ticker: string): string[] {
	const resolved = resolveTargetTypes(target, domains, ticker);
	if (isRefused(resolved)) throw new Error(resolved.refused);
	return resolved.types;
}

/** Why `declared` is refused, given whether a stepper that owns the urakata registry is loaded: each ticker that starts without that
 *  stepper, each id two declarations state, and each declaration whose types `resolveTargetTypes` refuses. */
export function tickerRefusals(declared: readonly TDeclaredTicker[], ownerLoaded: boolean, domains: Record<string, TRegisteredDomain>): string[] {
	const needingRegistry = ownerLoaded
		? []
		: declared
				.filter(({ starts }) => starts)
				.map(({ stepper, id }) => `${stepper} starts the ticker ${id}, which ticks through the urakata registry, and actuality doesn't hold one; load urakata-stepper`);
	const ids = Map.groupBy(declared, ({ id }) => id);
	const repeated = [...ids].flatMap(([id, by]) =>
		by.length > 1 ? [`the ticker ${id} is declared by ${by.map(({ stepper }) => stepper).join(" and ")}; give each ticker its own id`] : [],
	);
	const typeRefusals = declared.flatMap(({ id, targetCollection }) => {
		const resolved = resolveTargetTypes(targetCollection, domains, id);
		return isRefused(resolved) ? [resolved.refused] : [];
	});
	return [...needingRegistry, ...repeated, ...typeRefusals];
}
