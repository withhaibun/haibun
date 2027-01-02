/**
 * The badges a view shows and what each one names: the badge of a record's staleness, of its held correction, of a revoked record, of
 * an assumed field, and of a statement's status, each with its derivation, and the records a discussion of a badge is about.
 */
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { BADGE_STATE, REQUIREMENT_DERIVATION, STEP_DERIVATION, stepDerivation, type TBadgeDerivation, type TStateBadge } from "@haibun/core/lib/domains/state-badge.js";
import { individualRemedy, partRemedy, REF_DENOTES, type TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { INFLUENCE_LABEL, SEQ_PATH_LABEL, type TAnnotationView } from "@haibun/core/lib/domains/resources.js";
import { CRED_CREDENTIAL_STATUS, NAMESPACE } from "@haibun/core/lib/domains/vocabularies.js";
import { INVALIDATION_LABEL, type TInvalidation } from "@haibun/core/lib/records/domains/invalidation.js";
import {
	CORRECTED_FIELD,
	DERIVATION_UNREAD,
	MODEL_DERIVED_FIELD,
	ModelDerivationSchema,
	CorrectionReadSchema,
	STALE_FIELD,
	STALENESS_UNREAD,
	StalenessSchema,
	type TCorrectionRead,
	type TDerivationUnread,
	type TModelDerivation,
	type TStaleness,
	type TStalenessUnread,
} from "@haibun/core/lib/records/domains/individual-with-edges.js";
import { EARL_LABEL, TEST_VERDICT_OF_OUTCOME, type TEarlOutcome } from "@haibun/core/lib/domains/earl.js";
import type { TEvidence, TRecordClaim } from "../domains/claims.js";
import { anIndividual, type TContextPattern } from "@haibun/core/lib/conversation/domains/context-patterns.js";
import type { TBadgeAssertion, TDiscussion } from "../../domains/schemas.js";
import { refOf } from "./markdown.js";
import { anchorOf } from "./annotations.js";

/** The sentence of the unknown badge of a record whose read didn't read its staleness, by why it didn't. */
const UNREAD_SENTENCE: Record<TStalenessUnread, string> = {
	[STALENESS_UNREAD.heldCopy]: "this page read the record from the copy it holds, which doesn't read whether a record it depends on was written after it",
};

/** What a stale badge opens: the invalidation that flags its record. */
export const invalidationDerivation = ({ id }: Pick<TInvalidation, "id">): TBadgeDerivation => individualRemedy({ persistedAs: INVALIDATION_LABEL, id });

/** The badge of `record`'s staleness `staleness`, with the sentence that states why it holds its state, or undefined where the record
 *  reads as current. A stale record's badge opens the invalidation, whose view links the invalidation that informed it, down to the
 *  invalidation of the written record, which names that record. A record whose read didn't read its staleness shows `unknown`, and
 *  its badge opens the record, whose read from the site reads its staleness. */
export function stalenessBadge(staleness: TStaleness, record: TIndividualAddress, of?: string): { badge: TStateBadge; sentence: string } | undefined {
	if ("unread" in staleness) return { badge: { state: BADGE_STATE.unknown, derivation: individualRemedy(record) }, sentence: UNREAD_SENTENCE[staleness.unread] };
	const { invalidation } = staleness;
	if (invalidation === null) return undefined;
	const badge = { state: BADGE_STATE.stale, derivation: invalidationDerivation(invalidation) };
	const sentence = `a record it depends on was written at ${invalidation.atTime}, after it was`;
	return { badge, sentence: of === undefined ? sentence : `${of}: ${sentence}` };
}

/** The staleness a row of a page carries under `STALE_FIELD`, or undefined where the read of the row doesn't state it, as of a row that
 *  isn't a record. */
export const stalenessOfRow = (row: Readonly<Record<string, unknown>>): TStaleness | undefined =>
	row[STALE_FIELD] === undefined ? undefined : StalenessSchema.parse(row[STALE_FIELD]);

/** The badge of the held correction `corrected` a record's read states, with the sentence that states who corrected the record's claim
 *  and why, and the assertion it rests on, or undefined where no correction holds or the read didn't read one. The badge opens the
 *  correction, an EARL assertion whose outcome is `failed`. */
export function correctionBadge(corrected: TCorrectionRead): { badge: TStateBadge; sentence: string; assertion: TBadgeAssertion } | undefined {
	if ("unread" in corrected || corrected.correction === null) return undefined;
	const { assertion, assertedBy, generatedAtTime, info, outcome, accessLevel } = corrected.correction;
	const badge = { state: BADGE_STATE.refuted, derivation: individualRemedy({ persistedAs: EARL_LABEL.assertion, id: assertion }) };
	return { badge, sentence: `${assertedBy} corrected its claim at ${generatedAtTime}${info === undefined ? "" : `: ${info}`}`, assertion: { assertion, outcome, accessLevel } };
}

/** The held correction a row of a page carries under `CORRECTED_FIELD`, or undefined where the read of the row doesn't state it, as of
 *  a query that doesn't state `corrections`. */
export const correctionOfRow = (row: Readonly<Record<string, unknown>>): TCorrectionRead | undefined =>
	row[CORRECTED_FIELD] === undefined ? undefined : CorrectionReadSchema.parse(row[CORRECTED_FIELD]);

/** The sentence of the unknown badge of a record whose read didn't state whether a model took part in it, by why it didn't. */
const DERIVATION_UNREAD_SENTENCE: Record<TDerivationUnread, string> = {
	[DERIVATION_UNREAD.heldCopy]: "this page read the record from the copy it holds, which doesn't read whether a model took part in it",
	[DERIVATION_UNREAD.unreadable]: "no access to see whether a model took part in it",
};

/** The badge of `record` where a model took part in what it states, which names each model and opens the first one's influence, or where the read doesn't state it, which shows `unknown`.
 *  Undefined where no model did. */
export function modelDerivedBadge(derivation: TModelDerivation, record: TIndividualAddress): { badge: TStateBadge; sentence: string } | undefined {
	if (derivation.verdict === VERDICT.refuted) return undefined;
	if (derivation.verdict === VERDICT.unknown)
		return { badge: { state: BADGE_STATE.unknown, derivation: individualRemedy(record) }, sentence: DERIVATION_UNREAD_SENTENCE[derivation.unread] };
	const influence = itemAt(derivation.influences, 0);
	const agents = [...new Set(derivation.influences.map(({ agent }) => agent))].join(" and ");
	return {
		badge: { state: BADGE_STATE.modelDerived, derivation: individualRemedy({ persistedAs: INFLUENCE_LABEL, id: influence.id }) },
		sentence: `${agents} took part in what it states`,
	};
}

/** What a row of a page states of the models that took part in it under `MODEL_DERIVED_FIELD`, or undefined where the read doesn't state them, as of a query that doesn't state `derivations`. */
// U-DECISION: a row and a card show the badge where a model took part and nothing where the read doesn't state it, since a list of one source's records would repeat the same unknown badge on
// each row. The record's own pane states the unknown state with its cause.
export function modelInfluencesOfRow(row: Readonly<Record<string, unknown>>): TModelDerivation | undefined {
	const derivation = row[MODEL_DERIVED_FIELD] === undefined ? undefined : ModelDerivationSchema.parse(row[MODEL_DERIVED_FIELD]);
	return derivation?.verdict === VERDICT.unknown ? undefined : derivation;
}

/** The badge of the EARL outcome `outcome` a record states, itself or through its result, which opens the record `statedBy` that states it. */
export const outcomeBadge = (outcome: TEarlOutcome, statedBy: TIndividualAddress): { badge: TStateBadge; sentence: string } => ({
	badge: { state: TEST_VERDICT_OF_OUTCOME[outcome], derivation: individualRemedy(statedBy) },
	sentence: `its outcome is ${outcome}`,
});

/** The stale badge of the note `note` on an earlier text of its Body, which opens the note's anchor: the digest of the text the note
 *  quoted and the Body it quoted. */
export const noteStaleBadge = (note: TAnnotationView): TStateBadge => ({ state: BADGE_STATE.stale, derivation: individualRemedy(anchorOf(note)) });

/** The badge of a claim's verdict, which opens the derivation of the step that made it, or the record that shows how it was made where that isn't a step. */
export const claimBadge = ({ verdict, madeBy }: Pick<TRecordClaim, "verdict" | "madeBy">): TStateBadge => ({
	state: verdict,
	derivation: madeBy.label === SEQ_PATH_LABEL ? stepDerivation(madeBy.id) : individualRemedy({ persistedAs: madeBy.label, id: madeBy.id }),
});

/** The badge of a field that the passage `evidence` quotes and a claim hasn't determined, which opens the passage in its source. */
export const assumedBadge = ({ source, quote }: Pick<TEvidence, "source" | "quote">): TStateBadge => ({
	state: BADGE_STATE.assumed,
	derivation: partRemedy({ persistedAs: source.label, id: source.id }, quote),
});

/** The IRIs of the W3C VC relation from a credential to the status list that publishes its status, as a CURIE and expanded. */
const STATUS_LIST_IRIS: ReadonlySet<string> = new Set([CRED_CREDENTIAL_STATUS, CRED_CREDENTIAL_STATUS.replace("cred:", NAMESPACE.cred)]);

// X-DECISION: a revoked record that one status list publishes derives its revocation from the list, which a verifier reads. A record
// without one, such as a capability, states its revocation in its own revoked field, and a record that lists publish by purpose, as
// Bitstring Status Lists do, names its lists in its own view, so the badge of each opens the record.
/** The badge of the revoked record `record`, whose edges are `edges` and whose fields' IRIs `iriOf` reads: it opens the status list
 *  the record's one `cred:credentialStatus` edge names, or the record where it names none or several. */
export function revokedBadge(
	record: TIndividualAddress,
	edges: readonly { type: string; target: Record<string, unknown> }[],
	iriOf: (field: string) => string | undefined,
): TStateBadge {
	const lists = edges
		.filter((edge) => STATUS_LIST_IRIS.has(iriOf(edge.type) ?? ""))
		.map(({ target }) => refOf(REF_DENOTES.individual, { persistedAs: target["@type"], id: target.id }));
	const [list] = lists;
	const opened = lists.length === 1 && list?.kind === REF_DENOTES.individual ? list.target : record;
	return { state: BADGE_STATE.revoked, derivation: individualRemedy(opened) };
}

/** The records a derivation names, which a discussion of its badge is about: the record of a step, the requirement whose verdict it
 *  derives, or the individual a reference opens. */
export function derivationPatterns(derivation: TBadgeDerivation): TContextPattern[] {
	if (derivation.do === STEP_DERIVATION) return [anIndividual(SEQ_PATH_LABEL, derivation.step)];
	if (derivation.do === REQUIREMENT_DERIVATION) return [anIndividual(derivation.requirement.persistedAs, derivation.requirement.id)];
	if (derivation.do !== "open") return [];
	const ref = refOf(derivation.ref.kind, derivation.ref.target);
	return ref?.kind === REF_DENOTES.individual ? [anIndividual(ref.target.persistedAs, ref.target.id)] : [];
}

/** The discussion of a badge about `about` whose derivation is `derivation`, replying to `turn` where the badge is inside a turn, with
 *  the assertion `assertion` the badge's state rests on, where it rests on one. */
export function discussionOf(about: TIndividualAddress | null, derivation: TBadgeDerivation, turn: string | undefined, assertion?: TBadgeAssertion): TDiscussion {
	const patterns = [...(about === null ? [] : [anIndividual(about.persistedAs, about.id)]), ...derivationPatterns(derivation)];
	const distinct = [...new Map(patterns.map((pattern) => [JSON.stringify(pattern), pattern])).values()];
	return { patterns: distinct, ...(turn === undefined ? {} : { inReplyTo: turn }), ...(assertion === undefined ? {} : { assertion }) };
}
