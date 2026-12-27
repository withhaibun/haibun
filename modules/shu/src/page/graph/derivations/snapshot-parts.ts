/** The parts a snapshot is read in, and what the parts state together. */
import { GRAPH_RECORDS_MAX } from "@haibun/core/lib/domains/hypermedia.js";
import type { TCluster } from "@haibun/core/lib/quad-types.js";
import type { TTaskStatesRead } from "@haibun/core/lib/records/domains/task-state.js";
import { PART_RECORDS, type TSnapshotPart } from "../domains/snapshot.js";

/** Returns the part that follows `part` in a read of `perTypeLimit` records of each type, or undefined where `part` is the last: it filled no type, each
 *  type it filled is at the limit, or the graph holds as many records as a page draws. `sampled` holds the clusters `part` returned, and `held` those of the
 *  parts through it. */
export function followingPart(part: TSnapshotPart, sampled: readonly TCluster[], held: readonly TCluster[], perTypeLimit: number): TSnapshotPart | undefined {
	const types = sampled.filter(({ sampledCount }) => sampledCount >= part.perTypeLimit).map(({ type }) => type);
	const offset = part.offset + part.perTypeLimit;
	const room = GRAPH_RECORDS_MAX - held.reduce((sum, { sampledCount }) => sum + sampledCount, 0);
	const each = Math.min(perTypeLimit - offset, Math.floor(room / types.length), Math.ceil(PART_RECORDS / types.length));
	return types.length === 0 || each < 1 ? undefined : { perTypeLimit: each, offset, types };
}

/** Returns the task states of two reads, those of `after` where both state a record's, or the refusal of the one that was refused. */
export function joinedTaskStates(before: TTaskStatesRead | undefined, after: TTaskStatesRead | undefined): TTaskStatesRead | undefined {
	if (before === undefined || after === undefined || "refused" in after) return after ?? before;
	if ("refused" in before) return before;
	return { tasks: [...new Map([...before.tasks, ...after.tasks].map((task) => [task.id, task])).values()] };
}

/** How many records a read has read, of how many it is to read. */
export type TReadSoFar = { read: number; of: number };

/** Returns how far a read of `perTypeLimit` records of each type is, which has read what `clusters` sample. */
export function readSoFar(clusters: readonly TCluster[], perTypeLimit: number): TReadSoFar {
	const sampled = clusters.filter(({ sampledCount }) => sampledCount > 0);
	const read = sampled.reduce((sum, { sampledCount }) => sum + sampledCount, 0);
	return {
		read,
		of: Math.min(
			GRAPH_RECORDS_MAX,
			sampled.reduce((sum, { sampledCount, totalCount }) => sum + Math.max(sampledCount, Math.min(perTypeLimit, totalCount)), 0),
		),
	};
}
