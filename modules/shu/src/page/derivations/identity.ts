/**
 * Who the instance takes this page for, and what that allows: the one reading that the access button and its panel show. It is derived from the page's delegations and from what the
 * instance allows without one, so it changes as a delegation arrives or ends.
 */
import { capabilityAllows, delegatedActions, EVERY_ACTION, isUnexpired, readCeilingOf } from "@haibun/core/lib/domains/actions.js";
import { ACCESS_BROADEST_FIRST, AccessQuery, type AccessLevel } from "@haibun/core/lib/domains/access-levels.js";
import { readableBy } from "@haibun/core/lib/domains/readable.js";
import type { TPhraseKey } from "../../domains/guide.js";
import type { TPageAuthority } from "../authority/pipelines/page-authority.js";

/** Who the page is taken for, by the phrase that names it. */
export type TIdentityKind = Extract<TPhraseKey, "visitor" | "browserKey" | "person" | "unchecked" | "ended">;
/** Who the page is taken for: the person a passkey proved, when the access ends or ended, the levels it reads and those it doesn't, and whether it may run every step. */
export type TIdentity = {
	readonly kind: TIdentityKind;
	readonly person?: string;
	readonly until?: string;
	readonly reads: readonly AccessLevel[];
	readonly unread: readonly AccessLevel[];
	readonly everyStep: boolean;
};

/** Returns who the page that holds `authority` is taken for at `now`, on an instance that checks delegations where `verifies` states it. */
export function identityOf(
	{ delegations, records, withoutDelegation }: Pick<TPageAuthority, "delegations" | "records" | "withoutDelegation">,
	verifies: boolean,
	now: number,
): TIdentity {
	const inForce = delegations.filter((delegation) => isUnexpired(delegation, now));
	const held = [...withoutDelegation, ...inForce.flatMap(delegatedActions)];
	const ceiling = readCeilingOf(held);
	// A bound without a ceiling is one that limits nothing, so a page that holds no read is stated here.
	const reads = ceiling === undefined ? [] : readableBy({ ceiling }, AccessQuery.all).whole;
	const allows = { reads, unread: ACCESS_BROADEST_FIRST.filter((level) => !reads.includes(level)), everyStep: capabilityAllows(held, EVERY_ACTION) };
	if (!verifies) return { kind: "unchecked", ...allows };
	const latestEnd = (among: typeof delegations): string | undefined =>
		among.flatMap(({ expires }) => (typeof expires === "string" ? [expires] : [])).sort((one, other) => Date.parse(other) - Date.parse(one))[0];
	if (inForce.length === 0) {
		const until = latestEnd(delegations);
		return until === undefined ? { kind: "visitor", ...allows } : { kind: "ended", until, ...allows };
	}
	const personOf = ({ id }: (typeof delegations)[number]): string | undefined => (typeof id === "string" ? records?.[id]?.person : undefined);
	const proved = inForce.filter((delegation) => personOf(delegation) !== undefined);
	const [first] = proved;
	const until = latestEnd(first === undefined ? inForce : proved);
	const person = first === undefined ? undefined : personOf(first);
	return { kind: person === undefined ? "browserKey" : "person", ...(person === undefined ? {} : { person }), ...(until === undefined ? {} : { until }), ...allows };
}
