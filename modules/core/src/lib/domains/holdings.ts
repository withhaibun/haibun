/**
 * What a caller holds, by the categories of the premises a proof starts from, and what follows from it: the domains that steps lead to from there, each labelled reachable and never
 * proved, since no step is called, and the steps that lead on but for one action the caller lacks. Each outcome states the path of steps that leads to it, and what each step on it lacks. Each count and each record is within what the caller may read, at the level and in
 * the window of time the read selects, so a category with nothing in it doesn't say whether nothing is held or the caller may not read it.
 */
import * as z from "zod";
import { AccessLevelSchema } from "./access-levels.js";
import { ActionSchema } from "./actions.js";
import { CountedFields } from "./counted-pages.js";
import { declareDomain } from "./declared-at.js";
import type { TDomainDefinition } from "./domain-definition.js";
import { DomainKeySchema } from "./domains.js";
import { HOLDINGS_IN_ORDER } from "./holding.js";
import { shownIn, VERDICT } from "./protocol.js";
import { IndividualAddressSchema } from "./references.js";
import { RecordSelectionSchema } from "../steps/domains/quad-types.js";
import { StepMethodSchema } from "../steps/domains/step-method.js";

/** The one label of a domain that steps lead to. It isn't a verdict: a verdict is of a statement that was checked. */
export const REACHABLE = "reachable";

/** The step a reader calls next, as every list of steps names it. */
const calledStep = { method: StepMethodSchema, stepperName: z.string(), stepName: z.string() };
/** The kinds of what a step lacks before it is called: an action its caller doesn't hold, or a value of a domain that its caller supplies, since nothing held or reached gives it. */
export const LACK = { action: "action", domain: "domain" } as const;
const LackSchema = z.discriminatedUnion("kind", [
	z.strictObject({ kind: z.literal(LACK.action), action: ActionSchema }),
	z.strictObject({ kind: z.literal(LACK.domain), domain: DomainKeySchema }),
]);
export type TLack = z.infer<typeof LackSchema>;
/** A step on a path, with the domains it takes from what is held or reached in an earlier round, and what it lacks. */
const PathStepSchema = z.strictObject({ ...calledStep, from: z.array(DomainKeySchema), lacks: z.array(LackSchema) });
export type TPathStep = z.infer<typeof PathStepSchema>;
/** The steps of a path, each after those whose products it takes, the last the one that returns the outcome. */
const path = z.array(PathStepSchema).nonempty();
/** The steps the caller may call now, since each domain they take is held or is theirs to supply. Those that take a domain held are listed first. */
export const ReadySchema = z.strictObject({ ...CountedFields, steps: z.array(PathStepSchema) });
/** A domain that steps lead to from what is held, at the first round of steps that reaches it, with each step that returns it there, and the path to the first of them. */
const ReachedDomainSchema = z.strictObject({
	domain: DomainKeySchema,
	label: z.literal(REACHABLE),
	round: z.number().int().positive(),
	by: z.array(PathStepSchema).nonempty(),
	path,
});
/** The domains reached, the nearest first. The count is of every domain reached, also where the read lists only the nearest. */
export const ReachableSchema = z.strictObject({ ...CountedFields, domains: z.array(ReachedDomainSchema) });
export type TReady = z.infer<typeof ReadySchema>;
export type TReachable = z.infer<typeof ReachableSchema>;
/** A step that leads on to a domain nothing else reaches, but for the one action among what it lacks, at the round where what it takes is ready, and the path that ends with it. */
const LackingStepSchema = PathStepSchema.extend({ path, round: z.number().int().positive(), domains: z.array(DomainKeySchema).nonempty() });
export const LackingSchema = z.strictObject({ ...CountedFields, steps: z.array(LackingStepSchema) });
export type TLacking = z.infer<typeof LackingSchema>;

/** A record held, by its address, which a page opens, and its title where its type declares one. A record that isn't settled states the verdict it is held at, and why. */
const HeldRecordSchema = IndividualAddressSchema.extend({
	title: z.string().optional(),
	verdict: z.enum([VERDICT.unknown, VERDICT.contradiction, VERDICT.refuted]).optional(),
	why: z.string().min(1).optional(),
});
export type THeldRecord = z.infer<typeof HeldRecordSchema>;
/** What is held of one domain: how many, the latest of them, and in `values` what has no record of its own, such as an action the caller holds. */
const HeldDomainSchema = z.strictObject({ domain: DomainKeySchema, ...CountedFields, records: z.array(HeldRecordSchema), values: z.array(z.string()).optional() });
export type THeldDomain = z.infer<typeof HeldDomainSchema>;
const HeldCategorySchema = z.strictObject({ category: z.enum(HOLDINGS_IN_ORDER), ...CountedFields, held: z.array(HeldDomainSchema) });
export type THeldCategory = z.infer<typeof HeldCategorySchema>;

export const DOMAIN_HOLDINGS = "holdings";
export const HoldingsSchema = z
	.strictObject({
		principal: z
			.string()
			.min(1)
			.nullable()
			.describe(
				"The principal whose holdings these are: the one whose key the call proved, or the one the instance acts as in a call of its own. Null where the caller proved no key.",
			),
		level: AccessLevelSchema.describe("The narrowest level the caller reads, which bounds each record and count."),
		selection: RecordSelectionSchema.describe("The level and the window of time that select the records held."),
		categories: z.array(HeldCategorySchema).length(HOLDINGS_IN_ORDER.length),
		ready: ReadySchema,
		reachable: ReachableSchema,
		lacking: LackingSchema,
	})
	.describe("What a caller holds, by category, and the domains that steps lead to from there, each reachable and none proved.");
export type THoldings = z.infer<typeof HoldingsSchema>;
/** What a caller holds as a reader of the step's products reads it. */
export const ShownHoldingsSchema = shownIn(HoldingsSchema);
export const holdingsDomainDefinition: TDomainDefinition = declareDomain({
	selectors: [DOMAIN_HOLDINGS],
	schema: HoldingsSchema,
	description: "What a caller holds and what it reaches from there",
});
