/**
 * The changes that made a record stale, as its read states them, read for the links its view holds: what became of each record a link names
 * since the record was written.
 */
import { recordKey } from "@haibun/core/lib/records/domains/unit.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import type { TRecordChange, TStaleness } from "@haibun/core/lib/records/domains/individual-with-edges.js";

/** The changes `stale` states, the latest first, or none where the record reads as current or its read didn't read them. */
export const changesOf = (stale: TStaleness | undefined): readonly TRecordChange[] => (stale !== undefined && "changes" in stale ? (stale.changes ?? []) : []);

/** The record a change is read as: the one that the changed record annotates, as the record that a tagging adds to a collection, and otherwise the changed record. */
export const changedRecord = ({ record, about }: TRecordChange): TIndividualAddress => about ?? record;

/** What became of each record that `changes` names, by `recordKey`: its latest change. */
export const changedRecords = (changes: readonly TRecordChange[]): ReadonlyMap<string, TRecordChange["change"]> =>
	new Map(
		// The changes are the latest first, and a map keeps the last entry of a key.
		[...changes].reverse().map((change) => {
			const { persistedAs, id } = changedRecord(change);
			return [recordKey({ label: persistedAs, id }), change.change];
		}),
	);
