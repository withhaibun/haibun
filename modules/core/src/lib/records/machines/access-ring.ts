import type { AccessLevel } from "../../domains/resources.js";
import { isReadable, type TReadable } from "../../domains/readable.js";
import { ACCESS_KIND, ACCESS_SCOPE, type TAccessEntry, type TAccessScope, type THeldAccess } from "../domains/access-ring.js";

/** The kinds of access each scope reads. */
const SCOPE_KINDS: Record<TAccessScope, readonly TAccessEntry["kind"][]> = {
	[ACCESS_SCOPE.both]: Object.values(ACCESS_KIND),
	[ACCESS_SCOPE.reads]: [ACCESS_KIND.read],
	[ACCESS_SCOPE.writes]: [ACCESS_KIND.write],
};

/** An access as its level's buffer holds it, with its place among the accesses of every level, which no reader is given. */
type TPlaced = { place: number; access: THeldAccess };

/**
 * The latest store reads and writes, in memory, so a read doesn't write to the database. Each level has its own circular buffer of `capacity` entries, so the
 * accesses of a narrower level don't remove those a reader of a broader one reads, which would tell it how many there were.
 */
export class AccessRing {
	private readonly levels = new Map<AccessLevel, { recorded: number; slots: TPlaced[] }>();
	private recorded = 0;

	constructor(private readonly capacity: number) {
		if (!Number.isInteger(capacity) || capacity <= 0) throw new Error(`AccessRing capacity must be a positive integer, got ${capacity}`);
	}

	/** Holds an entry, in place of its level's oldest where that level's buffer is full. */
	record(entry: TAccessEntry): void {
		const { recorded: serial, slots } = this.levels.get(entry.accessLevel) ?? { recorded: 0, slots: [] };
		slots[serial % this.capacity] = { place: this.recorded++, access: { ...entry, serial } };
		this.levels.set(entry.accessLevel, { recorded: serial + 1, slots });
	}

	/** Returns up to `limit` entries, newest first, from the optional `since` to the optional `until`, of `scope`, among the latest `capacity` entries of the records
	 *  `readable` states. An entry doesn't state its record's audience, so a read confined to an audience returns none of its confidential entries. */
	recent(opts: { limit: number; since?: number; until?: number; scope: TAccessScope; readable: TReadable<unknown, unknown> }): THeldAccess[] {
		const { limit, since = Number.NEGATIVE_INFINITY, until = Number.POSITIVE_INFINITY, scope, readable } = opts;
		const kinds = SCOPE_KINDS[scope];
		return [...this.levels.values()]
			.flatMap(({ slots }) => slots.filter(({ access }) => isReadable(readable, { level: access.accessLevel, label: access.label }, () => false)))
			.sort((one, other) => other.place - one.place)
			.slice(0, this.capacity)
			.map(({ access }) => access)
			.filter(({ at, kind }) => at >= since && at <= until && kinds.includes(kind))
			.slice(0, limit);
	}
}
