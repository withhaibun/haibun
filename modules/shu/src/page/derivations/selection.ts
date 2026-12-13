/**
 * The text a reader has selected, read of the tree that holds it. A shadow root keeps its own selection where the browser supports
 * that, since `window.getSelection()` retargets a selection inside one to the shadow host and so loses the nodes within it; a root
 * without that support falls through to its host's root, and the window's own selection is read last.
 */

/** The selection a root states where it keeps one of its own, which is collapsed when its text holds no selection. */
type TSelectionRoot = (Document | ShadowRoot | DocumentFragment) & { getSelection?: () => Selection | null };

/** Returns the selection the browser holds for `node`: the innermost root that keeps a selection of its own and holds a passage, else
 *  the window's own, or null where the page has no selection at all. */
export function selectionWithin(node: Node): Selection | null {
	let root: Node | null = node.getRootNode();
	while (root !== null) {
		const held = (root as TSelectionRoot).getSelection?.();
		if (held !== null && held !== undefined && held.rangeCount > 0 && !held.isCollapsed) return held;
		root = root instanceof ShadowRoot ? root.host.getRootNode() : null;
	}
	return typeof window === "undefined" ? null : window.getSelection();
}
