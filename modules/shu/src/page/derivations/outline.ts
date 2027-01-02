/**
 * A graph as an outline lists it: each node once, and beneath it, where a reader opens it, each of its relations with the nodes it leads to, which open the same way. So a reader walks the
 * graph from any node, along any relation, and the lines above a row state the way there.
 */

/** A relation of a node: its name, the term of its vocabulary where one states it, and the address of each node it leads to. */
export type TOutlineRelation = { readonly relation: string; readonly term?: string; readonly to: readonly string[] };

/** The addresses from the node an outline lists to the one a row draws, the row's own last. */
export type TTrail = readonly string[];

/** Returns the key that names the row at `trail`, or the list of its relation `relation`. */
export const trailKey = (trail: TTrail, relation?: string): string => JSON.stringify(relation === undefined ? trail : [trail, relation]);

/** Returns the relations that lead on from the row at `trail`. A relation that leads back to the node above it alone isn't one, and a node the trail holds already leads on from there. */
export function leadingOn(relations: readonly TOutlineRelation[], trail: TTrail): readonly TOutlineRelation[] {
	const [address, above] = [trail.at(-1), trail.at(-2)];
	return trail.indexOf(address ?? "") < trail.length - 1 ? [] : relations.filter(({ to }) => to.some((node) => node !== above));
}

/** Returns the trail to each of `listed` where each is listed beneath the first that holds it as a part, by its address, in their order. One that none holds is at the top, as is the first of a cycle
 *  of parts, so each has one place. `partsOf` returns the addresses of a node's parts. */
export function placesOf<T extends { readonly address: string }>(listed: readonly T[], partsOf: (node: T) => readonly string[]): ReadonlyMap<string, TTrail> {
	const byAddress = new Map(listed.map((node) => [node.address, node]));
	const held = new Set(listed.flatMap((node) => partsOf(node).filter((part) => part !== node.address)));
	const places = new Map<string, TTrail>();
	const place = (node: T, above: TTrail): void => {
		if (places.has(node.address)) return;
		const trail = [...above, node.address];
		places.set(node.address, trail);
		for (const part of partsOf(node).flatMap((address) => byAddress.get(address) ?? [])) place(part, trail);
	};
	for (const node of listed) if (!held.has(node.address)) place(node, []);
	for (const node of listed) place(node, []);
	return places;
}
