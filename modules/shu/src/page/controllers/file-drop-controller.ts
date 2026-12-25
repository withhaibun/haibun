/**
 * Files a person drags from their computer onto a view. The view states whether it takes a drop now, and what it does with the
 * files. While files are over the view, or it keeps them, the view's element holds `SHU_ATTR.DROP`, which its styles mark, and
 * the page's live region says so. A drag that holds no file passes through, such as a column or a node a view moves, and a view
 * that takes a drop keeps it from the views that hold it.
 */
import type { ReactiveController } from "lit";
import { SHU_ATTR } from "../../domains/elements.js";
import { POLITENESS } from "../../domains/announcement.js";
import { announce } from "./announce-controller.js";
import type { TControllerHost } from "../components/controller-host.js";

/** What a drag of files from outside the browser states among its types. */
export const DRAGGED_FILES = "Files";
/** What a view's element states of a drop: files are over it, or it keeps those it was given. */
export const DROP_STATE = { over: "over", keeping: "keeping" } as const;

/** What the live region says while files are over a view, and once they are dropped. */
export const dropInvitedSaid = (target: string): string => `Drop the files to ${target}.`;
export const dropKeepingSaid = (count: number): string => `Keeping ${count} ${count === 1 ? "file" : "files"}.`;

export type TFileDrop = {
	/** Whether the view takes a drop now, which it doesn't where the page holds no step that keeps a file. */
	accepts: () => boolean;
	/** Keeps the dropped files, and shows each refusal itself. */
	take: (files: File[]) => Promise<void>;
	/** What a drop here does, as the live region says it after "Drop the files to". */
	target: string;
};

export class FileDropController implements ReactiveController {
	/** How many elements within the view the drag has entered and not left: a drag leaves one element as it enters the next. */
	#depth = 0;
	#keeping = 0;

	constructor(
		private readonly host: TControllerHost,
		private readonly drop: TFileDrop,
	) {
		host.addController(this);
	}

	hostConnected(): void {
		for (const [type, listener] of this.#listeners) this.host.addEventListener(type, listener);
	}

	hostDisconnected(): void {
		for (const [type, listener] of this.#listeners) this.host.removeEventListener(type, listener);
		this.#depth = 0;
		this.#mark();
	}

	#mark(): void {
		const state = this.#keeping > 0 ? DROP_STATE.keeping : this.#depth > 0 ? DROP_STATE.over : undefined;
		if (state === undefined) this.host.removeAttribute(SHU_ATTR.DROP);
		else this.host.setAttribute(SHU_ATTR.DROP, state);
	}

	/** Returns the drag's data where the view takes it, and keeps the event from the browser and from the views that hold this one. */
	#taken(event: Event): DataTransfer | undefined {
		const { dataTransfer } = event as DragEvent;
		if (dataTransfer === null || !dataTransfer.types.includes(DRAGGED_FILES) || !this.drop.accepts()) return undefined;
		event.preventDefault();
		event.stopPropagation();
		return dataTransfer;
	}

	readonly #listeners: ReadonlyArray<[string, (event: Event) => void]> = [
		[
			"dragenter",
			(event) => {
				if (this.#taken(event) === undefined) return;
				if (this.#depth++ === 0) announce({ text: dropInvitedSaid(this.drop.target), politeness: POLITENESS.polite });
				this.#mark();
			},
		],
		[
			"dragover",
			(event) => {
				const data = this.#taken(event);
				if (data !== undefined) data.dropEffect = "copy";
			},
		],
		[
			"dragleave",
			(event) => {
				if (this.#taken(event) === undefined) return;
				this.#depth = Math.max(0, this.#depth - 1);
				this.#mark();
			},
		],
		[
			"drop",
			(event) => {
				const data = this.#taken(event);
				if (data === undefined) return;
				this.#depth = 0;
				const files = [...data.files];
				if (files.length === 0) return this.#mark();
				this.#keeping++;
				this.#mark();
				announce({ text: dropKeepingSaid(files.length), politeness: POLITENESS.polite });
				void this.drop.take(files).finally(() => {
					this.#keeping--;
					this.#mark();
				});
			},
		],
	];
}
