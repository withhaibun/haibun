/** What the views of a column follow of their pane. A pane holds thousands of elements, each reference among them, so one observer of its attributes tells them all, in place of one for each. */
import { SHU_ATTR } from "../../domains/elements.js";
import { pageObservers } from "../root.js";

/** The elements that follow each pane, and what ends the pane's observer. */
const followed = new Map<Element, { readers: Set<() => void>; end: () => void }>();

/** Calls `read` as `pane` collapses, opens, becomes the active pane or stops being it. Returns what ends that. */
export function watchColumn(pane: Element, read: () => void): () => void {
	const held = followed.get(pane) ?? follow(pane);
	held.readers.add(read);
	return () => {
		held.readers.delete(read);
		if (held.readers.size > 0 || followed.get(pane) !== held) return;
		held.end();
		followed.delete(pane);
	};
}

function follow(pane: Element): { readers: Set<() => void>; end: () => void } {
	const readers = new Set<() => void>();
	const held = { readers, end: pageObservers().attributes(pane, [SHU_ATTR.COLLAPSED, SHU_ATTR.ACTIVE], false, () => [...readers].forEach((read) => read())) };
	followed.set(pane, held);
	return held;
}
