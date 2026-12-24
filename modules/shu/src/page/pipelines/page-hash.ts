/**
 * The page's hash, which every bundle on the page reads and writes, so a view in one bundle follows a hash a view in another
 * writes. The page holds its last canonical hash, which is the hash of a page that carries a record of actuality, the base an
 * `open=` arrival merges into, and a copy of the address's hash. The page follows arrivals from its first read of the hash.
 */
import { canonicalizeArrival, hashOf, hashParams, panesLast } from "../derivations/address.js";
import type { TClock, TLocation } from "../ports.js";

/** How a write of the page's hash changes the browser's history. A navigation adds an entry, which Back leaves and Forward
 *  reaches again. A replacement rewrites the current entry. */
export const HASH_WRITE = { navigation: "navigation", replacement: "replacement" } as const;
export type THashWrite = (typeof HASH_WRITE)[keyof typeof HASH_WRITE];

/** What the page holds of its hash: the last canonical hash, the views that follow it, the call that stops following
 *  arrivals, which is undefined until the first read, and whether a navigation of the current task already added its entry. */
export type TPageHash = { stored: string; subscribers: Set<() => void>; stopArrivals: (() => void) | undefined; navigating: boolean };

/** What a read or write of the page's hash reads: the location, what the page holds, whether the page carries a record of
 *  actuality, whose hash the page holds without an address to write, and the clock that ends a task's navigation. */
export type THashScope = { location: TLocation; held: TPageHash; carried: boolean; clock: TClock };

/** Returns what the page holds of its hash, following arrivals from the first call on the page. The address the page opened
 *  at is its own merge base. */
function arrived({ location, held }: THashScope): TPageHash {
	if (held.stopArrivals !== undefined) return held;
	held.stored = canonicalizeArrival(location.hash(), location.hash());
	if (held.stored !== location.hash()) location.replaceHash(held.stored);
	held.stopArrivals = location.onHashArrival(() => {
		const at = location.hash();
		held.stored = canonicalizeArrival(at, held.stored);
		if (held.stored !== at) location.replaceHash(held.stored);
		announce(held);
	});
	return held;
}

const announce = (held: TPageHash): void => held.subscribers.forEach((listener) => listener());

/** Calls `listener` at each arrival at a hash and each write of one. Returns the call that stops it. A write through the
 *  history doesn't raise `hashchange`, and a page that carries a record doesn't raise either. */
export function onHashChanged(scope: THashScope, listener: () => void): () => void {
	const { subscribers } = arrived(scope);
	subscribers.add(listener);
	return () => subscribers.delete(listener);
}

/** Returns the page's hash. */
export const getHash = (scope: THashScope): string => (scope.carried ? arrived(scope).stored : scope.location.hash());

/** Writes `hash` as the page's hash through the history `write` states, and doesn't call the views that follow it. The
 *  navigations of one task add one entry: the first adds it, and each later one replaces it. */
export function writeHash(scope: THashScope, hash: string, write: THashWrite): void {
	const held = arrived(scope);
	held.stored = hash;
	if (scope.carried || scope.location.hash() === hash) return;
	// U-DECISION: one activation, such as a press on a record that activates its pane and opens a column, adds one history
	// entry. The writes of one activation run in one task, so a navigation replaces the entry an earlier navigation of the
	// same task added, and the entry closes once the task ends.
	if (write === HASH_WRITE.replacement || held.navigating) return scope.location.replaceHash(hash);
	held.navigating = true;
	scope.clock.after(0, () => {
		held.navigating = false;
	});
	scope.location.navigateHash(hash);
}

/** Writes `hash` as the page's hash through the history `write` states, and calls each view that follows it where it changed. */
export function changeHash(scope: THashScope, hash: string, write: THashWrite): void {
	if (hash === getHash(scope)) return;
	writeHash(scope, hash, write);
	announce(arrived(scope));
}

/** Returns the value of the parameter `name` in the page's hash, or undefined where the hash doesn't state it. */
export function hashParam(scope: THashScope, name: string): string | undefined {
	const value = hashParams(getHash(scope)).get(name);
	return value === null ? undefined : value;
}

/** The message for an empty value of a hash parameter: the hash doesn't distinguish it from a removed parameter. */
export const emptyHashParamRefusal = (name: string): string => `the hash parameter "${name}" is set to an empty value: a removed parameter is undefined`;

/** Sets each parameter of `values` in the page's hash through the history `write` states, and keeps each other parameter.
 *  An undefined value removes its parameter. Each view that follows the hash is called where the hash changed. Throws for an
 *  empty value, which the hash doesn't distinguish from a removed parameter. */
export function mergeHashParams(scope: THashScope, values: Readonly<Record<string, string | undefined>>, write: THashWrite): void {
	const params = hashParams(getHash(scope));
	for (const [name, value] of Object.entries(values)) {
		if (value === "") throw new Error(emptyHashParamRefusal(name));
		if (value === undefined) params.delete(name);
		else params.set(name, value);
	}
	changeHash(scope, hashOf(panesLast(params)), write);
}

/** Returns the page's address without the hash, which an embedded body's `<base>` resolves against, or undefined for a page
 *  that carries a record of actuality, which a site doesn't serve. */
export const pageAddress = (scope: THashScope): string | undefined => (scope.carried ? undefined : scope.location.address());
