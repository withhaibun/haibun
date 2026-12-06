/**
 * The domain the staleness steps take beside the store's types: the name a line gives a standing query.
 */
import type { z } from "zod";
import { declareDomain } from "../../domains/declared-at.js";
import { NameSchema } from "../../domains/domains.js";
import type { TDomainDefinition } from "../../domains/domain-definition.js";

/** The name a line gives a standing query, which its identifier is made from at the level it is written at. */
export const DOMAIN_STANDING_QUERY_NAME = "standing-query-name";
declare module "../../domains/domains.js" {
	interface DomainTypes {
		[DOMAIN_STANDING_QUERY_NAME]: z.output<typeof NameSchema>;
	}
}

// X-DECISION: the approved pattern `watch {name} for {statement: read-statement}` states no domain for its name, and a step's
// parameter whose domain is `string` is refused where the logic stepper is loaded. The name takes this domain, declared here.
export const STALENESS_STEP_DOMAINS: readonly TDomainDefinition[] = [
	declareDomain({ selectors: [DOMAIN_STANDING_QUERY_NAME], schema: NameSchema, description: "The name a line gives a standing query, which its identifier is made from" }),
];
