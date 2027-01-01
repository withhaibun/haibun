/**
 * What a deployment requires: an `earl:TestRequirement` that conforms to the test case of one waypoint, with how long the evidence of it is valid. A requirement whose latest assertion is older
 * than that is stale, and one that no assertion states a verdict of is unknown, so neither reads as met. Its level is confidential, since it states how this instance is kept.
 */
import * as z from "zod";
import { timeAfter } from "../../actuality/domains/record-time.js";
import { declareDomain } from "../../domains/declared-at.js";
import type { TDomainDefinition } from "../../domains/domain-definition.js";
import { EARL_LABEL } from "../../domains/earl.js";
import { namedByItself } from "../../domains/record-identity.js";
import { Access, GeneratedAtTimeSchema, LinkRelations, PersistedVertexSchema } from "../../domains/resources.js";
import type { TRecordType } from "../../steps/domains/quad-types.js";
import { EARL_TEST_REQUIREMENT, HAIBUN_URN } from "../../domains/vocabularies.js";

export const DEPLOYMENT_REQUIREMENT_LABEL = "DeploymentRequirement";
/** The level of every requirement of the deployment and of the assertions of it. */
export const DEPLOYMENT_LEVEL = Access.confidential;
/** The assertor of what the deployment requires. */
export const DEPLOYMENT_ASSERTOR = { id: HAIBUN_URN.deployment, name: "haibun, which proves what its deployment requires" };

/** How long evidence is valid, an ISO 8601 duration. */
const ValidForSchema = z
	.string()
	.refine((duration) => (timeAfter(0, duration) ?? 0) > 0, { message: "state how long the evidence is valid as an ISO 8601 duration longer than none, such as PT10M, P1D or P1W" });
export const DOMAIN_VALID_FOR = "valid-for";
declare module "../../domains/domains.js" {
	interface DomainTypes {
		[DOMAIN_VALID_FOR]: z.output<typeof ValidForSchema>;
	}
}

const DeploymentRequirementSchema = PersistedVertexSchema.extend({
	/** The outcome of the waypoint that proves it. */
	id: z.string().min(1),
	/** What the waypoint does, as its wayfare's title states it. */
	description: z.string().min(1),
	validFor: ValidForSchema,
	generatedAtTime: GeneratedAtTimeSchema,
});
export const DeploymentRequirementRecord = { label: DEPLOYMENT_REQUIREMENT_LABEL, schema: DeploymentRequirementSchema } satisfies TRecordType<z.ZodType>;

export const DEPLOYMENT_DOMAINS: TDomainDefinition[] = [
	declareDomain({
		selectors: [DOMAIN_VALID_FOR],
		schema: ValidForSchema,
		description: "How long what shows a requirement is valid, as an ISO 8601 duration, such as PT10M for ten minutes or P1W for a week.",
	}),
	declareDomain({
		noun: { singular: "deployment requirement", plural: "deployment requirements" },
		selectors: ["deployment-requirement"],
		schema: DeploymentRequirementSchema,
		description:
			"What this deployment needs in order to serve and to be recovered, such as a recent backup. Each conforms to the waypoint that proves it, and is stale once its latest evidence is older than it states.",
		topology: {
			persistedAs: DEPLOYMENT_REQUIREMENT_LABEL,
			identity: namedByItself("id"),
			configuration: true,
			writtenByEngine: true,
			subClassOf: EARL_TEST_REQUIREMENT,
			id: "id",
			accessLevel: DEPLOYMENT_LEVEL,
			displayLabel: "id",
			properties: {
				id: LinkRelations.IDENTIFIER.rel,
				description: LinkRelations.CONTENT.rel,
				validFor: LinkRelations.VALID_FOR.rel,
				generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel,
			},
			edges: { [LinkRelations.CONFORMS_TO.rel]: { rel: LinkRelations.CONFORMS_TO.rel, range: EARL_LABEL.testCase, reference: true, functional: true } },
		},
	}),
];
