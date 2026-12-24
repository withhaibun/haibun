/**
 * RecordOptionsController: the records a view's pickers offer, by their type. Each type has one read, which starts once the view has drawn a picker
 * that offers its records and which every picker of the type shares. The records are read again as the page's stream reports a record of the
 * type written, as another access level is chosen, and where a reader retries a refused read.
 */
import type { ReactiveController, ReactiveControllerHost } from "lit";
import type { TGraphQueryResult } from "@haibun/core/lib/steps/domains/quad-types.js";
import type { TComboboxOption } from "../../domains/schemas.js";
import { typesOfGroups } from "../graph/derivations/graph-filter.js";
import { typeGroups } from "./catalog-controller.js";
import { LoadController } from "./load-controller.js";
import { listRecords } from "./read-controller.js";
import { idOf, instanceLabel } from "./record-controller.js";
import { TypeChangesController } from "./type-changes-controller.js";

/** Returns the options a picker offers for the records of `type`: each record by its title, with its id as its value. */
const optionsOf = (type: string, { vertices }: TGraphQueryResult): TComboboxOption[] =>
	vertices.map((record) => ({ value: idOf(record), label: instanceLabel(record), secondary: type, details: JSON.stringify(record, null, 2) }));

/** The records of one type a picker offers: its options, none before the read ends, and the read, whose refusal the picker shows. */
export type TRecordOptions = { readonly options: TComboboxOption[]; readonly read: LoadController<TComboboxOption[]> };

/** The options of a type whose records haven't been read, one list so a picker that waits isn't given another at each render. */
const NONE_READ: TComboboxOption[] = [];

export class RecordOptionsController implements ReactiveController {
	readonly #reads = new Map<string, LoadController<TComboboxOption[]>>();

	constructor(private readonly host: ReactiveControllerHost) {
		host.addController(this);
		// The records of a configuration or instrumentation type are written by the reads themselves, so following one would read again for each read.
		new TypeChangesController(
			host,
			() => {
				const heldBack = typesOfGroups(typeGroups());
				return new Set([...this.#reads.keys()].filter((type) => !heldBack.has(type)));
			},
			(changed) => {
				for (const type of changed) this.#reads.get(type)?.reread();
			},
		);
	}

	/** Returns the records of `type` as a picker offers them. The first ask starts their read once the view has drawn. */
	of(type: string): TRecordOptions {
		const read = this.#reads.get(type) ?? this.#readOf(type);
		return { options: read.page ?? NONE_READ, read };
	}

	#readOf(type: string): LoadController<TComboboxOption[]> {
		const read = new LoadController(this.host, async () => {
			const listed = await listRecords(type, `the records of ${type} a picker offers`);
			return listed.ok ? { ok: true as const, value: optionsOf(type, listed.value) } : listed;
		});
		this.#reads.set(type, read);
		return read;
	}

	hostUpdated(): void {
		for (const read of this.#reads.values()) if (read.pending) void read.run();
	}
}
