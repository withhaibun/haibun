/**
 * What a reading reads from its step beside the steps of its statements: a quantifier's variable and range, and the parameters that
 * state statements, in the order the step's phrase names them.
 */
import * as z from "zod";
import { DOMAIN_REFUSAL, RefusalCauseSchema } from "@haibun/core/lib/domains/refusal.js";
import { RemedySchema, refusalSaid } from "@haibun/core/lib/rpc-wire.js";
import { takesOneStatement } from "@haibun/core/lib/domains/domains.js";
import type { TDomainDefinition } from "@haibun/core/lib/domains/resources.js";
import type { TStepperStep } from "@haibun/core/lib/steps/domains/stepper.js";
import { stepParts } from "@haibun/core/lib/steps/domains/phrase.js";
import { LIST_CONNECTIVES } from "@haibun/core/lib/steps/domains/connectives.js";
import type { TStepArgs } from "@haibun/core/lib/domains/protocol.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";

/** How long until waits before it proves its statements again. */
export const UNTIL_RETRY_MS = 200;

/** The term of a failure that isn't a refusal: a step that failed without a cause actuality states. */
export const FAILED_CAUSE = "failed";
/** Why a statement didn't hold: the refusal's cause and its fields, its remedy and the refused step's seqPath, or, for a failure that
 *  isn't a refusal, the failed step's seqPath, with what a check found (`found`) where the step states it. A feature reads the fields; the refusal's text isn't among them. */
const FailedStepSchema = z.object({ seqPath: z.string().min(1), found: z.record(z.string(), z.unknown()).optional() });
export const RefusalSchema = z.union([
	RefusalCauseSchema.and(FailedStepSchema.extend({ remedy: RemedySchema })),
	FailedStepSchema.extend({ cause: z.literal(FAILED_CAUSE) }).strict(),
]);
export type TRefusal = z.infer<typeof RefusalSchema>;

/** Why a statement didn't hold, as a reader reads it: the refusal's cause and remedy in words, or the step that failed without a cause. */
export function refusalReason(refusal: TRefusal): string {
	if (refusal.cause === FAILED_CAUSE) return `the step at ${refusal.seqPath} failed and gave no cause`;
	const { remedy, seqPath: _seqPath, found: _found, ...refused } = refusal;
	return refusalSaid(refused, remedy);
}

export const readingDomainDefinitions: TDomainDefinition[] = [
	declareDomain({
		selectors: [DOMAIN_REFUSAL],
		schema: RefusalSchema,
		description:
			"Why a statement didn't hold: the refusal's cause with its fields, its remedy and the refused step's seqPath, or a failure's seqPath where the step failed without a refusal's cause, and what a check found",
	}),
];

/** A quantifier's variable and the domain whose members it ranges over. */
type TQuantifier = { what: string; domain: string };

/** Reads a quantifier's variable and domain from its arguments. */
export const quantifierOf = (args: TStepArgs): TQuantifier => ({ what: String(args.what), domain: String(args.domain) });

/** The parameters of a step that take one statement each, in the order its phrase names them. */
export const statementParams = (step: TStepperStep): string[] => stepParts(step).flatMap(({ name, domain }) => (takesOneStatement(domain) ? [name] : []));
/** The parameter of a step that takes the statements `and` or `or` joins, where it takes them. */
export const joinedParam = (step: TStepperStep): string | undefined => stepParts(step).find(({ domain }) => LIST_CONNECTIVES.has(domain))?.name;
