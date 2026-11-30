/**
 * The strongly connected components of a directed graph (Tarjan, 1972), in O(nodes + edges): each set of nodes that reach one another
 * along the edges. A node that isn't on a cycle is a component of its own. The walk is iterative, so a long chain doesn't exhaust the
 * call stack.
 */
import { valueAt } from "../../domains/item-at.js";

/** Returns the components of the graph whose nodes are `nodes` and whose edges lead from a node to each of `successors(node)`, in
 *  the order that puts each component after every component it reaches, so a caller that reads them in order has read what each
 *  one reaches before it. A successor outside `nodes` is left out. */
export function stronglyConnected(nodes: readonly string[], successors: (node: string) => readonly string[]): string[][] {
	const held = new Set(nodes);
	const index = new Map<string, number>();
	const low = new Map<string, number>();
	const onStack = new Set<string>();
	const stack: string[] = [];
	const components: string[][] = [];
	const lowOf = (node: string): number => valueAt(low, node, "the low link of a node");
	for (const root of nodes) {
		if (index.has(root)) continue;
		// Each frame is a node and the successors it has yet to follow.
		const frames: { node: string; next: string[] }[] = [];
		const enter = (node: string): void => {
			index.set(node, index.size);
			low.set(node, index.size - 1);
			stack.push(node);
			onStack.add(node);
			frames.push({ node, next: successors(node).filter((successor) => held.has(successor)) });
		};
		enter(root);
		for (let frame = frames.at(-1); frame !== undefined; frame = frames.at(-1)) {
			const successor = frame.next.pop();
			if (successor !== undefined) {
				if (!index.has(successor)) enter(successor);
				else if (onStack.has(successor)) low.set(frame.node, Math.min(lowOf(frame.node), valueAt(index, successor, "the index of a node")));
				continue;
			}
			frames.pop();
			const parent = frames.at(-1);
			if (parent !== undefined) low.set(parent.node, Math.min(lowOf(parent.node), lowOf(frame.node)));
			if (lowOf(frame.node) !== valueAt(index, frame.node, "the index of a node")) continue;
			const component: string[] = [];
			for (let member = stack.pop(); member !== undefined; member = stack.pop()) {
				onStack.delete(member);
				component.push(member);
				if (member === frame.node) break;
			}
			components.push(component);
		}
	}
	return components;
}
