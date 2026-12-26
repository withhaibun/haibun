/** What the access indicator states of what the page holds: its counts by category, and what the panel it opens is for. */
import type { AccessQueryLevel } from "@haibun/core/lib/domains/access-levels.js";
import type { THoldings } from "@haibun/core/lib/domains/holdings.js";
import { HOLDING_SAID } from "../../domains/elements.js";
import { levelsChosen } from "./access.js";

/** The counts of a caller's holdings that a summary states. */
export type THoldingCounts = Pick<THoldings, "categories">;

/** Returns a count, marked where it states a floor and not a total. */
export const countSaid = ({ total, saturated }: { total: number; saturated: boolean }): string => `${total}${saturated ? "+" : ""}`;

/** Returns the counts of what the page holds, each category with its name. */
export const holdingsSaid = ({ categories }: THoldingCounts): string => categories.map((held) => `${countSaid(held)} ${HOLDING_SAID[held.category].counted}`).join(", ");

/** Returns the access indicator's title: the records the page shows, what the page holds where that was read, what awaits a decision, and what the panel is for. */
export function accessSaid(level: AccessQueryLevel, held: THoldingCounts | undefined, awaiting: number): string {
	return [
		`Shows the records stored at ${levelsChosen(level)}.`,
		...(held === undefined ? [] : [`This page holds ${holdingsSaid(held)}.`]),
		...(awaiting > 0 ? [`${awaiting} awaiting your decision.`] : []),
		"Opens what this page holds, the choice of the level, and what steps lead to from here.",
	].join(" ");
}
