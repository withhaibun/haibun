/**
 * What a view that shows the unification derives from a read of it: the types whose changes change it, and each term the read states as the read
 * before it did, kept as the view holds it.
 */
import type { TUnification } from "@haibun/core/lib/domains/goal-resolution.js";
import type { THypermediaConcern } from "@haibun/core/lib/domains/hypermedia.js";
import { EARL_LABEL } from "@haibun/core/lib/domains/earl.js";
import { BODY_LABEL, SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { INVALIDATION_LABEL, STANDING_QUERY_LABEL } from "@haibun/core/lib/records/domains/invalidation.js";
import { taskStatesReads } from "./task-states.js";

/** The types whose changes change what the page holds and what it reaches: those its reader holds a record of, the steps, whose products it holds, and the standing queries, invalidations and assertions,
 *  which state what isn't settled, and the Bodies that anchors quote. */
export const holdingReads = (persisted: Readonly<Record<string, Pick<THypermediaConcern, "holding">>>): ReadonlySet<string> =>
	new Set([
		SEQ_PATH_LABEL,
		STANDING_QUERY_LABEL,
		INVALIDATION_LABEL,
		EARL_LABEL.assertion,
		BODY_LABEL,
		...Object.keys(persisted).filter((type) => persisted[type]?.holding !== undefined),
	]);

/** The types whose changes change a unification whose requirements are records of `requirementClasses`: what the page holds, which its goals hold
 *  over, the standing queries that evaluate its waypoints, the test cases its requirements name, and what changes its requirements' states. */
export const unificationReads = (requirementClasses: readonly string[], persisted: Readonly<Record<string, Pick<THypermediaConcern, "edges" | "holding">>>): ReadonlySet<string> =>
	new Set([...holdingReads(persisted), EARL_LABEL.testCase, ...taskStatesReads(requirementClasses, persisted)]);

/** A term as its JSON states it, by which two reads of a term are compared. */
const stated = (term: unknown): string => JSON.stringify(term);

/** Returns `next` with each term `held` states the same replaced by the term `held` holds, and `held` itself where every term is
 *  the same, so a term's identity states whether a read changed it. */
function keepingHeld<T>(held: readonly T[], next: readonly T[], keyOf: (term: T) => string): readonly T[] {
	const heldBy = new Map(held.map((term) => [keyOf(term), term]));
	const kept = next.map((term) => {
		const before = heldBy.get(keyOf(term));
		return before !== undefined && stated(before) === stated(term) ? before : term;
	});
	return kept.length === held.length && kept.every((term, i) => term === held[i]) ? held : kept;
}

/** Returns the unification `next` with the goals, waypoints, watched statements and criteria `held` states the same kept as `held` holds
 *  them, and `held` itself where the read changed nothing. */
export function unificationKeeping(held: TUnification | undefined, next: TUnification): TUnification {
	if (held === undefined) return next;
	const goals = keepingHeld(held.goals, next.goals, (goal) => goal.domain) as TUnification["goals"];
	const waypoints = keepingHeld(held.waypoints, next.waypoints, (waypoint) => waypoint.outcome) as TUnification["waypoints"];
	const watched = keepingHeld(held.watched, next.watched, ({ standingQuery }) => standingQuery.id) as TUnification["watched"];
	const criteria = keepingHeld(held.criteria, next.criteria, ({ address }) => address) as TUnification["criteria"];
	const kept = { goals, waypoints, watched, criteria };
	const beside = (a: TUnification): string => stated({ ...a, goals: undefined, waypoints: undefined, watched: undefined, criteria: undefined });
	const unchanged = goals === held.goals && waypoints === held.waypoints && watched === held.watched && criteria === held.criteria && beside(held) === beside(next);
	return unchanged ? held : { ...next, ...kept };
}
