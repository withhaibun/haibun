/**
 * A reply tree: the items of a page, each under the item it replies to where that item is on the page. An item whose parent is off the
 * page is a root. Roots and replies keep the order of the page.
 */

/** An item and the branches of its replies. */
export type TReplyBranch<T> = { item: T; replies: TReplyBranch<T>[] };

/** Returns the reply tree of `items`, each named by `idOf` and replying to the item `parentOf` names. Each item is placed once. A cycle
 *  of replies is rooted at its first item on the page. */
export function replyTree<T>(items: readonly T[], idOf: (item: T) => string, parentOf: (item: T) => string | undefined): TReplyBranch<T>[] {
	const ids = new Set(items.map(idOf));
	const children = new Map<string, T[]>();
	const roots: T[] = [];
	for (const item of items) {
		const parent = parentOf(item);
		if (parent === undefined || parent === idOf(item) || !ids.has(parent)) {
			roots.push(item);
			continue;
		}
		const held = children.get(parent);
		children.set(parent, held === undefined ? [item] : [...held, item]);
	}
	const placed = new Set<string>();
	const branch = (item: T): TReplyBranch<T> => {
		placed.add(idOf(item));
		const replies = children.get(idOf(item));
		return { item, replies: replies === undefined ? [] : replies.filter((reply) => !placed.has(idOf(reply))).map(branch) };
	};
	const tree = roots.map(branch);
	for (const item of items) if (!placed.has(idOf(item))) tree.push(branch(item));
	return tree;
}
