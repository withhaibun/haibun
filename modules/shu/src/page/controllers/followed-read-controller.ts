/**
 * FollowedReadController: a read about what a view follows, such as the record it shows, made once for each thing the view follows, and again
 * where that thing is read again. The view states what it follows at each update, so an update that leaves it unchanged reads nothing, and a view
 * that follows nothing holds nothing read.
 */
import type { ReactiveControllerHost } from "lit";
import type { TCallOutcome } from "../pipelines/call-step.js";
import { LoadController } from "./load-controller.js";
import type { TTakesWindow } from "./selection-controller.js";

export class FollowedReadController<F, T> extends LoadController<T | undefined> {
	#followed: F | undefined;
	/** The read that returned what the view follows, compared by identity. */
	#from: object | undefined;

	/** `read` reads about what the view follows, `ended` is what the view does as each read ends, and `takesWindow` whether the read selects by the
	 *  page's window of time, as `LoadController` states them. */
	constructor(host: ReactiveControllerHost, read: (followed: F, signal: AbortSignal) => Promise<TCallOutcome<T>>, ended?: () => void, takesWindow?: TTakesWindow) {
		super(host, async (signal) => (this.#followed === undefined ? { ok: true, value: undefined } : await read(this.#followed, signal)), ended, takesWindow);
	}

	/** Follows `followed`, or nothing where it is undefined, and reads about it where the view didn't follow it. `from` is the read that returned what
	 *  the view follows, where a read did, so the same record of another read is read about again, in its turn among the page's live reads. */
	async follow(followed: F | undefined, from?: object): Promise<void> {
		const readAgain = from !== this.#from;
		this.#from = from;
		if (JSON.stringify(followed) !== JSON.stringify(this.#followed)) {
			this.#followed = followed;
			if (followed === undefined) this.hold(undefined);
			else await this.run();
		} else if (readAgain && followed !== undefined) this.reread();
	}
}
