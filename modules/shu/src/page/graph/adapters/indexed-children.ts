/**
 * The children of the object that holds the graph's nodes and links. The library takes each out by itself, and three.js looks for each in the list of them all, so taking tens of thousands out, as a type
 * leaves or the nodes are built again, held the page for as long as their number squared. Their order means nothing here, since a mark's own render order decides what draws over it.
 */
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import type { TParent } from "../ports.js";

/** Has `parent` take a child out by the place it holds it at, with its last child put there, where three.js would look for it in the list. */
export function indexChildren<T extends object>(parent: TParent<T>): void {
	const places = new WeakMap<T, number>(parent.children.map((child, place) => [child, place]));
	const [add, remove] = [parent.add.bind(parent), parent.remove.bind(parent)];
	parent.add = (...objects) => {
		for (const object of objects) {
			add(object);
			places.set(object, parent.children.length - 1);
		}
		return parent;
	};
	parent.remove = (...objects) => {
		for (const object of objects) {
			const { children } = parent;
			const place = places.get(object);
			if (place === undefined || children[place] !== object) {
				remove(object);
				continue;
			}
			const last = itemAt(children, children.length - 1);
			children[place] = last;
			places.set(last, place);
			children.pop();
			places.delete(object);
			// three.js takes the child out of a list of its own, and states to both that it did.
			parent.children = [object];
			remove(object);
			parent.children = children;
		}
		return parent;
	};
}
