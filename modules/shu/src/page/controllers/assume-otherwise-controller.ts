/**
 * The hypothesis of a badge's discussion as a view takes it: the pipeline over the page's calls, which read the assertion at its level
 * and write the set through the create call the read states.
 */
import { IndividualAddressSchema, type TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import type { TBadgeAssertion } from "../../domains/schemas.js";
import { assumeOtherwise, type TAssumeScope } from "../pipelines/assume-otherwise.js";
import { outcomeOf, type TCallOutcome } from "../pipelines/call-step.js";
import { followCall, recordReadAt } from "./read-controller.js";
import { recordOf } from "./record-controller.js";

/** The page's calls the hypothesis's write makes. */
const PAGE_ASSUME_SCOPE: TAssumeScope = {
	read: ({ persistedAs, id }, level) => recordReadAt(persistedAs, id, level),
	idOf: (record) => recordOf(record).statedId,
	write: (link) => outcomeOf(() => followCall(link, "assume otherwise: write the assertion set that states an assertion's other outcome", IndividualAddressSchema)),
	now: () => new Date().toISOString(),
};

/** Writes the assertion set that states the other outcome of `assertion`, the assertion a badge's state rests on, and returns the set's
 *  address, or the refusal of the first part refused. */
export const writeAssumedOtherwise = (assertion: TBadgeAssertion): Promise<TCallOutcome<TIndividualAddress>> => assumeOtherwise(PAGE_ASSUME_SCOPE, assertion);
