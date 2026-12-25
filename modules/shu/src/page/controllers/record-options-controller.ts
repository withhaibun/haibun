/**
 * RecordOptionsController: the records a view's pickers offer, by their type. Each type has one read (`TypeRecordsController`), which starts once
 * the view has drawn a picker that offers its records and which every picker of the type shares.
 */
import type { ReactiveController, ReactiveControllerHost } from "lit";
import type { TComboboxOption } from "../../domains/schemas.js";
import type { LoadController } from "./load-controller.js";
import type { TTypeRecords } from "./read-controller.js";
import { idOf, instanceLabel } from "./record-controller.js";
import { TypeRecordsController } from "./type-records-controller.js";

/** Returns the options a picker offers for records: each record by its title, with its id as its value. */
const optionsOf = ({ records }: TTypeRecords): TComboboxOption[] =>
	records.map(({ type, row }) => ({ value: idOf(row), label: instanceLabel(row), secondary: type, details: JSON.stringify(row, null, 2) }));

/** The records of one type a picker offers: its options, none before the read ends, the words they were found for, how many records match them, the
 *  read, whose refusal the picker shows, and the search of the words a reader types. */
export type TRecordOptions = {
	readonly options: TComboboxOption[];
	readonly found: string;
	readonly matched: number;
	readonly read: LoadController<TTypeRecords>;
	readonly search: (words: string) => void;
};

/** The options of a type whose records haven't been read, one list so a picker that waits isn't given another at each render. */
const NONE_READ: TComboboxOption[] = [];

export class RecordOptionsController implements ReactiveController {
	readonly #reads = new Map<string, TypeRecordsController>();
	/** The options of what each read returned, so a picker is given one list for it at each render. */
	readonly #options = new WeakMap<TTypeRecords, TComboboxOption[]>();

	constructor(private readonly host: ReactiveControllerHost) {
		host.addController(this);
	}

	/** Returns the records of `type` as a picker offers them. The first ask starts their read once the view has drawn. */
	of(type: string): TRecordOptions {
		const records = this.#reads.get(type) ?? this.#readOf(type);
		const { page } = records.read;
		return {
			options: page === undefined ? NONE_READ : this.#optionsOf(page),
			found: page === undefined ? "" : page.words,
			matched: page === undefined ? 0 : page.matched,
			read: records.read,
			search: (words) => records.search(words),
		};
	}

	#optionsOf(page: TTypeRecords): TComboboxOption[] {
		const held = this.#options.get(page) ?? optionsOf(page);
		this.#options.set(page, held);
		return held;
	}

	#readOf(type: string): TypeRecordsController {
		const records = new TypeRecordsController(this.host, () => [type], "the records a picker offers");
		this.#reads.set(type, records);
		return records;
	}

	hostUpdated(): void {
		for (const { read } of this.#reads.values()) if (read.pending) void read.run();
	}
}
