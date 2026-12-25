/**
 * Writes what a source states of a record: a person a message names, or a thing a text mentions. Every reader of the record reads the words written
 * into it, so a record held at a level read more widely than its source doesn't take the source's words. A store returns an edge to the
 * readers of both its records alone, so a record takes its edges whatever its level.
 */
import type { IQuadStore } from "../../steps/ports.js";
import { AccessQuery, readMoreWidely, statedLevel, type AccessLevel } from "../../domains/access-levels.js";
import { NODE_KEY, type TNode, type TRecordName } from "../domains/unit.js";
import { recordOf } from "./record-reads.js";
import { rereadAndRetry } from "./record-versions.js";

/** How many times a sourced write reads its record again after another write changed it since its read. */
const SOURCED_WRITE_ATTEMPTS = 3;

/** What a source states of a record: `words`, the fields that hold the source's text and when it was read, and `edges`, the record's edges. */
export type TSourced = { readonly words?: Readonly<Record<string, unknown>>; readonly edges?: Readonly<Record<string, unknown>> };

/** The level of a source, and the level a record it states is written at where the store doesn't hold the record. */
export type TSourceLevels = { readonly source: AccessLevel; readonly unheld: AccessLevel };

/** Whether the record `held` takes the words of a source at the level `source`: it isn't read more widely than the source. */
export const takesWords = (held: Readonly<Record<string, unknown>>, source: AccessLevel): boolean => !readMoreWidely(statedLevel(held.accessLevel), source);

/**
 * Writes what `stated` returns of the record `name`, for the record as the store holds it, or undefined where the caller doesn't read one, and
 * writes nothing where it states nothing. The record keeps the level it is held at. The write states the version it read, so a change of the
 * record's level between the read and the write has it read again. Returns the record's id.
 */
// C-DECISION: the words are left out without a refusal, since the source states them to its own readers and the record stays as its writers left it.
export function writeFromSource(
	store: Pick<IQuadStore, "readRecords" | "versionOf" | "update">,
	name: TRecordName,
	{ source, unheld }: TSourceLevels,
	stated: (held: Readonly<Record<string, unknown>> | undefined) => TSourced,
): Promise<string> {
	return rereadAndRetry(SOURCED_WRITE_ATTEMPTS, async () => {
		const version = await store.versionOf(name);
		const held = await recordOf(store, name.label, name.id, AccessQuery.all);
		const { words, edges } = stated(held);
		const written = { ...(held === undefined || takesWords(held, source) ? words : {}), ...edges };
		if (Object.keys(written).length === 0) return name.id;
		const node: TNode = { ...written, [NODE_KEY.type]: name.label, [NODE_KEY.id]: name.id, accessLevel: held === undefined ? unheld : statedLevel(held.accessLevel) };
		return await store.update(node, version);
	});
}
