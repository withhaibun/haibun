/**
 * Why a step or a call was refused, as data a feature asserts and a page renders. A refusal is a decision actuality states: the
 * cause names what the refused call lacked or conflicted with, and the refusal's remedy names what the person does next. Its display
 * text is derived from the cause and the remedy. A failure that isn't a refusal, such as an element a page doesn't hold, states
 * its message alone.
 */
import * as z from "zod";
import { ClaimWitnessSchema, DisjointnessWitnessSchema, statedBySaid } from "../records/domains/axioms.js";
import { IndividualAddressSchema, type TIndividualAddress } from "./references.js";
import { VERDICT } from "./protocol.js";
import { CAVEAT_TYPE } from "./caveats.js";
import { limitSaid, ReaderLimitSchema, receivedSaid } from "./readable.js";
import { notRecordOf, REFUSAL_CAUSE } from "./refusal-terms.js";

export { CAUSED_REFUSAL, REFUSAL_CAUSE, RefusalError, RELOAD, REMEDY } from "./refusal-terms.js";

/** Why the statement a negation or a reading of the unknown holds over didn't hold, which each returns: the refusal's cause, remedy
 *  and seqPath. A feature reads its fields, so `matches` refuses a value of this domain. */
export const DOMAIN_REFUSAL = "refusal";

/** The stated bound a call or an attempt exceeds: a capability's target or expiry, a level, the dependents one invalidation flags, the
 *  dependency edges between a write and an invalidation, the standing queries one write is matched against, the records one bounded
 *  read returns, the runs a supervisor holds that haven't ended, the test runs that stand at once, the test runs one question to a
 *  model starts, and what a capability's caveat admits of the host, the port and the executable a step opens. */
export const EXCEEDED_BOUND = {
	target: "target",
	expires: "expires",
	accessLevel: "accessLevel",
	dependents: "dependents",
	depth: "depth",
	standingQueries: "standingQueries",
	records: "records",
	redispatches: "redispatches",
	runningRuns: "runningRuns",
	standingRuns: "standingRuns",
	runsOfQuestion: "runsOfQuestion",
	hostCaveat: CAVEAT_TYPE.host,
	portRangeCaveat: CAVEAT_TYPE.portRange,
	executableCaveat: CAVEAT_TYPE.executable,
} as const;
export type TExceededBound = (typeof EXCEEDED_BOUND)[keyof typeof EXCEEDED_BOUND];
/** The exceeded bounds of the authority a call presents, whose refusal states the capability as the holder of the bound. */
const AUTHORITY_BOUNDS: readonly string[] = [
	EXCEEDED_BOUND.target,
	EXCEEDED_BOUND.expires,
	EXCEEDED_BOUND.accessLevel,
	EXCEEDED_BOUND.hostCaveat,
	EXCEEDED_BOUND.portRangeCaveat,
	EXCEEDED_BOUND.executableCaveat,
];
/** Why the egress refuses a destination: an address on a private network, a scheme it doesn't send through, or a host its list doesn't hold. */
export const EGRESS_BLOCK = { privateAddress: "private-address", scheme: "scheme", unlisted: "unlisted" } as const;

/** A record that names a record the instance doesn't hold, and the relation it names it by. */
const NamingRecordSchema = z.object({ record: IndividualAddressSchema, rel: z.string().min(1) }).strict();

/** The document whose declaration anchor a link to an unheld record names: its record, whether the instance holds it, and whether the
 *  feature that read the link still runs, so a later step of it may read the document. */
const DefiningDocumentSchema = z.object({ record: IndividualAddressSchema, held: z.boolean(), featureRuns: z.boolean() }).strict();

/** How long the instance holds the records of a type that it doesn't keep: those of the feature in progress. */
export const HELD_WHILE = { featureRuns: "feature-runs" } as const;

/** The instance doesn't hold the record a reference names, or holds it for another holder. Where the instance holds it as a reference, it
 *  states the records that name it (`namedBy`), whether its read left others unread (`namedByMore`), and the document the link that named it names (`definedBy`). Where the instance holds the
 *  records of its type for a time alone, it states that time (`heldWhile`). Where the reference names a party that the call doesn't act for, `acting` states the action that the party would have
 *  to delegate to `holder`, and the party's controller where its root names one to the call. */
