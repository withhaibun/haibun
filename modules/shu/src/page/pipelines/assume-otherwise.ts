/**
 * Writes the hypothesis a badge's discussion offers: reads the assertion the badge's state rests on, at the assertion's level, states
 * its other outcome as the one member of an assertion set, and writes the set through the create call the assertion's read states,
 * with the set's type and its data. Each part the read doesn't state is refused with the remedy that opens the assertion: an outcome
 * that has another, the assertion's subject or its test case, and the create call, which a read offers a key that holds its action.
 */
import { EARL_LABEL } from "@haibun/core/lib/domains/earl.js";
import type { TCallLink } from "@haibun/core/lib/domains/hypermedia.js";
import { REFUSAL_CAUSE, type TRefusalCause } from "@haibun/core/lib/domains/refusal.js";
import type { AccessLevel } from "@haibun/core/lib/domains/resources.js";
import { individualRemedy, type TIndividualAddress } from "@haibun/core/lib/domains/typed-links.js";
import type { TIndividualWithEdges } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import { refusalSaid } from "@haibun/core/lib/rpc-wire.js";
import type { TBadgeAssertion } from "../../domains/schemas.js";
import { assertionAddress, memberOtherwise, setOtherwise } from "../derivations/assume-otherwise.js";
import { callsAmongLinksOf } from "../derivations/card-model.js";
import { CREATE_PARAM, RECORD_CREATE_REL } from "../domains/claims.js";
import type { TCallOutcome } from "./call-step.js";

/** What the hypothesis's write reads and calls: a record at a level, the id a read record states, the call a record's link names, which
 *  returns the address of the record it created, and the page's clock. */
export type TAssumeScope = {
	readonly read: (record: TIndividualAddress, level: AccessLevel) => Promise<TCallOutcome<TIndividualWithEdges>>;
	readonly idOf: (record: Record<string, unknown>) => string | undefined;
	readonly write: (link: TCallLink) => Promise<TCallOutcome<TIndividualAddress>>;
	readonly now: () => string;
};

/** The refusal of a hypothesis of `assertion`, whose read doesn't state `field`, for `issue`. Its remedy opens the assertion. */
function unstated(assertion: TIndividualAddress, field: string, issue: string): TCallOutcome<never> {
	const refused: TRefusalCause = { cause: REFUSAL_CAUSE.invalid, field, issue };
	const remedy = individualRemedy(assertion);
	return { ok: false, refusal: { refused, remedy, error: refusalSaid(refused, remedy) } };
}

/** Writes the assertion set that states the other outcome of `assertion`, and returns the set's address, or the refusal of the first
 *  part refused. */
export async function assumeOtherwise(scope: TAssumeScope, assertion: TBadgeAssertion): Promise<TCallOutcome<TIndividualAddress>> {
	const address = assertionAddress(assertion);
	const read = await scope.read(address, assertion.accessLevel);
	if (!read.ok) return read;
	const stated = memberOtherwise(assertion, read.value.edges, scope.idOf);
	if ("lacks" in stated)
		return unstated(
			address,
			stated.lacks,
			stated.lacks === "outcome" ? `the outcome ${assertion.outcome} doesn't have another` : `the assertion's read doesn't state its ${stated.lacks}`,
		);
	const create = callsAmongLinksOf(read.value.vertex)[RECORD_CREATE_REL];
	if (create?.params?.[CREATE_PARAM.label] === undefined)
		return unstated(address, RECORD_CREATE_REL, "the assertion's read doesn't offer this page's key the call that creates a record of a type");
	const data = setOtherwise(assertion, stated.member, scope.now());
	return scope.write({ ...create, params: { ...create.params, [CREATE_PARAM.label]: EARL_LABEL.assertionSet, [CREATE_PARAM.data]: data } });
}
