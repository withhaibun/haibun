/**
 * Which of a config's features run, and in what order, from the waypoints each uses and establishes (the waypoint roadmap's L5). A
 * feature that establishes a waypoint runs before a feature that uses it, and features the graph doesn't order keep their listed
 * order. A run of stale features adds, transitively, each feature that establishes a waypoint a selected feature uses, since that
 * feature's lines produce the state the waypoint's proof reads.
 */

/** A feature as the selection reads it: its path, and the keys of the waypoints it uses and establishes. */
export type TFeatureNode = { path: string; uses: readonly string[]; establishes: readonly string[] };

/** The paths of `nodes` in order: each feature after every other feature that establishes a waypoint it uses, and otherwise as
 *  listed. Features whose waypoints form a cycle keep their listed order after the features the graph orders. */
export function orderFeatures(nodes: readonly TFeatureNode[]): string[] {
	const establishers = ({ path, uses }: TFeatureNode) => nodes.filter((other) => other.path !== path && other.establishes.some((key) => uses.includes(key)));
	const placed = new Set<string>();
	const ready = () => nodes.find((node) => !placed.has(node.path) && establishers(node).every(({ path }) => placed.has(path)));
	for (let found = ready(); found !== undefined; found = ready()) placed.add(found.path);
	return [...placed, ...nodes.filter(({ path }) => !placed.has(path)).map(({ path }) => path)];
}

/** The paths of `stale` with, transitively, each feature that establishes a waypoint a selected feature uses, in the order
 *  `orderFeatures` gives them. */
export function selectStale(nodes: readonly TFeatureNode[], stale: ReadonlySet<string>): string[] {
	const selected = new Set(nodes.filter(({ path }) => stale.has(path)).map(({ path }) => path));
	for (let grew = true; grew; ) {
		const used = new Set(nodes.filter(({ path }) => selected.has(path)).flatMap(({ uses }) => uses));
		const establishers = nodes.filter(({ path, establishes }) => !selected.has(path) && establishes.some((key) => used.has(key)));
		for (const { path } of establishers) selected.add(path);
		grew = establishers.length > 0;
	}
	return orderFeatures(nodes.filter(({ path }) => selected.has(path)));
}
