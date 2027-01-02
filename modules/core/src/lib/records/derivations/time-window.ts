/** Derives which records a window of time holds: the conditions that place a record in it, which every store compares as it compares a read's filters. It also
 *  derives which records still hold: those that don't state when they were recalled. */
import { satisfies, type TSearchCondition } from "../../steps/domains/quad-types.js";
import { TIME_BASIS, WINDOW_BY, type TTimeWindow } from "../domains/time-window.js";
import type { TReadDeclaration, THeldRecord } from "./read-records.js";

/** The ids of the records of a type that a window's accesses name. */
export type TAccessed = (label: string) => ReadonlySet<string>;
/** What a window reads of a type's declaration: the fields that hold a record's valid time and the time it was generated. */
type TPlacedBy = Pick<TReadDeclaration, "validTimeField" | "created" | "recalled">;
/** One way a window holds a record: the record states none of `absent`, and satisfies each of `conditions`. */
export type TPlacing = { absent: readonly string[]; conditions: readonly TSearchCondition[] };
/** What a window holds of a type: the records its accesses name, or those that one of its placings holds. */
export type TWindowed = { ids: ReadonlySet<string> } | { placings: readonly TPlacing[] };

/** The refusal of a window of accesses over records whose accesses aren't recorded: those of a page's own copy of what a site served, and those core derives. */
export const UNACCESSED_WINDOW = "the accesses of these records aren't recorded, so a read can't select those accessed in a window. State a window by when they were written";

// C-DECISION: a record that states no valid time is placed by the time it was generated, so a window by valid time doesn't leave out a type or a record that
// states one time. A record that states neither is in no window, since a window that held it would state a time for it.
/** Returns what `window` holds of the type `label`. A record is placed by the first time it states: its valid time where the window's basis is that, and then the
 *  time it was generated. A type whose records state no time has no placing, so a window holds none of them. Throws for a window of accesses where none are recorded. */
export function windowed(window: TTimeWindow, label: string, declared: TPlacedBy | undefined, accessed: TAccessed | undefined): TWindowed {
	if (window.by !== WINDOW_BY.written) {
		if (accessed === undefined) throw new Error(UNACCESSED_WINDOW);
		return { ids: accessed(label) };
	}
	const { from, to } = window;
	const stated = window.basis === TIME_BASIS.valid ? [declared?.validTimeField, declared?.created] : [declared?.created];
	const fields = [...new Set(stated)].filter((field) => field !== undefined);
	return {
		placings: fields.map((predicate, at) => ({
			absent: fields.slice(0, at),
			conditions: [
				...(from === undefined ? [] : [{ predicate, operator: "gte" as const, value: from }]),
				...(to === undefined ? [] : [{ predicate, operator: "lte" as const, value: to }]),
			],
		})),
	};
}

/** Returns whether `window` holds a held record, for the stores that select their records in memory. */
export function inWindow(
	window: TTimeWindow,
	declarations: { of(label: string): TPlacedBy | undefined },
	accessed: TAccessed | undefined,
): (record: Pick<THeldRecord, "id" | "label" | "fields">) => boolean {
	const byType = new Map<string, TWindowed>();
	return ({ id, label, fields }) => {
		const held = byType.get(label) ?? windowed(window, label, declarations.of(label), accessed);
		byType.set(label, held);
		if ("ids" in held) return held.ids.has(id);
		const states = (field: string): boolean => fields[field] !== undefined && fields[field] !== null;
		return held.placings.some(({ absent, conditions }) => !absent.some(states) && conditions.every((condition) => satisfies(fields[condition.predicate], condition)));
	};
}

/** Returns whether a held record still holds: its type declares no field for when it stopped holding, or the record states none. For the stores that select their records in memory. */
export const standing =
	(declarations: { of(label: string): TPlacedBy | undefined }) =>
	({ label, fields }: Pick<THeldRecord, "label" | "fields">): boolean => {
		const recalled = declarations.of(label)?.recalled;
		return recalled === undefined || fields[recalled] === undefined || fields[recalled] === null;
	};
