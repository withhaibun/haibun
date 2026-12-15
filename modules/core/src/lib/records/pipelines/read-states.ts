/**
 * The read of what a record's read states beside its fields and edges: its staleness, its held correction and its task states to the call
 * in force, each read in one bounded read over the record, as a page of records reads them over the page.
 */
import { correctionRead, stalenessRead, type TCorrectionRead, type TStaleness } from "../domains/individual-with-edges.js";
import { curieOf, type TRecordName } from "../domains/unit.js";
import { correctionsOfRecords } from "./corrections.js";
import { staleOfRecords, type TStaleRecordsPorts } from "./stale-reads.js";
import { readTaskStates, taskTypes } from "./task-states.js";
import type { TTaskStatesRead } from "../domains/task-state.js";

/** `read`, the read of `record`, with its staleness, its held correction and its task states to the call in force. A record whose type states
 *  no actionStatus holds no task, so its read states none. */
export async function withReadStates<T extends object>(
	ports: TStaleRecordsPorts,
	record: TRecordName,
	read: T,
): Promise<T & { stale: TStaleness; corrected: TCorrectionRead; taskStates: TTaskStatesRead }> {
	const [stale, corrections, taskStates] = await Promise.all([
		staleOfRecords(ports, [record]),
		correctionsOfRecords(ports, [record]),
		taskTypes(ports.domains).has(record.label) ? readTaskStates(ports, [{ persistedAs: record.label, id: record.id }]) : { tasks: [] },
	]);
	return { ...read, stale: stalenessRead(stale.get(curieOf(record))), corrected: correctionRead(corrections.get(curieOf(record))), taskStates };
}
