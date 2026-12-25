/** The calls of the graph source's reads that the walk of the reads of records makes. */
import { AccessQuery, PRINCIPAL_LABEL } from "@haibun/core/lib/domains/resources.js";
import { LISTING, PRINCIPALS, type TReadCalls, UNREAD_RECORD } from "@haibun/logic/test/confined-reads-conformance.js";

export const GRAPH_SOURCE_READS: TReadCalls = {
	"GraphSourceStepper-getIndividualWithEdges": UNREAD_RECORD,
	"GraphSourceStepper-getSelectValues": PRINCIPALS,
	"GraphSourceStepper-getClusteredQuads": { perTypeLimit: 100, types: [PRINCIPAL_LABEL] },
	"GraphSourceStepper-showAxioms": { view: { records: [UNREAD_RECORD] } },
	"GraphSourceStepper-clusteredGraphHoldsFromSite": { type: PRINCIPAL_LABEL, subject: UNREAD_RECORD.id, site: { id: "did:example:read" } },
	"GraphSourceStepper-density": { query: { ...PRINCIPALS, groupBy: "kind", accessLevel: AccessQuery.all } },
	"GraphSourceStepper-graphQuery": { query: LISTING },
};