export const UnheldCauseSchema = z
	.object({
		cause: z.literal(REFUSAL_CAUSE.unheld),
		ref: IndividualAddressSchema,
		holder: z.string().optional(),
		namedBy: z.array(NamingRecordSchema).optional(),
		namedByMore: z.literal(true).optional(),
		definedBy: DefiningDocumentSchema.optional(),
		heldWhile: z.enum(HELD_WHILE).optional(),
		acting: z
			.object({ action: z.string().min(1).optional(), controlledBy: z.string().min(1).optional() })
			.strict()
			.optional(),
	})
	.strict();
export type TUnheldCause = z.infer<typeof UnheldCauseSchema>;
/** An automatic writer states a claim a person corrected at the claim's level or a broader one: the claim, and the correction where the caller reads it. */
export const CorrectedCauseSchema = z
	.object({ cause: z.literal(REFUSAL_CAUSE.corrected), claim: IndividualAddressSchema, correction: IndividualAddressSchema.optional() })
	.strict();

/** A call of a model's turn sends to a receiver that doesn't receive what the turn reads: the receiver, what it receives and what the turn opened at. */
export const SendsAboveCauseSchema = z.object({ cause: z.literal(REFUSAL_CAUSE.sendsAbove), to: z.string().min(1), receives: ReaderLimitSchema, turn: ReaderLimitSchema }).strict();

/** The caller doesn't hold the action the step requires. `step` names the step that requires it, which can be one beneath the step called, where a step refused it. */
export const LacksActionCauseSchema = z.object({ cause: z.literal(REFUSAL_CAUSE.lacksAction), action: z.string().min(1), step: z.string().min(1).optional() }).strict();

/** Why a step or a call was refused. */
export const RefusalCauseSchema = z.discriminatedUnion("cause", [
	LacksActionCauseSchema,
	/** The call or the attempt exceeds a stated bound: the bound, the value the call or the attempt states and the value the bound holds.
	 *  The bound is the authority's a call presents, or one a pipeline states for a set it reads or writes, such as the dependents one
	 *  invalidation flags. */
	z.object({ cause: z.literal(REFUSAL_CAUSE.exceeds), bound: z.enum(EXCEEDED_BOUND), stated: z.string(), held: z.string() }).strict(),
	/** A claim K refutes, or whose verdict is unknown, with its witness. */
	z
		.object({ cause: z.literal(REFUSAL_CAUSE.witness), verdict: z.enum([VERDICT.refuted, VERDICT.unknown]), witness: z.union([ClaimWitnessSchema, DisjointnessWitnessSchema]) })
		.strict(),
	/** A party outside the instance refused, with its HTTP status and its code. */
	z.object({ cause: z.literal(REFUSAL_CAUSE.stated), status: z.number().int(), code: z.string().min(1) }).strict(),
	/** The one egress refused a destination. */
	z
		.object({ cause: z.literal(REFUSAL_CAUSE.egress), destination: z.string().min(1), block: z.enum([EGRESS_BLOCK.privateAddress, EGRESS_BLOCK.scheme, EGRESS_BLOCK.unlisted]) })
		.strict(),
	/** A record isn't in a state the step requires: the record, its state and the states the step requires. */
	z.object({ cause: z.literal(REFUSAL_CAUSE.lifecycle), record: IndividualAddressSchema, state: z.string().min(1), requires: z.array(z.string()).min(1) }).strict(),
	/** A record changed since the caller read it: the record, the version read and the version held. */
	z.object({ cause: z.literal(REFUSAL_CAUSE.stale), record: IndividualAddressSchema, read: z.string().min(1), held: z.string().min(1) }).strict(),
	UnheldCauseSchema,
	/** A field states another value than the one the instance derives or holds for it. */
	z.object({ cause: z.literal(REFUSAL_CAUSE.mismatch), field: z.string().min(1), expected: z.string(), stated: z.string() }).strict(),
	/** A field's value doesn't parse, with the issue its parse states. */
	z.object({ cause: z.literal(REFUSAL_CAUSE.invalid), field: z.string().min(1), issue: z.string().min(1) }).strict(),
	/** The step runs only as the call another step invokes. */
	z.object({ cause: z.literal(REFUSAL_CAUSE.uninvoked), requires: z.string().min(1) }).strict(),
	/** The call doesn't prove a key that holds the instance's delegation. The cause doesn't name the method or the action the step
	 *  requires, so it is the same whether the step exists. */
	// X-DECISION: the gate's refusal of an unproven caller is a cause of its own. `lacks-action` names an action, which an unproven
	// caller doesn't receive, since the action differs by method and would show which steps actuality registers.
	z.object({ cause: z.literal(REFUSAL_CAUSE.unproven) }).strict(),
	/** Records reach one another through a relation whose reading requires an order, such as a task's prerequisites: the relation and
	 *  the records of the cycle in the order the read states them. */
	z.object({ cause: z.literal(REFUSAL_CAUSE.cycle), rel: z.string().min(1), records: z.array(IndividualAddressSchema).min(1) }).strict(),
	CorrectedCauseSchema,
	/** A record's quorum doesn't hold: the record, the count of distinct principals its quorum requires, and the principals whose
	 *  attestation counts toward it. */
	// X-DECISION: `required` is at least 1, not 2, since a quorum of 1 is refused too where no principal that holds the grant action attests.
	z.object({ cause: z.literal(REFUSAL_CAUSE.quorum), record: IndividualAddressSchema, required: z.number().int().min(1), attested: z.array(z.string().min(1)) }).strict(),
	SendsAboveCauseSchema,
	/** A period the statement requires to have ended hasn't: when it ends, and the time the statement was verified at. */
	z.object({ cause: z.literal(REFUSAL_CAUSE.unelapsed), ends: z.iso.datetime(), verifiedAt: z.iso.datetime() }).strict(),
]);
export type TRefusalCause = z.infer<typeof RefusalCauseSchema>;

