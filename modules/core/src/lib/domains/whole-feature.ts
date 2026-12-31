/**
 * The whole feature: the features of every config whose runs a reader reads, in the order a review follows, with what each wrote and read of the concerns that steppers declare
 * and of the records that several features share, so one graph links the features of an application. The order is the one the features run in, which their traces give.
 */
import * as z from "zod";
import { DomainKeySchema } from "./domains.js";
import { IndividualAddressSchema } from "./references.js";

/** What a feature did with a concern or a record, as PROV names it: it wrote a record of it (`prov:generated`), or read what features wrote of it (`prov:used`). */
export const REACHED = { generated: "generated", used: "used" } as const;

/** The address of a feature's criterion, by which the unification states its verdict and a page opens it. */
const criterion = z.string().min(1);

/** A stop of the review path: a feature, each other whose writes it reads, which the path reaches before it, and those it forms a cycle with, where each reads what another wrote. */
const ReviewStopSchema = z.object({ criterion, after: z.array(criterion), among: z.array(criterion) }).strict();
export type TReviewStop = z.infer<typeof ReviewStopSchema>;

/** What features share: a concern, by its domain, or a record. */
const SharedSchema = z.union([z.object({ concern: DomainKeySchema }).strict(), z.object({ record: IndividualAddressSchema }).strict()]);
export type TShared = z.infer<typeof SharedSchema>;

const FeatureReachSchema = z.object({ criterion, did: z.enum(REACHED), of: SharedSchema }).strict();
export type TFeatureReach = z.infer<typeof FeatureReachSchema>;

export const WholeFeatureSchema = z.object({ path: z.array(ReviewStopSchema), reaches: z.array(FeatureReachSchema) }).strict();
export type TWholeFeature = z.infer<typeof WholeFeatureSchema>;
/** The whole feature of an instance without a feature's run that its reader reads. */
export const NO_FEATURES: TWholeFeature = { path: [], reaches: [] };
