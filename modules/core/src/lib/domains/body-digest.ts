/**
 * The digest a held Body states, which an anchor into the Body compares with the digest it states.
 */
import { contentHash } from "./content-address.js";
import { BODY_DIGEST, BodySchema } from "./web-annotation.js";

/** The digest a type indexes a text field by, and the digest an extraction of that text states: the hash of the text itself, which is
 *  what a Body's digest is for a Body's text. */
export const textDigestOf = (text: string): string => contentHash(text);

/** The digest a held Body states. */
export const BodyDigestSchema = BodySchema.pick({ [BODY_DIGEST]: true });

/** Returns the digest the fields of the held Body `bodyId` state. Throws where they don't state one, as a Body written before its write
 *  stamped digests doesn't. */
export function heldBodyDigest(bodyId: string, fields: unknown): string {
	const parsed = BodyDigestSchema.safeParse(fields);
	if (!parsed.success) throw new Error(`the Body "${bodyId}" the store holds doesn't state its digest. Write the Body again, so its write stamps the digest`);
	return parsed.data[BODY_DIGEST];
}
