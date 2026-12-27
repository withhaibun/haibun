/**
 * The titles of the records a graph view's groups name and the view doesn't draw, such as the worker a timeline heads a lane with.
 * Each is read once, the records of a type together through the graph query, and titled by the display-label rule its type declares.
 * A record is read again once a later quad of it is stated.
 */
import { AccessQuery } from "@haibun/core/lib/domains/resources.js";
import { MAX_REACHING_RECORDS, pageBound } from "@haibun/core/lib/quad-types.js";
import { EDGES_FIELD, type TIndividualWithEdges } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import { curieOf } from "@haibun/core/lib/records/domains/unit.js";
import { catalog } from "../../controllers/catalog-controller.js";
import { reportToRun } from "../../controllers/client-log-controller.js";
import { queryRead } from "../../controllers/read-controller.js";
import { linkedTitleOf, recordOf } from "../../controllers/record-controller.js";
import type { TGroupRecord } from "../derivations/grouping.js";

const SOURCE = "graph-group-titles";
const LOG_WARN = "warn";

export class GroupTitlesController {
	/** The time of each record read, by its typed CURIE, so a record is read once until a later quad of it is stated. */
	readonly #asked = new Map<string, number>();
	#titles: ReadonlyMap<string, string> = new Map();

	/** `onRead` runs once a read brought titles the view doesn't hold, so the view draws them. */
	constructor(private readonly onRead: () => void) {}

	/** The title of each record read, by its id, as another map once a read changes one. */
	get titles(): ReadonlyMap<string, string> {
		return this.#titles;
	}

	/** Reads each record of `records` that wasn't read at its stated time, of a type the catalog declares. */
	read(records: readonly TGroupRecord[]): void {
		const wanted = records.filter((record) => catalog().type(record.label)?.properties !== undefined && this.#asked.get(curieOf(record)) !== record.stated);
		for (const record of wanted) this.#asked.set(curieOf(record), record.stated);
		for (const label of new Set(wanted.map((record) => record.label))) {
			const ids = wanted.filter((record) => record.label === label).map((record) => record.id);
			for (let at = 0; at < ids.length; at += MAX_REACHING_RECORDS) void this.#readNamed(label, ids.slice(at, at + MAX_REACHING_RECORDS));
		}
	}

	async #readNamed(label: string, ids: string[]): Promise<void> {
		const through = catalog().type(label)?.titledBy?.through === true;
		const read = await queryRead({ label, named: ids, bound: pageBound(ids.length), accessLevel: AccessQuery.all, skipCount: true, ...(through ? { withEdges: ids.length } : {}) });
		if (!read.ok) {
			// Removed from the records read, so the next repaint reads them again.
			for (const id of ids) this.#asked.delete(curieOf({ label, id }));
			reportToRun(LOG_WARN, SOURCE, `the titles of the ${label} records that the graph's groups are named after could not be read: ${read.refusal.error}`);
			return;
		}
		const titles = new Map(this.#titles);
		for (const vertex of read.value.vertices) {
			const id = recordOf(vertex).id;
			titles.set(id, recordOf(vertex).titled(linkedTitleOf((vertex[EDGES_FIELD] ?? []) as TIndividualWithEdges["edges"])));
		}
		if ([...titles].every(([id, title]) => this.#titles.get(id) === title)) return;
		this.#titles = titles;
		this.onRead();
	}
}
