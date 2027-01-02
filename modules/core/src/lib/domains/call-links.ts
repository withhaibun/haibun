/**
 * The links to the calls a record or a view offers: the step a link runs and its parameters, the step a record offers with how a
 * page runs it, and the link a step's declaration states.
 */
import * as z from "zod";
import { RequirementFields, requirementsOf, type TRequirements } from "./actions.js";
import { CALL_INVOKE, CallInvokeSchema, type TCallInvoke } from "./resources.js";
import { describedWithContract, type TContractSentences } from "../steps/domains/contract.js";

/** The placeholders of a link's waypoint call (`WAYPOINT_ENSURE_METHOD`) that a page fills: the one a reader or a count fills, with the type of the record
 *  it names where it names one, and the one that takes the passage a reader selects in the record's text. */
export const WaypointFillsSchema = z.object({ input: z.string().min(1).optional(), inputType: z.string().min(1).optional(), selection: z.string().min(1).optional() }).strict();
export type TWaypointFills = z.infer<typeof WaypointFillsSchema>;

/** The IANA link relations a dereferenced record states among its links: `self` reads the record again, `collection` reads its
 *  type's records, `describes` reads the records of the type it describes (RFC 6892), and `edit` writes its fields (RFC 5023). `propose` proposes the call of `edit` as a change request, for a reader who may not make it. `remove` is the call that removes the record with what it owns. `create` is the call that creates a record of a type, with the type and the data under
 *  the call's params, `recall` is the call that recalls a claim for a reason a reader states, and `content` is the read of the bytes a
 *  record describes, as a File's, which the record's content address serves. `alternate` reads the record in the format its own type is stated in, as a step's
 *  proof is in N3. A
 *  page resolves an operation on a record through the link its record states, rather than naming a step. */
export const RECORD_REL = {
	self: "self",
	collection: "collection",
	describes: "describes",
	edit: "edit",
	propose: "propose",
	remove: "remove",
	create: "create",
	recall: "recall",
	content: "content",
	alternate: "alternate",
} as const;

/** A call a link names: the step it runs, by method, and the parameters it takes. A view's `next` is one, and so is the
 *  link a record offers to read it. */
export const CallLinkSchema = z.object({
	method: z.string(),
	params: z.record(z.string(), z.unknown()).optional(),
	/** What following the link does, where a reader is offered it: a link that states it is one a page offers as a control. */
	summary: z.string().optional(),
	/** How a page runs the call, where the call a record offers states it. */
	invoke: CallInvokeSchema.optional(),
	/** Whether a record's card shows the call first. */
	primary: z.literal(true).optional(),
	/** The fields of the record that the call can state, where it can't state each field its type declares. */
	fields: z.array(z.string()).optional(),
	/** Where the link calls a waypoint, the placeholders of its call that a page fills. */
	waypointFills: WaypointFillsSchema.optional(),
});
export type TCallLink = z.infer<typeof CallLinkSchema>;

/** A record's `_links`: each call its reader may follow, by the call's relation. */
export const CallLinksSchema = z.record(z.string(), CallLinkSchema);
export type TCallLinks = z.infer<typeof CallLinksSchema>;

/** A link to a step that takes a record: the step's description as its summary, whether it reads or acts, what a call of
 *  it requires, and whether it is a kaname step of the record's type, which a viewport shows first. */
/** What a step a link names does: it reads, or it acts. */
export const STEP_ASKS = { read: "read", act: "act" } as const;

export const StepLinkSchema = CallLinkSchema.extend({
	summary: z.string(),
	asks: z.enum([STEP_ASKS.read, STEP_ASKS.act]),
	...RequirementFields,
	kaname: z.literal(true).optional(),
});
export type TStepLink = z.infer<typeof StepLinkSchema>;

/** A step offered on a record: its verb phrase as a control's label, how many inputs remain to be filled, and an optional link relation. */
export const RecordStepSchema = StepLinkSchema.extend({
	verb: z.string().min(1),
	unboundCount: z.number().int().nonnegative(),
	rel: z.string().optional(),
	/** The media type of the step's description, where the step declares one, carried onto the step a record offers. */
	descriptionMedia: z.string().optional(),
	invoke: CallInvokeSchema,
	primary: z.literal(true).optional(),
});
export type TRecordStep = z.infer<typeof RecordStepSchema>;

/** The refusal for a call that states it runs at once while the reader still has inputs to fill. */
export const runsImmediatelyRefusal = (method: string, unboundCount: number): string =>
	`a call to ${method} is declared to run immediately, but the reader must still fill ${unboundCount} of its inputs`;

/** The refusal for a call that states it takes one input in place while the reader has another number of inputs to fill. */
export const inlineInputRefusal = (method: string, unboundCount: number): string =>
	`a call to ${method} is declared to take one input that the reader fills in place, but the reader must still fill ${unboundCount} of its inputs`;

/**
 * Returns how a page runs a step a record offers: a read whose inputs the record fills runs at once, and a call states it runs at
 * once (`direct`) where the record fills the inputs it requires, or with one field in place (`inline`) where one input remains.
 * Another call opens its step's form. Throws where a call states a way its step's inputs don't fit, since a page wouldn't run it as stated.
 */
export function invokeOf(step: Pick<TRecordStep, "method" | "asks" | "unboundCount"> & { requiredCount: number }, stated: TCallInvoke | undefined): TCallInvoke {
	if (stated === CALL_INVOKE.direct && step.requiredCount !== 0) throw new Error(runsImmediatelyRefusal(step.method, step.requiredCount));
	if (stated === CALL_INVOKE.inline && step.unboundCount !== 1) throw new Error(inlineInputRefusal(step.method, step.unboundCount));
	if (stated !== undefined) return stated;
	return step.asks === STEP_ASKS.read && step.unboundCount === 0 ? CALL_INVOKE.direct : CALL_INVOKE.form;
}

/** Returns the link to a step, from what its declaration states, with `params` naming the record it takes. */
export const stepLinkOf = (
	step: { method: string; description: string; read: boolean; kaname: boolean; contract?: TContractSentences } & TRequirements,
	params?: Record<string, unknown>,
): TStepLink => ({
	method: step.method,
	...(params === undefined ? {} : { params }),
	summary: describedWithContract(step),
	asks: step.read ? STEP_ASKS.read : STEP_ASKS.act,
	...requirementsOf(step),
	...(step.kaname ? { kaname: true } : {}),
});
