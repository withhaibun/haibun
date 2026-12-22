/** The product of the read of one record, which each stepper that reads a record declares: haibun's own, and a deployment's read of its own store. */
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";
import type { TDomainDefinition } from "@haibun/core/lib/domains/resources.js";
import { FramedIndividualSchema } from "@haibun/core/lib/records/domains/individual-with-edges.js";

export const DOMAIN_INDIVIDUAL_WITH_EDGES = "individual-with-edges";

export const individualDomainDefinition: TDomainDefinition = declareDomain({
	selectors: [DOMAIN_INDIVIDUAL_WITH_EDGES],
	schema: FramedIndividualSchema,
	description:
		"A record with the calls its reader may follow, the edges either way, how many edges point at it and leave it, the invalidation that states it stale, the frame of a Class or Property record, and the record as text where the read names a format",
});
