/**
 * A claim's assertions and the correction that holds over it. A claim is a record whose
 * type declares the fields and edges that state it (`claim`), and its assertions are the EARL assertions of its claim test case
 * (`claimTestCase`). A correction is such an assertion whose outcome is `failed`. Of the assertions a reader reads, a manual one holds
 * over an automatic one, and of those the latest holds (`heldCorrection`), so a person's later `passed` supersedes a correction.
 */
import * as z from "zod";
import { AccessLevelSchema } from "../../domains/access-levels.js";
import { EARL_MODE, EARL_OUTCOME, EarlOutcomeSchema } from "../../domains/earl.js";

/** An assertion of a claim's test case as a reader reads it: the assertion, who made it, how, its result's outcome and what the result
 *  states, such as a correction's reason, when it was made, and the level it is held at. */
export const ClaimAssertionSchema = z
	.object({
		assertion: z.string().min(1),
		assertedBy: z.string().min(1),
		mode: z.enum(EARL_MODE),
		outcome: EarlOutcomeSchema,
		info: z.string().optional(),
		generatedAtTime: z.string().min(1),
		accessLevel: AccessLevelSchema,
		/** The assertion set whose member the assertion is, where a read under `assuming` composes it. */
		assumedIn: z.string().min(1).optional(),
		/** The signed request that made an attestation, as JSON text, which a quorum's count verifies again. */
		signedRequest: z.string().min(1).optional(),
	})
	.strict();
export type TClaimAssertion = z.infer<typeof ClaimAssertionSchema>;

/** The correction that holds over a claim: an assertion of its test case whose outcome is `failed`. */
export const HeldCorrectionSchema = ClaimAssertionSchema.extend({ outcome: z.literal(EARL_OUTCOME.failed) }).strict();
export type THeldCorrection = z.infer<typeof HeldCorrectionSchema>;
