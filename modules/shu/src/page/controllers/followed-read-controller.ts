/**
 * FollowedReadController: a read about what a view follows, such as the record it shows, made once for each thing the view follows. The view states
 * what it follows at each update, so an update that leaves it unchanged reads nothing, and a view that follows nothing holds nothing read.
 */
import type { ReactiveControllerHost } from "lit";
import type { TCallOutcome } from "../pipelines/call-step.js";
import { LoadController } from "./load-controller.js";

export class FollowedReadController<F, T> extends LoadController<T | undefined> {
	#followed: F | undefined;

	/** `read` reads about what the view follows, and `ended` is what the view does as each read ends, as `LoadController` states it. */
	constructor(host: ReactiveControllerHost, read: (followed: F) => Promise<TCallOutcome<T>>, ended?: () => void) {
		super(host, async () => (this.#followed === undefined ? { ok: true, value: undefined } : await read(this.#followed)), ended);
	}

	/** Follows `followed`, or nothing where it is undefined, and reads about it where the view didn't follow it. */
	async follow(followed: F | undefined): Promise<void> {
		if (JSON.stringify(followed) === JSON.stringify(this.#followed)) return;
		this.#followed = followed;
		if (followed === undefined) this.hold(undefined);
		else await this.run();
	}
}
