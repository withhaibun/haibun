/**
 * The calls of a derivation as a tree: each call nested beneath the call that made it. A call's record id extends the id of the call
 * that made it by one or more steps of its path, so a call's parent is the nearest other call whose id its id extends.
 */
import type { TDerivationCall } from "@haibun/logic/domains/logic.js";
import { SEQ_PATH_FIELD } from "@haibun/core/lib/seq-path.js";

/** A call of a derivation as a view shows it: its step's record id, its line, its verdict and why it failed, where its record states them,
 *  and the calls it made, in the order the derivation states them. */
export type TCallTree = {
	readonly path: string;
	readonly line: string;
	readonly verdict?: TDerivationCall["verdict"];
	readonly error?: string;
	readonly made: readonly TCallTree[];
};

/** Returns `calls`, in the order the derivation states them, as trees: each call beneath the nearest other call whose record id its
 *  own extends, and a call that extends no other's at the top. */
export function callTrees(calls: readonly TDerivationCall[]): TCallTree[] {
	const parentOf = (call: TDerivationCall): TDerivationCall | undefined =>
		calls
			.filter((other) => call.path.startsWith(`${other.path}.`))
			.reduce<TDerivationCall | undefined>((nearest, other) => (nearest === undefined || other.path.length > nearest.path.length ? other : nearest), undefined);
	const parents = new Map(calls.map((call) => [call, parentOf(call)?.path]));
	const madeBy = (path: string | undefined): TDerivationCall[] => calls.filter((call) => parents.get(call) === path);
	const treeOf = (call: TDerivationCall): TCallTree => ({
		path: call.path,
		line: call[SEQ_PATH_FIELD.stepText],
		...(call.verdict === undefined ? {} : { verdict: call.verdict }),
		...(call.error === undefined ? {} : { error: call.error }),
		made: madeBy(call.path).map(treeOf),
	});
	return madeBy(undefined).map(treeOf);
}
