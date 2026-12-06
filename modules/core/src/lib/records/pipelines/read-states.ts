/**
 * The read of what a record's read states beside its fields and edges: its staleness and its held correction to the call in force, each
 * read in one bounded read over the record, as a page of records reads them over the page.
 */
import { correctionRead, stalenessRead, type TCorrectionRead, type TStaleness } from "../domains/individual-with-edges.js";
import { curieOf, type TRecordName } from "../domains/unit.js";
import { correctionsOfRecords } from "./corrections.js";
import { staleOfRecords, type TStaleRecordsPorts } from "./stale-reads.js";

/** `read`, the read of `record`, with its staleness and its held correction to the call in force. */
export async function withReadStates<T extends object>(ports: TStaleRecordsPorts, record: TRecordName, read: T): Promise<T & { stale: TStaleness; corrected: TCorrectionRead }> {
	const [stale, corrections] = await Promise.all([staleOfRecords(ports, [record]), correctionsOfRecords(ports, [record])]);
	return { ...read, stale: stalenessRead(stale.get(curieOf(record))), corrected: correctionRead(corrections.get(curieOf(record))) };
}
