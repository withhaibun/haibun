/** The claim scope the claim tests check: three declared types under PROV-O's classes, a Person's email FOAF's mailbox, and a Step
 *  and the Note it generated recorded, the Note's edge to the Step stated as a reference. The conformance test replays the sessions of these checks through translated clauses. */
import { MADE_HERE } from "@haibun/core/lib/domains/record-identity.js";
import * as z from "zod";
import { mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import { Access, GeneratedAtTimeSchema, UNSERVED_RECORDS, LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { FOAF_MBOX, PROV_ACTIVITY, PROV_AGENT, PROV_ENTITY } from "@haibun/core/lib/domains/vocabularies.js";
import { storeOfDomains } from "@haibun/core/lib/test/declared-types.js";
import { referenceTo } from "@haibun/core/lib/records/domains/unit.js";
import { declareVocabularies } from "../root.js";
import type { TClaimScope } from "../pipelines/reason.js";
import type { TReasoner } from "../ports.js";
import { declareDomain, ORIGIN_IN } from "@haibun/core/lib/domains/declared-at.js";
import type { TDomainDefinition } from "@haibun/core/lib/domains/resources.js";
import type { THypermediaTopology } from "@haibun/core/lib/domains/domain-topology.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";

/** A disjointness a type's declaration states. */
type TDisjointWith = NonNullable<THypermediaTopology["disjointWith"]>;

declareVocabularies(["prov", "foaf"]);

export const [STEP, NOTE, PERSON] = ["Step", "Note", "Person"];
const typeOf = (persistedAs: string, subClassOf: string, edges: Record<string, { range: string }> = {}, disjointWith?: TDisjointWith) =>
	declareDomain({
		selectors: [persistedAs.toLowerCase()],
		schema: z.object({ id: z.string(), email: z.string().optional(), generatedAtTime: GeneratedAtTimeSchema }),
		description: persistedAs,
		topology: {
			persistedAs,
			identity: MADE_HERE,
			subClassOf,
			id: "id",
			accessLevel: Access.confidential,
			// The mailbox is a column the store compares, so the records that share one are read by its value.
			sortColumns: { email: "TEXT" },
			properties: { id: LinkRelations.IDENTIFIER.rel, email: { rel: LinkRelations.IDENTIFIER.rel, iri: FOAF_MBOX } },
			edges,
			...(disjointWith === undefined ? {} : { disjointWith }),
		},
	});

/** The types the claim scope declares: a Step, the Note it generated, and a Person whose email is FOAF's mailbox. */
export const claimTypes = [typeOf(STEP, PROV_ACTIVITY), typeOf(NOTE, PROV_ENTITY, { [LinkRelations.WAS_GENERATED_BY.rel]: { range: STEP } }), typeOf(PERSON, PROV_AGENT)];

/** A type a feature declares disjoint with a Step, a disjointness a standard vocabulary doesn't state. */
export const TICKET = "Ticket";
/** The step of a feature that declares the Ticket, which a refused claim's witness cites. */
export const TICKET_ORIGIN = { in: ORIGIN_IN.feature, path: "./features/tickets.feature.ts", seqPath: "0.1.4" } as const;
/** The Ticket's declaration, which a claim scope holds where a test gives it. */
export const ticketType = { ...typeOf(TICKET, PROV_ENTITY, {}, [STEP]), origin: TICKET_ORIGIN };

/** The mailbox two Persons recorded under different ids share. */
export const SHARED_MAILBOX = "alice@example.org";

/** Returns the claim scope over `reasoner` and the types `declared` beside the scope's own, with a Step s1 and a Note n1 it generated
 *  recorded, and Persons p1 and p2 with one mailbox. */
export async function scopeWith(reasoner: TReasoner, ...declared: TDomainDefinition[]): Promise<TClaimScope> {
	const typed = [...claimTypes, ...declared];
	const store = storeOfDomains(typed);
	const generatedAtTime = "2026-07-01T00:00:00.000Z";
	await store.merge({ "@type": STEP, id: "s1", generatedAtTime, accessLevel: Access.confidential });
	await store.merge({ "@type": NOTE, id: "n1", generatedAtTime, accessLevel: Access.confidential, [LinkRelations.WAS_GENERATED_BY.rel]: referenceTo(STEP, "s1") });
	for (const id of ["p1", "p2"]) await store.merge({ "@type": PERSON, id, email: SHARED_MAILBOX, generatedAtTime, accessLevel: Access.confidential });
	return { reasoner, store, domains: mapDefinitionsToDomains(typed, resolveOrigin), records: UNSERVED_RECORDS };
}
