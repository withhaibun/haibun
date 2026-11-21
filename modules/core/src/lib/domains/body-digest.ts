/**
 * The digest a held Body states, which an anchor into the Body compares with the digest it states.
 */
import { BODY_DIGEST, BodySchema } from "./resources.js";

/** The digest a held Body states. */
export const BodyDigestSchema = BodySchema.pick({ [BODY_DIGEST]: true });

/** Returns the digest the fields of the held Body `bodyId` state. Throws where they don't state one, as a Body written before its write
 *  stamped digests doesn't. */
export function heldBodyDigest(bodyId: string, fields: unknown): string {
	const parsed = BodyDigestSchema.safeParse(fields);
	if (!parsed.success) throw new Error(`the Body "${bodyId}" the store holds doesn't state its digest. Write the Body again, so its write stamps the digest`);
	return parsed.data[BODY_DIGEST];
}
