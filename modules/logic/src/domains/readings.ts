/**
 * What a reading reads from its step beside the steps of its statements: a quantifier's variable and range, a disjunction's
 * alternatives, and the parameters that state statements, in the order the step's phrase names them.
 */
import * as z from "zod";
import { DOMAIN_REFUSAL, RefusalCauseSchema } from "@haibun/core/lib/domains/refusal.js";
import { RemedySchema, refusalSaid } from "@haibun/core/lib/rpc-wire.js";
import { DOMAIN_STATEMENT } from "@haibun/core/lib/domains/domains.js";
import type { TDomainDefinition } from "@haibun/core/lib/domains/resources.js";
import type { TStepperStep } from "@haibun/core/lib/steps/domains/stepper.js";
import { stepParts } from "@haibun/core/lib/steps/domains/phrase.js";
import type { TStepArgs } from "@haibun/core/lib/domains/protocol.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";

/** How long until waits before it proves its statements again. */
export const UNTIL_RETRY_MS = 200;

/** The comma-separated statements of a disjunction. */
export const DOMAIN_ALTERNATIVES = "statement-alternatives";
/** The comma-separated statements of a conjunction, each proved in order. */
export const DOMAIN_CONJUNCTS = "statement-conjuncts";
/** The term of a failure that isn't a refusal: a step that failed without a cause actuality states. */
export const FAILED_CAUSE = "failed";
/** Why a statement didn't hold: the refusal's cause and its fields, its remedy and the refused step's seqPath, or, for a failure that
 *  isn't a refusal, the failed step's seqPath alone. A feature reads the fields; the refusal's text isn't among them. */
export const RefusalSchema = z.union([
	RefusalCauseSchema.and(z.object({ remedy: RemedySchema, seqPath: z.string().min(1) })),
	z.object({ cause: z.literal(FAILED_CAUSE), seqPath: z.string().min(1) }).strict(),
]);
export type TRefusal = z.infer<typeof RefusalSchema>;

/** Why a statement didn't hold, as a reader reads it: the refusal's cause and remedy in words, or the step that failed without a cause. */
export function refusalReason(refusal: TRefusal): string {
	if (refusal.cause === FAILED_CAUSE) return `the step at ${refusal.seqPath} failed without stating a cause`;
	const { remedy, seqPath: _seqPath, ...refused } = refusal;
	return refusalSaid(refused, remedy);
}

export const readingDomainDefinitions: TDomainDefinition[] = [
	declareDomain({ selectors: [DOMAIN_ALTERNATIVES], schema: z.string().min(1), written: true, statements: true, description: "The comma-separated statements of a disjunction" }),
	declareDomain({ selectors: [DOMAIN_CONJUNCTS], schema: z.string().min(1), written: true, statements: true, description: "The comma-separated statements of a conjunction" }),
	declareDomain({
		selectors: [DOMAIN_REFUSAL],
		schema: RefusalSchema,
		description:
			"Why a statement didn't hold: the refusal's cause with its fields, its remedy and the refused step's seqPath, or a failure's seqPath where the step failed without a refusal's cause",
	}),
];

/** A quantifier's variable and the domain whose members it ranges over. */
type TQuantifier = { what: string; domain: string };

/** Reads a quantifier's variable and domain from its arguments. */
export const quantifierOf = (args: TStepArgs): TQuantifier => ({ what: String(args.what), domain: String(args.domain) });

/** The parameters of a step whose domain is a statement, in the order its phrase names them. */
export const statementParams = (step: TStepperStep): string[] => stepParts(step).flatMap(({ name, domain }) => (domain === DOMAIN_STATEMENT ? [name] : []));