/** Returns an individual's address as text, `Type:id`. */
const addressSaid = ({ persistedAs, id }: TIndividualAddress): string => `${persistedAs}:${id}`;

/** Returns what names an unheld record and the document that declares it, as the clauses that follow the record in `causeSaid`. */
function unheldSaid({ ref, namedBy, namedByMore, definedBy, heldWhile }: TUnheldCause): string {
	if (heldWhile !== undefined) return `. ${ref.persistedAs} records are kept in memory for the feature in progress only, so a record an earlier feature wrote can't be read`;
	const more = namedByMore === undefined ? "" : ", and other records refer to it too";
	const named =
		namedBy === undefined || namedBy.length === 0 ? "" : `, which ${namedBy.map(({ record, rel }) => `${addressSaid(record)} refers to through ${rel}`).join(" and ")}${more}`;
	if (definedBy === undefined) return named;
	const document = addressSaid(definedBy.record);
	const held = definedBy.held ? "" : `, and this instance has no record of ${document} either`;
	return `${named}; it is declared in ${document}${held}${definedBy.featureRuns ? `. The feature that read the link is still running, so one of its later steps may read ${document}` : ""}`;
}

/** Why the egress blocks a destination, as text. */
const EGRESS_BLOCK_SAID: Record<(typeof EGRESS_BLOCK)[keyof typeof EGRESS_BLOCK], string> = {
	[EGRESS_BLOCK.privateAddress]: "it is an address on a private network",
	[EGRESS_BLOCK.scheme]: "its scheme isn't one this instance sends through",
	[EGRESS_BLOCK.unlisted]: "it isn't in the list of allowed destinations",
};

/** The clause that states a claim's subsumption and its verdict, as a refusal's cause says it. */
export const subsumptionVerdictClause = (subsumption: string, verdict: string): string => `the claim ${subsumption} is ${verdict}`;
/** The issue of a value its schema doesn't parse, as an invalid refusal states it: the issue's code, or the message of a custom check, whose
 *  code names no check and whose message is what the check states. */
export const parseIssueOf = (issue: z.core.$ZodIssue): string => (issue.code === "custom" ? issue.message : issue.code);
/** The start of the refusal of a field whose value isn't valid, which the field's issue completes. */
export const invalidFieldLead = (field: string): string => `${field} is invalid: `;

/** The statement that a caller lacks the action it calls. */
export const lacksActionSaid = (action: string): string => `the caller isn't allowed the action ${action}`;

/** States that a call doesn't act for a party, who the party's controller is where the refusal names it, and the delegation that would allow the call. */
function actingSaid({ ref, holder = "the call" }: TUnheldCause, { action, controlledBy }: NonNullable<TUnheldCause["acting"]>): string {
	const controller = controlledBy === undefined ? "" : `, which ${controlledBy} controls`;
	const delegation = action === undefined ? "" : `. ${controlledBy ?? `Whoever controls ${ref.id}`} can delegate ${action} over ${ref.id} to ${holder}`;
	return `${holder} doesn't act for ${ref.id}${controller}${delegation}`;
}

