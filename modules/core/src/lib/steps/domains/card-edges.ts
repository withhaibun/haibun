/**
 * The edges a store reads for a card, apart from the card's schema, which every read of a page imports.
 */
import { LinkRelations } from "../../domains/resources.js";

/** The rels of the edges whose records a card names beside its own record, beside its thread edges: its maker, its addressee, the
 *  place of its posting, its source, the whole that holds it, and its target. */
export const CARD_EDGE_RELS: readonly string[] = [
	LinkRelations.ATTRIBUTED_TO.rel,
	LinkRelations.WAS_ATTRIBUTED_TO.rel,
	LinkRelations.AS_ACTOR.rel,
	LinkRelations.AUTHOR.rel,
	LinkRelations.AUDIENCE.rel,
	LinkRelations.CONTEXT.rel,
	LinkRelations.ADDRESSED_TO.rel,
	LinkRelations.WAS_DERIVED_FROM.rel,
	LinkRelations.ATTACHMENT.rel,
	LinkRelations.TARGET.rel,
	LinkRelations.PART_OF.rel,
];
