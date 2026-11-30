/**
 * The edges a store reads for a card, apart from the card's schema, which every read of a page imports.
 */
import { LinkRelations } from "../../domains/resources.js";

/** The rels of the edges and properties that name a card's actor, who made its record, in the order its slot reads them. */
export const CARD_ACTOR_RELS: readonly string[] = [LinkRelations.AS_ACTOR.rel, LinkRelations.ATTRIBUTED_TO.rel, LinkRelations.WAS_ATTRIBUTED_TO.rel, LinkRelations.AUTHOR.rel];
/** The rels of the properties that name a card's headline where its card and its type leave the field unstated: the record's name,
 *  as an email's subject. */
export const CARD_HEADLINE_RELS: readonly string[] = [LinkRelations.NAME.rel];
/** The rels of the edges and properties that name a card's scope, where its record is posted, in the order its slot reads them. */
export const CARD_SCOPE_RELS: readonly string[] = [LinkRelations.AUDIENCE.rel, LinkRelations.CONTEXT.rel];

/** The rels of the edges whose records a card names beside its own record, beside its thread edges: its actor, its scope, its
 *  addressee, its source, the whole that holds it, and its target. */
export const CARD_EDGE_RELS: readonly string[] = [
	...CARD_ACTOR_RELS,
	...CARD_SCOPE_RELS,
	LinkRelations.ADDRESSED_TO.rel,
	LinkRelations.WAS_DERIVED_FROM.rel,
	LinkRelations.ATTACHMENT.rel,
	LinkRelations.TARGET.rel,
	LinkRelations.PART_OF.rel,
];
