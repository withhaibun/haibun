/** A drag as a test dispatches it on an element: jsdom has no DragEvent, so the event holds its data as a property. */
import { DRAGGED_FILES } from "../page/controllers/file-drop-controller.js";

/** Dispatches the drag event `type` on `target`, holding `files`, whose data states `types`, and returns the event and its data. */
export function drag(target: EventTarget, type: string, files: File[] = [], types: readonly string[] = [DRAGGED_FILES]) {
	const dataTransfer = { types, files, dropEffect: "none" };
	const event = Object.assign(new Event(type, { bubbles: true, cancelable: true, composed: true }), { dataTransfer });
	target.dispatchEvent(event);
	return { event, dataTransfer };
}
