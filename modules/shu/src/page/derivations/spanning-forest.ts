/**
 * The threads of a page of records: each record under one of the records it threads under, where that record is on the page, with
 * each other edge it threads by kept beside it. A record's thread edges can reach several records, and records can thread under
 * each other in a cycle, so the threads are a spanning forest of the page's thread edges, read in time linear in the records and
 * their edges.
 *
 * Each record takes as its parent a record of the page that leads out of the cycle that contains it, where one does. A cycle that
 * doesn't lead out roots at its oldest record. Every other record of a cycle takes as its parent a record of the cycle closer to the
 * record the cycle leads out from, so each record has one parent and the threads don't cycle. Each edge a record threads by
 * apart from its parent is kept: to a record of its own cycle or to itself, to a record of another thread, or to a record off the page.
 */
import type { z } from "zod";
import type { CardThreadParentSchema } from "@haibun/core/lib/steps/domains/card-projection.js";

/** A record a card's record threads under, as a card page states it. */
type TCardParent = z.infer<typeof CardThreadParentSchema>;
/** A record a record threads under: its id, its type and the rel of the edge, with the edge's key and the record's title where a card page states it. */
export type TParentEdge = Pick<TCardParent, "id" | "persistedAs" | "rel"> & Partial<TCardParent>;

/** A record's place in the threads: its parent, and the edges it threads by apart from the one to its parent. */
export type TForestNode<T> = { item: T; id: string; spanningParent?: TParentEdge; offPageParents: TParentEdge[]; crossParents: TParentEdge[]; cycleParents: TParentEdge[] };

/** How a forest reads a record: its id, the records it threads under in the order of their edges, and the time that orders a cycle's records. */
export type TForestReading<T> = { idOf: (item: T) => string; parentsOf: (item: T) => readonly TParentEdge[]; timeOf: (item: T) => string };

/** Returns the list `lists` holds under `key`, or an empty list where it doesn't hold one, as for a record without edges or replies. */
function heldUnder<K, V>(lists: ReadonlyMap<K, readonly V[]>, key: K): readonly V[] {
	const held = lists.get(key);
	return held === undefined ? [] : held;
}

/** Adds `value` to the list `lists` holds under `key`. */
function appendUnder<K, V>(lists: Map<K, V[]>, key: K, value: V): void {
	const held = lists.get(key);
	if (held === undefined) lists.set(key, [value]);
	else held.push(value);
}

/** Returns the edges of `parents`, each rel and record once, in their order. */
const distinctEdges = (parents: readonly TParentEdge[]): TParentEdge[] => {
	const seen = new Set<string>();
	return parents.filter(({ rel, id }) => {
		const key = `${rel}\u0000${id}`;
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});
};

/** Returns the strongly connected component of each id of `ids` over `edges`, by Tarjan's algorithm, iteratively, so a long thread
 *  doesn't exhaust the stack. */
function componentsOf(ids: readonly string[], edges: ReadonlyMap<string, readonly string[]>): Map<string, number> {
	const index = new Map<string, number>();
	const low = new Map<string, number>();
	const onStack = new Set<string>();
	const stack: string[] = [];
	const component = new Map<string, number>();
	let next = 0;
	let components = 0;
	const at = (id: string, of: ReadonlyMap<string, number>): number => {
		const value = of.get(id);
		if (value === undefined) throw new Error(`the forest's components reach ${id} before they index it`);
		return value;
	};
	for (const start of ids) {
		if (index.has(start)) continue;
		const work: Array<{ id: string; edge: number }> = [{ id: start, edge: 0 }];
		index.set(start, next);
		low.set(start, next);
		next += 1;
		stack.push(start);
		onStack.add(start);
		while (work.length > 0) {
			const frame = work[work.length - 1];
			if (frame === undefined) break;
			const targets = heldUnder(edges, frame.id);
			if (frame.edge < targets.length) {
				const target = targets[frame.edge];
				frame.edge += 1;
				if (target === undefined) continue;
				if (!index.has(target)) {
					index.set(target, next);
					low.set(target, next);
					next += 1;
					stack.push(target);
					onStack.add(target);
					work.push({ id: target, edge: 0 });
				} else if (onStack.has(target)) low.set(frame.id, Math.min(at(frame.id, low), at(target, index)));
				continue;
			}
			work.pop();
			const parent = work[work.length - 1];
			if (parent !== undefined) low.set(parent.id, Math.min(at(parent.id, low), at(frame.id, low)));
			if (at(frame.id, low) !== at(frame.id, index)) continue;
			for (;;) {
				const member = stack.pop();
				if (member === undefined) break;
				onStack.delete(member);
				component.set(member, components);
				if (member === frame.id) break;
			}
			components += 1;
		}
	}
	return component;
}

