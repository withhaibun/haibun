/** Work that a view does in parts, each most of a frame long, so the browser shows what each part drew and takes the reader's input between them. */
import { pageClock } from "../root.js";

/** How long a part runs: most of a frame at 60 frames a second. */
const PART_MS = 12;

export class FrameParts {
	#started = pageClock().elapsed();

	/** Whether the part under way has run as long as a part does. */
	get spent(): boolean {
		return pageClock().elapsed() - this.#started >= PART_MS;
	}

	/** Settles as the next part starts, once the browser has had its turn. */
	async next(): Promise<void> {
		await new Promise<void>((resolve) => pageClock().after(0, resolve));
		this.#started = pageClock().elapsed();
	}
}
