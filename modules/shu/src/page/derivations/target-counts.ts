/**
 * The statuses a ticker's record counts its records by: for each type of the ticker's target collection that states its status, the
 * field that states it and each value the type's schema states for that field, as the concern catalog holds them.
 */
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import type { ConcernType } from "@haibun/core/lib/records/derivations/concern-type.js";
import { REF_DENOTES } from "@haibun/core/lib/domains/references.js";
import { refOf, type TRef } from "./markdown.js";
import { hasValue, manchesterOf } from "@haibun/core/lib/records/domains/class-expression.js";
import { ACTION_STATUS } from "@haibun/core/lib/domains/action-status.js";

/** A type a ticker works over, the field that states each record's status, and the values the field holds. */
export type TTargetStatuses = { type: string; statusField: string; statuses: readonly string[] };

/** A type a ticker works over, with the count of its records at each status that holds any, or without counts before they are read. */
export type TTargetCounts = TTargetStatuses & { counts: Readonly<Record<string, number>> | undefined };

/** Returns the count of the records of `target` at `status`, or undefined before its counts are read. A status that isn't among the counts holds no record. */
export const countAt = ({ counts }: Pick<TTargetCounts, "counts">, status: string): number | undefined => (counts === undefined ? undefined : (counts[status] ?? 0));

/** Returns the statuses of each of `types` that maps a field to `actionStatus` and states that field's values as an enum, in the order its
 *  schema states them. A type that doesn't state its status this way isn't counted by status. */
export const targetStatuses = (types: readonly ConcernType[]): TTargetStatuses[] =>
	types.flatMap((type) => {
		const statusField = type.fieldOf(LinkRelations.ACTION_STATUS.rel);
		const statuses = statusField === undefined ? undefined : type.declared.enums[statusField];
		return statusField === undefined || statuses === undefined ? [] : [{ type: type.label, statusField, statuses }];
	});

/** Returns the expression of the records whose `statusField` holds `status`, in Manchester syntax, which a count and a type's pane read. */
export const statusExpression = (statusField: string, status: string): string => manchesterOf(hasValue(statusField, status));

/** What awaits a reader's decision: how many records hold the status that states they await one, and the reference to the first type whose records do. */
export type TAwaiting = { count: number; ref: TRef | null };

/** Returns what awaits a decision among the counts of the types that state their status: the records of each type whose status is
 *  potential. A type whose counts aren't read adds none and the reference is the first type, in the catalog's order, that has records waiting. */
export function awaitingOf(counted: ReadonlyArray<Pick<TTargetCounts, "type" | "counts">>): TAwaiting {
	const waiting = counted.map((target) => ({ type: target.type, total: countAt(target, ACTION_STATUS.potential) ?? 0 })).filter(({ total }) => total > 0);
	const first = waiting[0];
	return { count: waiting.reduce((sum, { total }) => sum + total, 0), ref: first === undefined ? null : (refOf(REF_DENOTES.type, { domain: first.type }) ?? null) };
}
