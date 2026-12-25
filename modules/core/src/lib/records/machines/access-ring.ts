import type { AccessLevel } from "../../domains/resources.js";
import { isReadable, type TReadable } from "../../domains/readable.js";
import { ACCESS_KIND, ACCESS_SCOPE, type TAccessEntry, type TAccessScope, type THeldAccess } from "../domains/access-ring.js";

/**
 * Bounded circular buffer of recent store reads and writes. Overwrites the oldest slot once full so memory stays
 * constant without touching the database on reads.
 */
export class AccessRing {
	private readonly slots: Array<THeldAccess | undefined>;
	private next = 0;
	private filled = 0;
	private readonly recorded = new Map<AccessLevel, number>();

	constructor(private readonly capacity: number) {
		if (!Number.isInteger(capacity) || capacity <= 0) throw new Error(`AccessRing capacity must be a positive integer, got ${capacity}`);
		this.slots = new Array<THeldAccess | undefined>(capacity);
	}

	/** Appends an entry, overwriting the oldest slot when at capacity. */
	record(entry: TAccessEntry): void {
		const serial = this.recorded.get(entry.accessLevel) ?? 0;
		this.recorded.set(entry.accessLevel, serial + 1);
		this.slots[this.next] = { ...entry, serial };
		this.next = (this.next + 1) % this.capacity;
		if (this.filled < this.capacity) this.filled++;
	}

	/** Returns up to `limit` matching entries of the records `readable` states, newest first, from the optional `since` to the optional `until`, of `scope`. An entry
	 *  doesn't state its record's audience, so a read confined to an audience returns none of its private entries. */
	recent(opts: { limit: number; since?: number; until?: number; scope: TAccessScope; readable: TReadable<unknown> }): THeldAccess[] {
		const out: THeldAccess[] = [];
		for (let offset = 1; offset <= this.filled && out.length < opts.limit; offset++) {
			const idx = (this.next - offset + this.capacity) % this.capacity;
			const entry = this.slots[idx];
			if (entry === undefined) continue;
			if (!isReadable(opts.readable, { level: entry.accessLevel, label: entry.label }, () => false)) continue;
			if (opts.since !== undefined && entry.at < opts.since) continue;
			if (opts.until !== undefined && entry.at > opts.until) continue;
			if (opts.scope === ACCESS_SCOPE.reads && entry.kind !== ACCESS_KIND.read) continue;
			if (opts.scope === ACCESS_SCOPE.writes && entry.kind !== ACCESS_KIND.write) continue;
			out.push(entry);
		}
		return out;
	}
}
