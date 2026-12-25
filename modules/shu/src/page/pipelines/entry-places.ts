/**
 * Where a reader was at each entry of the browser's history. The browser returns an address on Back and Forward, and the page returns the rest of what the
 * reader left there: how far each pane was scrolled, what they set of a pane they closed since, and the pane that held the focus.
 *
 * An entry holds its own number alone, since the browser has moved to another entry by the time it reports Back or Forward, and a page can write only the
 * current one. The places of the entries are therefore the page's, and the current entry takes them all as the page leaves its document.
 */
import type { ICell } from "@haibun/core/lib/machines/cell.js";
import { HistoryEntrySchema, NO_PLACES, type THistoryEntry, type TPlaces } from "../domains/entry-places.js";
import type { TBrowserAddress } from "../ports.js";

/** What the entries' places are read from and written to: the browser's history, the places each pane returns to, and the panes as the reader sees them. */
type TEntryPlacesPorts = { address: Pick<TBrowserAddress, "hold" | "held" | "onLeave">; returned: ICell<TPlaces>; shown(): TPlaces };

export class EntryPlaces {
	readonly #ports: TEntryPlacesPorts;
	/** The number of the current entry. */
	#entry: number;
	readonly #left: Map<number, TPlaces>;
	/** Ends what the places follow. */
	readonly stop: () => void;

	constructor(ports: TEntryPlacesPorts) {
		this.#ports = ports;
		const { entry, left } = this.#held() ?? { entry: 0, left: new Map() };
		this.#entry = entry;
		this.#left = new Map(left);
		// An entry the page opened holds its number, by which a return to it is told from an entry a link adds.
		ports.address.hold({ entry, left } satisfies THistoryEntry);
		this.#return(this.#left.get(entry));
		this.stop = ports.address.onLeave(() => {
			this.#keep();
			ports.address.hold({ entry: this.#entry, left: new Map(this.#left) } satisfies THistoryEntry);
		});
	}

	/** Keeps the places of the current entry, and returns what the entry the page adds after it holds. */
	next(): THistoryEntry {
		this.#keep();
		return this.#added();
	}

	/** Takes the entry the reader arrived at, before the page shows it: keeps the places of the entry they left, and returns them to the places they had left at
	 *  this one. An entry that a link or an edited address added starts from the page as it is. */
	arrived(): void {
		this.#keep();
		const held = this.#held();
		if (held === undefined) return this.#ports.address.hold(this.#added());
		this.#entry = held.entry;
		this.#return(this.#left.get(this.#entry));
	}

	#held(): THistoryEntry | undefined {
		return HistoryEntrySchema.safeParse(this.#ports.address.held()).data;
	}

	#keep(): void {
		this.#left.set(this.#entry, this.#ports.shown());
	}

	/** Numbers an entry added after the current one, which the browser puts in place of each entry that followed it. */
	#added(): THistoryEntry {
		this.#entry += 1;
		for (const entry of [...this.#left.keys()]) if (entry >= this.#entry) this.#left.delete(entry);
		this.#return(undefined);
		return { entry: this.#entry, left: new Map() };
	}

	#return(places: TPlaces | undefined): void {
		this.#ports.returned.set(places ?? NO_PLACES);
	}
}
