/** A browser's address and history held in memory, for a test of what the page reads and writes of them without a browser. */
import { HISTORY, type THistory } from "../page/domains/route.js";
import type { TBrowserAddress } from "../page/ports.js";

/** A history opened at `at`, whose browser refuses each write where `refusesWrites`, as one does for a page opened from a file. */
export class HeldHistory implements TBrowserAddress {
	/** Each write of an address, and how it wrote it. */
	readonly writes: Array<[THistory, string]> = [];
	readonly #entries: Array<{ at: URL; held: unknown }>;
	#current = 0;
	#arrived = (): void => undefined;
	#left = (): void => undefined;

	constructor(
		at: string,
		private readonly refusesWrites = false,
	) {
		this.#entries = [{ at: new URL(at), held: null }];
	}

	get #entry(): { at: URL; held: unknown } {
		return this.#entries[this.#current] as { at: URL; held: unknown };
	}

	origin = (): string => this.#entry.at.origin;
	at = (): URL => new URL(this.#entry.at);
	held = (): unknown => this.#entry.held;
	reload = (): void => undefined;

	push = (address: string, held: unknown): void => {
		this.writes.push([HISTORY.push, address]);
		if (!this.refusesWrites) this.#add(address, held);
	};

	replace = (address: string): void => {
		this.writes.push([HISTORY.replace, address]);
		if (!this.refusesWrites) this.#entry.at = new URL(address, this.#entry.at);
	};

	/** Holds a copy, as a browser does. */
	hold = (held: unknown): void => {
		if (!this.refusesWrites) this.#entry.held = structuredClone(held);
	};

	onArrival = (fn: () => void): (() => void) => {
		this.#arrived = fn;
		return () => void (this.#arrived = () => undefined);
	};

	onLeave = (fn: () => void): (() => void) => {
		this.#left = fn;
		return () => void (this.#left = () => undefined);
	};

	/** Leaves the current entry by `steps`, as Back and Forward do. */
	go(steps: number): void {
		this.#current += steps;
		this.#arrived();
	}

	/** Follows a link to `address`, or an address the reader edited, which adds an entry that holds nothing of the page's. */
	follow(address: string): void {
		this.#add(address, null);
		this.#arrived();
	}

	/** Leaves the page's document, as a reload does. The history stays. */
	leave(): void {
		this.#left();
	}

	#add(address: string, held: unknown): void {
		const at = new URL(address, this.#entry.at);
		this.#entries.splice(++this.#current, Number.POSITIVE_INFINITY, { at, held: structuredClone(held) });
	}
}
