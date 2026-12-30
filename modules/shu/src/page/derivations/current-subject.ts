/**
 * The reads of the current-subject state: the scope and the entry the reader activated most recently, the record every
 * view dims around, and a scope's own entry.
 */
import { NOTE_LABEL } from "@haibun/core/lib/domains/resources.js";
import { namesRecord, type TEntry, type TRecord } from "../domains/current-subject.js";
import type { TScopeState, TSubjectState } from "../machines/current-subject.js";

/** The open scope activated most recently, with what it holds, or null where the open scopes don't have an entry. */
function newestOpen(state: TSubjectState): { scope: string; held: TScopeState } | null {
	let newest: { scope: string; held: TScopeState } | null = null;
	for (const scope of state.open) {
		const held = state.scopes[scope];
		if (held && (newest === null || held.stamp > newest.held.stamp)) newest = { scope, held };
	}
	return newest;
}

/** The open scope activated most recently, or null where the open scopes don't have an entry. */
export function activeScope(state: TSubjectState): string | null {
	const newest = newestOpen(state);
	return newest === null ? null : newest.scope;
}

/** The active entry: the entry of the open scope activated most recently. */
export function activeEntry(state: TSubjectState): TEntry | null {
	const newest = newestOpen(state);
	return newest === null ? null : newest.held.entry;
}

/** The record every view dims around and a following graph centres. */
export function currentSubject(state: TSubjectState): TRecord | null {
	return activeEntry(state)?.record ?? null;
}

/** A scope's own entry, open or not. */
export function scopeEntry(state: TSubjectState, scope: string): TEntry | null {
	return state.scopes[scope]?.entry ?? null;
}

/** Returns `entry` without `record`: null where the entry's record or its turn is that record, the entry with a bundle that doesn't name the record where its
 *  bundle named it, and the entry itself where it doesn't name the record. A turn is named by its question's Note. */
export function entryWithout(entry: TEntry, record: TRecord): TEntry | null {
	if ((entry.record?.id === record.id && entry.record.label === record.label) || (record.label === NOTE_LABEL && entry.turn === record.id)) return null;
	const patterns = entry.bundle.patterns.filter((pattern) => !namesRecord(pattern, record));
	return patterns.length === entry.bundle.patterns.length ? entry : { ...entry, bundle: { ...entry.bundle, patterns } };
}
