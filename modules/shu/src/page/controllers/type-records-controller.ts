/**
 * TypeRecordsController: the records of one or more types, for a view that offers or lists them: the first window of them, and what the store finds
 * for the words a reader types, once they stop typing. A later search ends an earlier one, and the records are read again as the page's stream
 * reports a record of a type written, as another access level is chosen, and where a reader retries a refused read.
 */
import type { ReactiveController, ReactiveControllerHost } from "lit";
import { typesOfGroups } from "../graph/derivations/graph-filter.js";
import { catalog } from "./catalog-controller.js";
import { ClockController, SEARCH_DEBOUNCE_MS } from "./clock-controller.js";
import { LoadController } from "./load-controller.js";
import { linkVocabulary, typeRecords, type TTypeRecords } from "./read-controller.js";
import { TypeChangesController } from "./type-changes-controller.js";

/** The name of the search's trailing pause. */
const SEARCH = "type-records-search";

export class TypeRecordsController implements ReactiveController {
	readonly read: LoadController<TTypeRecords>;
	readonly #clock: ClockController;
	/** What the reader typed, which the next read searches for. */
	#words = "";
	/** The types the last read read, none before the first read. */
	#readTypes: readonly string[] = [];

	/** `types` returns the types to read, as each read starts, and `why` states the read. */
	constructor(host: ReactiveControllerHost, types: () => readonly string[], why: string) {
		host.addController(this);
		this.#clock = new ClockController(host);
		this.read = new LoadController(host, (signal) => {
			this.#readTypes = types();
			return typeRecords(this.#readTypes, this.#words, `${why} of ${this.#readTypes.join(", ")}`, signal);
		});
		// The records of a configuration or instrumentation type are written by the reads themselves, so following one would read again for each read.
		new TypeChangesController(
			host,
			() => {
				const heldBack = typesOfGroups(catalog().groups);
				return new Set(this.#readTypes.filter((type) => !heldBack.has(type)));
			},
			() => this.read.reread(),
		);
	}

	hostDisconnected(): void {
		this.#clock.cancel(SEARCH);
	}

	/** Searches for `typed` once the reader stops typing, and reads the first window again at once where they cleared it. What the view shows
	 *  stays until the search ends. */
	search(typed: string): void {
		const words = typed.trim();
		this.#clock.cancel(SEARCH);
		if (words === this.#words) return;
		const searched = (): void => {
			this.#words = words;
			void this.read.refresh();
		};
		if (words === "") searched();
		else
			this.#clock.trailing(SEARCH, SEARCH_DEBOUNCE_MS, () => {
				if (this.#finds()) searched();
			});
	}

	// C-DECISION: a search is sent only where it can find a record the view doesn't hold. Where the first window is every record of the types, the
	// view's own filter finds them. The records of an instrumentation type are searched by no one, as link completion's search leaves them out, so a
	// store that doesn't search text isn't sent one for them, and a person states such a record by its id.
	#finds(): boolean {
		const { page } = this.read;
		if (page !== undefined && page.words === "" && page.records.length >= page.matched) return false;
		return this.#readTypes.some((type) => linkVocabulary().typeOf(type)?.instrumentation !== true);
	}
}
