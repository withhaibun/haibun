/**
 * A state badge: the state a view shows of a statement, a claim or a record, and the derivation of that state, which pressing the badge
 * opens. A state is a statement's status (`STATEMENT_STATUS`), or a record's staleness or revocation. A derivation is a remedy's open
 * kind (an individual, which names a passage by its selector, or a declaration's source), the step a reader calls next, or the record
 * of a step, whose derivation `derivation of step` reads, or the record of a test requirement, whose derivation `derivation of requirement` reads.
 */
import * as z from "zod";
import { STATEMENT_STATUS, STATUS_MARK } from "./protocol.js";
import { CallStepSchema, OpenDeclarationSchema, OpenRefSchema } from "../transport/domains/rpc-wire.js";
import { IndividualAddressSchema, type TIndividualAddress } from "./references.js";

/** The states a badge shows: each statement status, `stale` for a record a write it depends on ended as current, and `revoked`. */
export const BADGE_STATE = { ...STATEMENT_STATUS, stale: "stale", revoked: "revoked" } as const;
export type TBadgeState = (typeof BADGE_STATE)[keyof typeof BADGE_STATE];
/** The mark each state shows beside its word. */
export const BADGE_MARK = { ...STATUS_MARK, stale: "↻", revoked: "⊘" } as const satisfies Record<TBadgeState, string>;

/** The derivation that the record of a step names: the step's proof, which `derivation of step` reads. */
export const STEP_DERIVATION = "step-derivation";
export const StepDerivationSchema = z.object({ do: z.literal(STEP_DERIVATION), step: z.string().min(1) }).strict();

/** The derivation of a test requirement's verdict: the facts its proof read and the gaps beneath it, which `derivation of requirement` reads. */
export const REQUIREMENT_DERIVATION = "requirement-derivation";
export const RequirementDerivationSchema = z.object({ do: z.literal(REQUIREMENT_DERIVATION), requirement: IndividualAddressSchema }).strict();

/** What pressing a badge opens: a reference, a declaration's source, the step a reader calls next, a step's derivation, or a requirement's. */
export const BadgeDerivationSchema = z.discriminatedUnion("do", [OpenRefSchema, OpenDeclarationSchema, CallStepSchema, StepDerivationSchema, RequirementDerivationSchema]);
export type TBadgeDerivation = z.infer<typeof BadgeDerivationSchema>;

export const StateBadgeSchema = z.object({ state: z.enum(BADGE_STATE), derivation: BadgeDerivationSchema }).strict();
export type TStateBadge = z.infer<typeof StateBadgeSchema>;

/** The derivation of the step whose record is `step`. */
export const stepDerivation = (step: string): z.infer<typeof StepDerivationSchema> => ({ do: STEP_DERIVATION, step });

/** The derivation of the verdict of the test requirement `requirement`. */
export const requirementDerivation = (requirement: TIndividualAddress): z.infer<typeof RequirementDerivationSchema> => ({ do: REQUIREMENT_DERIVATION, requirement });
