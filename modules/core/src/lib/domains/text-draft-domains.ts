/**
 * The domain definitions of the records of a text that several people edit at the same time (`text-draft.ts`). A page reads them from the
 * served concern catalog, so they are apart from the schemas a page reads.
 */
import { MAKER } from "./domain-topology.js";
import { ITSELF, MADE_HERE } from "./record-identity.js";
import { HOLDING } from "./holding.js";
import { ACCESS_BROADEST_FIRST } from "./access-levels.js";
import { declareDomain } from "./declared-at.js";
import type { TDomainDefinition } from "./domain-definition.js";
import type { TEdgeDef } from "./domain-topology.js";
import { LinkRelations } from "./link-relations.js";
import { BODY_LABEL, PRINCIPAL_LABEL, TEXT_DRAFT_LABEL, TEXT_DRAFT_UPDATE_LABEL } from "./record-labels.js";
import { DRAFT_SOURCE, SAVED, TextDraftSchema, TextDraftUpdateSchema, UPDATE_DRAFT, UPDATE_NONCE, UPDATE_WRITER } from "./text-draft.js";
import { PROV_ENTITY, SEC_NONCE } from "./vocabularies.js";
import { BODY_DIGEST, SOURCE_DIGEST } from "./web-annotation.js";

/** The edge to the Body whose text a record changes. The text bounds the record's level, and a text that is restricted or removed restricts or removes the record. */
const DRAFTED_BODY: TEdgeDef = { rel: DRAFT_SOURCE, range: BODY_LABEL, boundsLevel: true, dependent: true };

/** The type of the column a type's records are ordered by. */
const TIME_COLUMN = "TIMESTAMPTZ";

export const textDraftDomainDefinition: TDomainDefinition = declareDomain({
	noun: { singular: "text draft", plural: "text drafts" },
	selectors: ["text-draft"],
	schema: TextDraftSchema,
	description: "A draft of a record's text that people edit together. It names the text it changes, and its updates hold the words nobody has saved as the text yet.",
	topology: {
		persistedAs: TEXT_DRAFT_LABEL,
		identity: MADE_HERE,
		holding: { category: HOLDING.workspace },
		plumbing: true,
		displayLabel: DRAFT_SOURCE,
		type: PROV_ENTITY,
		id: "id",
		// Its writer states who reads the draft, no more widely than the text is read.
		accessLevel: ACCESS_BROADEST_FIRST,
		// C-DECISION: a draft's id is its writer's and is derived from no field, since the level it was started at changes where the text is restricted,
		// and without the level a draft that a reader may not read would take the id of one they start. A page reads the updates of every draft
		// of the text at its level, so two people who start one at the same time still edit one text.
		writtenOnce: true,
		properties: { id: LinkRelations.IDENTIFIER.rel, [SOURCE_DIGEST]: LinkRelations.SOURCE_DIGEST.rel },
		edges: { [DRAFT_SOURCE]: DRAFTED_BODY },
		sortColumns: { generatedAtTime: TIME_COLUMN },
	},
});

export const textDraftUpdateDomainDefinition: TDomainDefinition = declareDomain({
	noun: { singular: "text draft update", plural: "text draft updates" },
	selectors: ["text-draft-update"],
	schema: TextDraftUpdateSchema,
	description: "One change of a text draft: the words a person typed between two pauses, or a text that a person saved, with the updates it holds.",
	topology: {
		persistedAs: TEXT_DRAFT_UPDATE_LABEL,
		plumbing: true,
		displayLabel: UPDATE_DRAFT,
		type: PROV_ENTITY,
		id: "id",
		accessLevel: ACCESS_BROADEST_FIRST,
		// An update sent twice is one record, so a page that didn't hear whether an update arrived sends it again. Its key is a field apart from its id,
		// since a store states the writer of a record that a write doesn't name.
		identity: [{ named: UPDATE_NONCE, by: ITSELF }],
		writtenOnce: true,
		properties: {
			id: LinkRelations.IDENTIFIER.rel,
			[SOURCE_DIGEST]: LinkRelations.SOURCE_DIGEST.rel,
			[UPDATE_NONCE]: { rel: LinkRelations.IDENTIFIER.rel, iri: SEC_NONCE },
			update: LinkRelations.SCHEMA_OBJECT.rel,
			[BODY_DIGEST]: LinkRelations.CONTENT_DIGEST.rel,
			[SAVED]: LinkRelations.SCHEMA_OBJECT.rel,
		},
		edges: {
			[UPDATE_DRAFT]: { rel: UPDATE_DRAFT, range: TEXT_DRAFT_LABEL, boundsLevel: true, dependent: true },
			// The text bounds the update as its draft does, so an update sent late to a draft of a text that was restricted isn't read more widely than the text.
			[DRAFT_SOURCE]: DRAFTED_BODY,
			[UPDATE_WRITER]: { rel: UPDATE_WRITER, range: PRINCIPAL_LABEL, reference: true, functional: true, maker: MAKER.writer },
		},
		sortColumns: { generatedAtTime: TIME_COLUMN },
	},
});