/** Returns the place of each record of `items` in the threads of the page, by its id, in the order of the page. */
export function spanningForest<T>(items: readonly T[], { idOf, parentsOf, timeOf }: TForestReading<T>): Map<string, TForestNode<T>> {
	const onPage = new Set(items.map(idOf));
	const byId = new Map(items.map((item) => [idOf(item), item]));
	const ids = items.map(idOf);
	const own = new Map(items.map((item) => [idOf(item), distinctEdges(parentsOf(item))]));
	const edgesOf = (id: string): readonly TParentEdge[] => heldUnder(own, id);
	const itemOf = (id: string): T => {
		const held = byId.get(id);
		if (held === undefined) throw new Error(`the forest reads ${id}, which the page doesn't hold`);
		return held;
	};
	const candidates = new Map(ids.map((id) => [id, edgesOf(id).filter((edge) => edge.id !== id && onPage.has(edge.id))]));
	const candidatesOf = (id: string): readonly TParentEdge[] => heldUnder(candidates, id);
	const component = componentsOf(ids, new Map(ids.map((id) => [id, candidatesOf(id).map((edge) => edge.id)])));
	const componentOf = (id: string): number => {
		const held = component.get(id);
		if (held === undefined) throw new Error(`the forest doesn't hold the component of ${id}`);
		return held;
	};
	const members = new Map<number, string[]>();
	for (const id of ids) appendUnder(members, componentOf(id), id);
	const parent = new Map<string, TParentEdge>();
	for (const group of members.values()) {
		const own = new Set(group);
		const distance = new Map<string, number>();
		for (const id of group) {
			const leading = candidatesOf(id).find((edge) => !own.has(edge.id));
			if (leading === undefined) continue;
			parent.set(id, leading);
			distance.set(id, 0);
		}
		if (distance.size === 0) {
			const oldest = [...group].sort((a, b) => timeOf(itemOf(a)).localeCompare(timeOf(itemOf(b))) || a.localeCompare(b))[0];
			if (oldest !== undefined) distance.set(oldest, 0);
		}
		// Each record of the component takes as its parent the first of its records in the component one step closer to where it leads out.
		const reaching = new Map<string, string[]>();
		for (const id of group) for (const edge of candidatesOf(id)) if (own.has(edge.id)) appendUnder(reaching, edge.id, id);
		let layer = [...distance.keys()];
		for (let depth = 1; layer.length > 0; depth += 1) {
			const reached = new Set<string>();
			for (const id of layer) for (const child of heldUnder(reaching, id)) if (!distance.has(child)) reached.add(child);
			for (const child of reached) {
				distance.set(child, depth);
				const closer = candidatesOf(child).find((edge) => own.has(edge.id) && distance.get(edge.id) === depth - 1);
				if (closer !== undefined) parent.set(child, closer);
			}
			layer = [...reached];
		}
	}
	return new Map(
		ids.map((id) => {
			const spanningParent = parent.get(id);
			const others = edgesOf(id).filter((edge) => edge !== spanningParent);
			const node: TForestNode<T> = {
				item: itemOf(id),
				id,
				...(spanningParent === undefined ? {} : { spanningParent }),
				offPageParents: others.filter((edge) => !onPage.has(edge.id)),
				crossParents: others.filter((edge) => onPage.has(edge.id) && edge.id !== id && componentOf(edge.id) !== componentOf(id)),
				cycleParents: others.filter((edge) => edge.id === id || (onPage.has(edge.id) && componentOf(edge.id) === componentOf(id))),
			};
			return [id, node];
		}),
	);
}

/** The depth past which a thread doesn't indent further. */
export const MAX_INDENT_DEPTH = 5;

/** A record's row in the threads: its place, its depth and the depth it indents to, how far past that it is, whether each ancestor's
 *  rail continues past it, and its descendants, which a collapsed record hides. */
export type TThreadRow<T> = TForestNode<T> & {
	depth: number;
	visualDepth: number;
	overflowDepth: number;
	ancestorRails: boolean[];
	hasChildren: boolean;
	descendantCount: number;
	collapsed: boolean;
};

/** Returns the rows of `forest` in the order a reader reads its threads: each root in the order of the page, each followed by its
 *  replies, each in the order of the page, under each record that isn't collapsed. A thread indents to `maxIndent` at most. */
export function threadRows<T>(forest: ReadonlyMap<string, TForestNode<T>>, collapsed: ReadonlySet<string>, maxIndent: number): TThreadRow<T>[] {
	const children = new Map<string, TForestNode<T>[]>();
	const roots: TForestNode<T>[] = [];
	for (const node of forest.values()) {
		const parent = node.spanningParent?.id;
		if (parent === undefined) roots.push(node);
		else appendUnder(children, parent, node);
	}
	const childrenOf = (id: string): readonly TForestNode<T>[] => heldUnder(children, id);
	// Each record's descendants, counted from the deepest record up, so a long thread doesn't exhaust the stack.
	const descendants = new Map<string, number>();
	const order: TForestNode<T>[] = [];
	for (const pending = [...roots]; pending.length > 0; ) {
		const node = pending.pop();
		if (node === undefined) break;
		order.push(node);
		pending.push(...childrenOf(node.id));
	}
	for (const node of order.reverse())
		descendants.set(
			node.id,
			childrenOf(node.id).reduce((sum, child) => sum + 1 + countOf(child), 0),
		);
	function countOf(node: TForestNode<T>): number {
		const held = descendants.get(node.id);
		if (held === undefined) throw new Error(`the threads count the descendants of ${node.id} before its replies`);
		return held;
	}
	const rows: TThreadRow<T>[] = [];
	const work: Array<{ node: TForestNode<T>; depth: number; rails: boolean[] }> = roots.map((node) => ({ node, depth: 0, rails: [] })).reverse();
	while (work.length > 0) {
		const next = work.pop();
		if (next === undefined) break;
		const { node, depth, rails } = next;
		const own = heldUnder(children, node.id);
		const isCollapsed = collapsed.has(node.id);
		rows.push({
			...node,
			depth,
			visualDepth: Math.min(depth, maxIndent),
			overflowDepth: Math.max(0, depth - maxIndent),
			ancestorRails: rails,
			hasChildren: own.length > 0,
			descendantCount: countOf(node),
			collapsed: isCollapsed,
		});
		if (isCollapsed) continue;
		for (let at = own.length - 1; at >= 0; at -= 1) {
			const child = own[at];
			// A card draws the rails of its first `maxIndent` ancestors, so the rails stop there, and a long thread reads in linear time.
			if (child !== undefined) work.push({ node: child, depth: depth + 1, rails: rails.length < maxIndent ? [...rails, at < own.length - 1] : rails });
		}
	}
	return rows;
}
