/** What the page holds, with the records it shows, and what the access indicator states of it: its counts by category, and what the panel it opens is for. */
import type { AccessQueryLevel } from "@haibun/core/lib/domains/access-levels.js";
import type { TDomainKey } from "@haibun/core/lib/domains/domains.js";
import { HOLDING } from "@haibun/core/lib/domains/holding.js";
import type { THeldCategory, THoldings } from "@haibun/core/lib/domains/holdings.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { AccessQuery } from "@haibun/core/lib/domains/access-levels.js";
import { HOLDING_SAID } from "../../domains/elements.js";
import { PHRASE } from "../../domains/guide.js";
import type { TIdentity } from "./identity.js";

/** The counts of a caller's holdings that a summary states. */
export type THoldingCounts = Pick<THoldings, "categories">;

/** A record the page has open, with the domains that persist as its type. */
export type TOpenRecord = TIndividualAddress & { readonly domains: readonly TDomainKey[] };

/** Returns `held` with each record of `open` among the open work: the page alone knows what it shows, so the instance isn't told of it. A record that the read listed is stated once, and one
 *  of a type of which the read counts more than it lists can be among those, so it adds nothing to that count. */
export function withOpenWork(held: THoldingCounts, open: readonly TOpenRecord[]): THoldingCounts {
	const addTo = (category: THeldCategory): THeldCategory => {
		const domains = new Map(category.held.map((one) => [one.domain, one]));
		let added = 0;
		for (const { domains: ofType, persistedAs, id } of open) {
			const domain = ofType.find((one) => domains.has(one)) ?? ofType[0];
			if (domain === undefined) continue;
			const of = domains.get(domain) ?? { domain, total: 0, saturated: false, records: [] };
			if (of.records.some((record) => record.persistedAs === persistedAs && record.id === id)) continue;
			const counts = of.total === of.records.length && !of.saturated ? 1 : 0;
			added += counts;
			domains.set(domain, { ...of, total: of.total + counts, records: [{ persistedAs, id }, ...of.records] });
		}
		return { ...category, total: category.total + added, held: [...domains.values()] };
	};
	return { categories: held.categories.map((one) => (one.category === HOLDING.workspace ? addTo(one) : one)) };
}

/** Returns a count, marked where it states a floor and not a total. */
export const countSaid = ({ total, saturated }: { total: number; saturated: boolean }): string => `${total}${saturated ? "+" : ""}`;

/** Returns the counts of what the page holds, each category with its name. */
export const holdingsSaid = ({ categories }: THoldingCounts): string => categories.map((held) => `${countSaid(held)} ${HOLDING_SAID[held.category].counted}`).join(", ");

/** What the access indicator's title ends with: what a press opens. */
export const ACCESS_OPENS_SAID = "Press to see who is signed in, what they can do, and how to get more access.";

/** Returns the access indicator's label: who the page is taken for, and the level its records are filtered by where the reader chose one. */
export const accessLabel = (identity: TIdentity | undefined, level: AccessQueryLevel): string =>
	[...(identity === undefined ? [] : [PHRASE[identity.kind].said]), ...(level === AccessQuery.all && identity !== undefined ? [] : [level])].join(" · ");

/** What the access indicator's title states before its counts. */
export const AVAILABLE_SAID = "Available:";

/** Returns the access indicator's title: who the page is taken for, the records it shows, what it holds where that was read, what awaits a decision, and what a press opens. */
export function accessSaid(identity: TIdentity | undefined, level: AccessQueryLevel, held: THoldingCounts | undefined, awaiting: number): string {
	return [
		...(identity === undefined ? [] : [`${PHRASE[identity.kind].said}.`]),
		level === AccessQuery.all ? "Showing every record that can be read here." : `Showing only records at the access level ${level}.`,
		...(held === undefined ? [] : [`${AVAILABLE_SAID} ${holdingsSaid(held)}.`]),
		...(awaiting > 0 ? [`${awaiting} waiting for a decision.`] : []),
		ACCESS_OPENS_SAID,
	].join(" ");
}
