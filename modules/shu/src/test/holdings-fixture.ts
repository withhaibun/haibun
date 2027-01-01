/** What a page holds, as the step that shows it returns it to a test's page: every field the schema declares, empty except what the test states. */
import { DomainKeySchema } from "@haibun/core/lib/domains/domains.js";
import { HOLDINGS_IN_ORDER } from "@haibun/core/lib/domains/holding.js";
import { HoldingsSchema, type THeldCategory, type THoldings } from "@haibun/core/lib/domains/holdings.js";
import { Access, AccessQuery } from "@haibun/core/lib/domains/resources.js";
import { DOMAIN_RECORD_SELECTION } from "@haibun/core/lib/steps/domains/quad-types.js";
import { RPC_METHOD } from "../domains/elements.js";
import { stepNames } from "./setup.js";

/** The step that shows what a caller holds, as the show steps step describes it. */
export const HOLDINGS_STEP = {
	...stepNames("LogicStepper", "showHoldings"),
	method: RPC_METHOD.SHOW_HOLDINGS,
	pattern: `show holdings( of {selection: ${DOMAIN_RECORD_SELECTION}})?`,
	contract: { read: true as const },
	readsRecordsAt: Access.unrestricted,
};

type TCategory = THeldCategory["category"];
type THeldIn = THeldCategory["held"][number];

/** Returns what is held of `domain`: the records `ids` name of the type `persistedAs`, `total` of them where the read lists fewer. */
export const heldOf = (domain: string, persistedAs: string, ids: readonly string[], total = ids.length): THeldIn => ({
	domain: DomainKeySchema.parse(domain),
	total,
	saturated: false,
	records: ids.map((id) => ({ persistedAs, id })),
});

/** Returns the holdings `held` states by category, each category with the count of what it holds, and what steps reach from there. */
export function holdingsShown(held: Partial<Record<TCategory, THeldIn[]>>, reached: Partial<Pick<THoldings, "ready" | "reachable" | "lacking">> = {}): THoldings {
	return HoldingsSchema.parse({
		principal: null,
		level: Access.unrestricted,
		selection: { accessLevel: AccessQuery.all },
		categories: HOLDINGS_IN_ORDER.map((category) => {
			const domains = held[category] ?? [];
			return { category, total: domains.reduce((sum, { total }) => sum + total, 0), saturated: domains.some(({ saturated }) => saturated), held: domains };
		}),
		ready: { total: 0, saturated: false, steps: [] },
		reachable: { total: 0, saturated: false, outcomes: [] },
		lacking: { total: 0, saturated: false, steps: [] },
		...reached,
	});
}
