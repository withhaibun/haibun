/**
 * The page's live reads: each read the page makes again because the event stream reported a change of what it shows. The pages that follow a site
 * share its store with the steps that write to it, so a page that read again at each write would slow the writes it follows. The page makes one live
 * read at a time, in the order the changes came, and then leaves the store alone for `REST_PER_READ` times as long as that read took. So a page's
 * live reads take at most one part in `1 + REST_PER_READ` of the store's time, however many views follow it, however long each read takes and however
 * often the store is written. A read a reader asks for, such as an open, a search or a sort, isn't a live read, and starts at once.
 */
import type { TClock, TLiveRead, TLiveReads } from "../ports.js";

/** How long a change waits for the rest of its burst before it is read, in milliseconds, since one record arrives as several writes. */
export const BURST_MS = 250;

/** How many times as long as a live read took the page waits before it starts the next. */
export const REST_PER_READ = 3;

export class LiveReads implements TLiveReads {
	/** The reads that wait for their turn, in the order their changes came, each with the instant the burst of its change ends. */
	readonly #waiting = new Map<TLiveRead, number>();
	/** The instant the rest after the last read ends. */
	#rested = 0;
	/** Whether a live read is under way. */
	#reading = false;
	/** Cancels the next turn, while one is set. */
	#cancelTurn: (() => void) | undefined;

	constructor(private readonly clock: TClock) {}

	again(read: TLiveRead): void {
		if (!this.#waiting.has(read)) this.#waiting.set(read, this.clock.elapsed() + BURST_MS);
		this.#setTurn();
	}

	withdraw(read: TLiveRead): boolean {
		return this.#waiting.delete(read);
	}

	/** Ends the page's live reads: a read that waits for its turn isn't made. */
	end(): void {
		this.#waiting.clear();
		this.#cancelTurn?.();
	}

	/** Sets the next turn at the end of the first waiting change's burst or of the rest after the last read, whichever is later. */
	#setTurn(): void {
		const [due] = this.#waiting.values();
		if (due === undefined || this.#reading || this.#cancelTurn !== undefined) return;
		this.#cancelTurn = this.clock.after(Math.max(0, Math.max(due, this.#rested) - this.clock.elapsed()), () => {
			this.#cancelTurn = undefined;
			void this.#turn();
		});
	}

	/** Makes the first waiting read whose burst has ended, and sets the turn after it. */
	async #turn(): Promise<void> {
		const [first] = this.#waiting;
		const began = this.clock.elapsed();
		// The read this turn was set for was withdrawn where the first to wait now is still in its burst.
		if (first === undefined || first[1] > began) return this.#setTurn();
		const [read] = first;
		this.#waiting.delete(read);
		this.#reading = true;
		try {
			await read();
		} finally {
			this.#reading = false;
			const ended = this.clock.elapsed();
			this.#rested = ended + (ended - began) * REST_PER_READ;
			this.#setTurn();
		}
	}
}