/** Returns a refusal's cause as text, for a log, a page that can't render the cause's fields, and an MCP result. */
export function causeSaid(refused: TRefusalCause): string {
	switch (refused.cause) {
		case REFUSAL_CAUSE.lacksAction:
			return lacksActionSaid(refused.action);
		case REFUSAL_CAUSE.exceeds:
			return AUTHORITY_BOUNDS.includes(refused.bound)
				? `the call exceeds what the caller's capability allows for ${refused.bound}: the call has ${refused.stated}, and the capability allows ${refused.held}`
				: `the attempt exceeds the limit on ${refused.bound}: it has ${refused.stated}, and the limit is ${refused.held}`;
		case REFUSAL_CAUSE.witness: {
			const { witness } = refused;
			return "statedBy" in witness
				? `the claim is ${refused.verdict}: the records make ${addressSaid(witness.individual)} a member of both ${witness.disjoint.join(" and ")}, and those two classes are disjoint (${statedBySaid(witness.statedBy)})`
				: `${subsumptionVerdictClause(witness.subsumption, refused.verdict)}${witness.members.length === 0 ? "" : `: ${witness.members.map(addressSaid).join(", ")} are in the narrower class and not in the wider one`}`;
		}
		case REFUSAL_CAUSE.stated:
			return `a party outside this instance refused with HTTP status ${refused.status} and code ${refused.code}`;
		case REFUSAL_CAUSE.egress:
			return `this instance doesn't allow an outgoing connection to ${refused.destination}: ${EGRESS_BLOCK_SAID[refused.block]}`;
		case REFUSAL_CAUSE.lifecycle:
			return `${addressSaid(refused.record)} is ${refused.state}, and the step only works on a record that is ${refused.requires.join(" or ")}`;
		case REFUSAL_CAUSE.stale:
			return `${addressSaid(refused.record)} changed after the caller read it: the caller read version ${refused.read}, and the stored version is ${refused.held}`;
		case REFUSAL_CAUSE.unheld:
			if (refused.acting !== undefined) return actingSaid(refused, refused.acting);
			return refused.holder === undefined
				? `this instance has no record ${addressSaid(refused.ref)}${unheldSaid(refused)}`
				: `${addressSaid(refused.ref)} ${notRecordOf(refused.holder)}`;
		case REFUSAL_CAUSE.mismatch:
			return `${refused.field} is ${refused.stated}, and this instance expects ${refused.expected}`;
		case REFUSAL_CAUSE.invalid:
			return `${invalidFieldLead(refused.field)}${refused.issue}`;
		case REFUSAL_CAUSE.uninvoked:
			return `the step can't be called directly: it runs only when ${refused.requires} invokes it`;
		case REFUSAL_CAUSE.unproven:
			return "the call isn't signed by a key that this instance has delegated to";
		case REFUSAL_CAUSE.cycle:
			return `${refused.records.map(addressSaid).join(", ")} form a cycle through ${refused.rel}, so they can't be put in order`;
		case REFUSAL_CAUSE.corrected:
			return `a person corrected ${addressSaid(refused.claim)} in ${refused.correction === undefined ? "an assertion that this call can't read" : addressSaid(refused.correction)}, so an automatic writer can't write that claim again`;
		case REFUSAL_CAUSE.quorum:
			return `${addressSaid(refused.record)} needs a quorum of ${refused.required}, and ${refused.attested.length === 0 ? "no principal that is allowed the grant action has attested" : `only ${refused.attested.join(", ")} attested`}`;
		case REFUSAL_CAUSE.sendsAbove:
			return `the model's turn reads at ${limitSaid(refused.turn)}, and ${refused.to} receives ${receivedSaid(refused.receives)}. A model writes what it sends from what its turn reads. Ask the question again at ${limitSaid(refused.receives)}`;
		case REFUSAL_CAUSE.unelapsed:
			// The text leaves out the time of verification, which the cause states, so a statement verified again before the end states the same reason and a standing query writes nothing.
			return `the period ends at ${refused.ends}, which is after the time of verification`;
	}
}
