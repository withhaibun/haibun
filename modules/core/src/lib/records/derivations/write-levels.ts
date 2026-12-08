/**
 * Levels the parts of a unit once, where a store receives them: each part states the level its record is written at, and each
 * function that writes a part after it reads that level and doesn't compute one. A part's level is the level it states, else the
 * level `unstated` returns for it, within the levels its type declares and the writer's bound (`writtenAt`). A Body that doesn't
 * state a level takes the level of the record that owns it, since a reader reads a record's content at the record's level.
 */
import { writtenAt, type TAccessBound } from "../../domains/actions.js";
import type { TTypeLevels } from "../../domains/domain-topology.js";
import { REFUSAL_CAUSE, RefusalError, REMEDY } from "../../domains/refusal-terms.js";
import { AccessLevelSchema, LinkRelations, type AccessLevel } from "../../domains/resources.js";
import { curieOf, type TRecordName, type TWrittenRecord } from "../domains/unit.js";
import type { TPart, TUnitParts } from "./unit-parts.js";

const LEVEL = LinkRelations.ACCESS_LEVEL.rel;

/** The fields of a part as a store writes them: they state the level its record is written at. */
export type TLeveledFields = Readonly<Record<string, unknown>> & { readonly [LEVEL]: AccessLevel };

/** A part as a store writes it, at the level its fields state. */
export type TLeveledPart = TPart & { readonly fields: TLeveledFields };

/** A unit as a store writes it: each of its parts at its level. */
export type TLeveledUnit = Omit<TUnitParts, "parts"> & { readonly parts: readonly TLeveledPart[] };

/** The rule a store levels its parts by: the levels each type declares, and the bound of the writer. A store that holds what a site
 *  served doesn't declare levels and doesn't bound a writer, so each record it holds states its level. */
export type TLevelRule = { readonly declared: (label: string) => TTypeLevels | undefined; readonly bound: TAccessBound };

/** The rule of a store that holds what a site served: each record states its level, and the store doesn't bound it. */
export const SERVED_LEVELS: TLevelRule = { declared: () => undefined, bound: { ceiling: undefined, held: undefined } };

/** Returns the level a value states, or undefined where it doesn't state one: a null removes a field, so it doesn't state a level. */
export const statedLevel = (value: unknown): AccessLevel | undefined => (value === undefined || value === null ? undefined : AccessLevelSchema.parse(value));

/** The refusal of a part that doesn't state a level, of a type that doesn't declare one, whose record the store doesn't hold. */
export function unleveledRefusal({ label, id }: TPart): RefusalError {
	return new RefusalError(
		{ cause: REFUSAL_CAUSE.invalid, field: LEVEL, issue: "invalid_type" },
		{ do: REMEDY.edit, field: LEVEL },
		`${label} ${id} doesn't state its ${LEVEL}, its type doesn't declare one, and the store doesn't hold the record. State ${LEVEL} on the record`,
	);
}

/**
 * Returns each part with the level its record is written at, beside what `T` holds of it, in the order of `parts`. `unstated`
 * returns the level of a part that doesn't state one: the level the store holds its record at, or the level the call writes at.
 * Throws where a level isn't one the part's type declares, or the writer doesn't hold the write action a level requires.
 */
export function leveledParts<T extends { part: TPart }>(
	parts: readonly T[],
	rule: TLevelRule,
	unstated: (held: T) => AccessLevel | undefined,
): Array<Omit<T, "part"> & { part: TLeveledPart }> {
	const levelOf = (held: T, owner: AccessLevel | undefined): AccessLevel => {
		const { part } = held;
		const declared = rule.declared(part.label);
		const level = statedLevel(part.fields[LEVEL]) ?? owner ?? unstated(held);
		if (level === undefined && declared === undefined) throw unleveledRefusal(part);
		return writtenAt(level, declared, rule.bound);
	};
	const owners = new Map(parts.filter(({ part }) => part.contentOf === undefined).map((held) => [curieOf(held.part), levelOf(held, undefined)]));
	return parts.map((held) => {
		const { part } = held;
		const accessLevel = part.contentOf === undefined ? (owners.get(curieOf(part)) ?? levelOf(held, undefined)) : levelOf(held, owners.get(curieOf(part.contentOf)));
		return { ...held, part: { ...part, fields: { ...part.fields, [LEVEL]: accessLevel } } };
	});
}

/**
 * Parses the fields a writer states of a record of a type, at the level they state, else at the level `writtenAt` writes a record the
 * store doesn't hold at, within the writer's bound. Returns the parse without a level the fields don't state, so the store levels the
 * record once as it receives it, at the level it holds the record at where it holds it (`leveledParts`). Throws where a stated level
 * isn't one the type declares, or the writer doesn't hold the write action it requires.
 */
export function parsedAtLevel(
	stated: Readonly<Record<string, unknown>>,
	levels: TTypeLevels,
	bound: TAccessBound,
	parse: (fields: Readonly<Record<string, unknown>>) => Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> {
	const level = statedLevel(stated[LEVEL]);
	const parsed = parse({ ...stated, [LEVEL]: writtenAt(level, levels, bound) });
	if (level !== undefined) return parsed;
	const { [LEVEL]: _unstated, ...unleveled } = parsed;
	return unleveled;
}

/** Returns a unit with each of its parts at its level, by `leveledParts`. */
export const leveledUnit = (unit: TUnitParts, rule: TLevelRule, unstated: (part: TPart) => AccessLevel | undefined): TLeveledUnit => ({
	...unit,
	parts: leveledParts(
		unit.parts.map((part) => ({ part })),
		rule,
		({ part }) => unstated(part),
	).map(({ part }) => part),
});

/** Returns the record a unit wrote, with the level of its part among `parts`. Throws where the parts don't hold the record. */
export function writtenRecordOf(record: TRecordName, parts: readonly TLeveledPart[]): TWrittenRecord {
	const written = parts.find((part) => part.label === record.label && part.id === record.id);
	if (written === undefined) throw new Error(`the parts of the unit of ${curieOf(record)} don't hold the record`);
	return { id: record.id, accessLevel: written.fields[LEVEL] };
}
