/** The guide as a record of its instance: a scheme of the concepts the page and its documents use (`skos:ConceptScheme`), whose text a pane shows, and which a person annotates and discusses
 *  as any other record. */
import * as z from "zod";
import { Access } from "@haibun/core/lib/domains/access-levels.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";
import type { TDomainDefinition } from "@haibun/core/lib/domains/domain-definition.js";
import { LinkRelations } from "@haibun/core/lib/domains/link-relations.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { MADE_HERE } from "@haibun/core/lib/domains/record-identity.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { PersistedVertexSchema } from "@haibun/core/lib/domains/resource-identity.js";
import { GeneratedAtTimeTextSchema } from "@haibun/core/lib/domains/resources.js";
import { SKOS_CONCEPT_SCHEME } from "@haibun/core/lib/domains/vocabularies.js";

export const GUIDE_LABEL = "Guide";
/** The id of the one guide an instance holds. */
export const GUIDE_ID = "how-this-works";
/** The guide, as a link names it. */
export const GUIDE_RECORD: TIndividualAddress = { persistedAs: GUIDE_LABEL, id: GUIDE_ID };
/** The one level the guide is written at, so each reader of an instance reads it. */
export const GUIDE_LEVEL = Access.unrestricted;

const GuideSchema = PersistedVertexSchema.extend({ id: z.string().min(1), name: z.string().min(1), body: z.string().min(1), generatedAtTime: GeneratedAtTimeTextSchema });

export const guideDomainDefinition: TDomainDefinition = declareDomain({
	noun: { singular: "guide", plural: "guides" },
	selectors: ["guide"],
	schema: GuideSchema,
	description: "How the instance works, for a person who is new to it, with a glossary of the terms it uses. The instance writes it as it starts.",
	topology: {
		persistedAs: GUIDE_LABEL,
		identity: MADE_HERE,
		accessLevel: GUIDE_LEVEL,
		type: SKOS_CONCEPT_SCHEME,
		id: "id",
		properties: {
			id: LinkRelations.IDENTIFIER.rel,
			name: LinkRelations.NAME.rel,
			body: { rel: LinkRelations.CONTENT.rel, mediaType: MEDIA_TYPE.markdown },
			generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel,
		},
		displayLabel: "name",
	},
});
