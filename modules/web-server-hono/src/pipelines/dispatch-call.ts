/**
 * A call to one of actuality's steps from outside a feature, as `/rpc` and MCP carry it. A call is refused before its
 * input is read, and alike whether its step exists, so a refusal doesn't map the steps a caller may not call. A call it
 * may make is validated and built into a feature step, at a path this host allocates under the step the call acts under,
 * and runs as whoever proved themselves at the boundary, holding only what the request presented.
 */
import type { TFeatureStep } from "@haibun/core/lib/astepper.js";
import { verdictOf, type TVerdict } from "@haibun/core/lib/domains/protocol.js";
import type { TReturnedResult } from "@haibun/core/lib/actuality/derivations/step-records.js";
import {
	ACTION_BEGIN,
	authorityRefusal,
	callFailed,
	callRefused,
	carriedRefusal,
	refusalCarried,
	type TRpcRefusal,
	type TRpcRequest,
	type TStatementRefusal,
	unexplainedRemedy,
} from "@haibun/core/lib/rpc-wire.js";
import { stepRecordOf } from "@haibun/core/lib/seq-path.js";
import { proveClaimed, type DispatchContext } from "@haibun/core/lib/step-dispatch.js";
import { StepCalls, validatedFeatureStep } from "@haibun/core/lib/call-step.js";
import { InvalidInput } from "@haibun/core/lib/tool-validation.js";
import { refusal } from "@haibun/core/lib/steps/pipelines/gate.js";
import type { StepTool } from "@haibun/core/lib/step-registry.js";
import { allocateCallPath, allocateSyntheticSeqPath } from "@haibun/core/lib/domains/host-id.js";
import { verifiedCallerAt, mayRun, runAtLevels, runInCall, turnBound, type TBoundaryCaller, type TEnvelopeLevels } from "@haibun/core/lib/domains/capability-context.js";
import { narrowedTurn } from "@haibun/core/lib/conversation/domains/egress-ceiling.js";
import { notARead } from "../domains/web-server.js";
import { isRead, leavesRecord, narrowedAudience, recordsCall } from "@haibun/core/lib/domains/actions.js";
import { confinedToRecords } from "@haibun/core/lib/domains/held-delegations.js";
import { recordsFields } from "@haibun/core/lib/domains/readable.js";
import { errorDetail, isRefusal } from "@haibun/core/lib/domains/util.js";
import type { z } from "zod";
import type { TAuthorizedRequest, TCapabilityVerifier, TLapsing, TRequestAuthority } from "../ports.js";
import { proofRefusal } from "./capability-verifier.js";

/** Who a call is, as the context of its call states it, with the actions it presents and `delegate`, the key a remedy names as the one to
 *  delegate to. */
export type TCaller = TBoundaryCaller & Pick<TLapsing, "untilWithdrawn"> & { capabilityAction: string[]; delegate: string | undefined } & z.BRAND<"BoundaryCaller">;

/** The refusal of a call that acts and states a model's turn where the request has no proof that covers it. */
export const UNPROVED_TURN =
	"the call states the model's turn that makes it, and the request has no proof that covers the statement. Sign the request under a delegation, so the record of what it writes names the model";

/** Returns the caller a boundary serves from the authority its request proved, or the refusal of the request. The caller reads within the
 *  one audience that the capability, `pathAudience` and the call's envelope name, and the confidential records of the types the envelope
 *  names. Two audiences refuse the call. It runs in the turn that the envelope states and the one the request's header states, by the one of them that
 *  admits less, with the agents of both. A call that acts and states a turn is refused where the request has no proof that covers its envelope. The question the envelope replies to is the caller's statement, which dispatch checks. */
export function boundaryCaller(
	verifier: Pick<TCapabilityVerifier, "delegateOf">,
	authority: TRequestAuthority,
	pathAudience?: string,
	{ audience, reads, records, turn, confirming, askedIn, asks }: Pick<TRpcRequest, "audience" | "reads" | "records" | "turn" | "confirming" | "askedIn" | "asks"> = {},
): TCaller | { refused: string } {
	const { allowedAction, held, principal, refused, restsOn } = authority;
	if (refused !== undefined) return { refused };
	const confined = narrowedAudience(authority.audience, pathAudience, audience);
	if (isRefusal(confined)) return confined;
	const own = confinedToRecords({ held, ...recordsFields(authority.records) }, records);
	if (isRefusal(own)) return own;
	const presented = confinedToRecords({ held: allowedAction, ...recordsFields(authority.records) }, records);
	if (isRefusal(presented)) return presented;
	// C-DECISION: a read without a proof keeps the turn its envelope states, since the turn bounds the read and a read writes no record that would name the turn's agents.
	if (turn !== undefined && authority.signedRequest === undefined && asks !== "read") return { refused: UNPROVED_TURN };
	const inTurn = narrowedTurn(turn, turnBound());
	if (isRefusal(inTurn)) return inTurn;
	return {
		capabilityAction: presented.held,
		held: own.held,
		principal,
		restsOn,
		...(authority.untilWithdrawn === undefined ? {} : { untilWithdrawn: authority.untilWithdrawn }),
		delegate: verifier.delegateOf(authority),
		...(authority.caveats === undefined ? {} : { caveats: authority.caveats }),
		...(authority.signedRequest === undefined ? {} : { signedRequest: authority.signedRequest }),
		...confined,
		...recordsFields(own.records),
		...(reads === undefined ? {} : { reads }),
		...inTurn,
		...(confirming === undefined ? {} : { confirming }),
		...(askedIn === undefined ? {} : { repliesTo: askedIn }),
	} as TCaller;
}

/** Returns the caller who sent `request` for `requested`, a method or a path, from the proof the request presents, or the refusal of the request. This is the one way from a request to a caller: each
 *  transport and each route that reads records for its caller runs what the caller returned here may do. */
export async function callerOf(
	verifier: Pick<TCapabilityVerifier, "authorityOf" | "delegateOf">,
	request: TAuthorizedRequest | undefined,
	requested: string,
	pathAudience?: string,
	envelope?: Parameters<typeof boundaryCaller>[3],
): Promise<TCaller | { refused: TRpcRefusal }> {
	const authority = await verifier.authorityOf(request);
	if (authority.refused !== undefined) return { refused: proofRefusal(requested, { ...authority, refused: authority.refused }) };
	const caller = boundaryCaller(verifier, authority, pathAudience, envelope);
	return isRefusal(caller) ? { refused: authorityRefusal(`${requested}: ${caller.refused}`) } : caller;
}

/** A call as its transport states it: the method, its arguments, whether it requests a read, and the path of the step it acts under, or
 *  ACTION_BEGIN where the call begins an action. */
export type TStepCall = { method: string; params: Record<string, unknown>; asks: "read" | "act" | undefined; under: number[] | typeof ACTION_BEGIN | undefined };

/** The step a call runs, built at the path this host allocated. */
type TBuiltStep = { tool: StepTool; featureStep: TFeatureStep };
/** The step a call runs, or the refusal of the call, with the step its gate refused where actuality records it. */
type TCalledStep = TBuiltStep | { refused: TRpcRefusal; gated?: TFeatureStep };

/**
 * The step a call runs, or its refusal: a call is refused where its step isn't registered or its caller lacks what the
 * step requires, and where it requests a read of a step that doesn't declare itself one. The step runs at the path this host
 * allocates under the step the call acts under, under an action's path it allocates where the call begins the action, or at a
 * synthetic path where the call, such as an external caller's or MCP's, doesn't act under one. Only a caller the gate admitted
 * reaches this function, so a refused caller doesn't allocate a path. Throws where the input doesn't validate. A call of a step that isn't a read, refused for an
 * action a caller that proved its key lacks, states the step its gate refused where its input validates, which `recordedRefusal`
 * records; its refusal reads the same whether or not the input validates. A caller that didn't prove a key receives the same
 * refusal for any method.
 */
function calledStep({ registry, world, steppers }: DispatchContext, call: TStepCall, caller: TCaller): TCalledStep {
	const { method, params, asks, under } = call;
	const tool = registry.get(method);
	const lacked = tool && mayRun(verifiedCallerAt(caller), tool.descriptor);
	const built = (step: StepTool) => validatedFeatureStep(step, params, allocateCallPath(world, under === ACTION_BEGIN ? allocateSyntheticSeqPath(world) : under), world, steppers);
	// The refusal of a caller that didn't prove a key reads the same for every method, so its refused call isn't built or recorded: a
	// record, or an input that validates, would show that the step exists.
	const recorded = tool !== undefined && lacked !== undefined && caller.delegate !== undefined && leavesRecord(tool.descriptor);
	if (!tool || lacked) return { refused: refusal(method, lacked, caller), ...(recorded ? gatedOf(() => built(tool)) : {}) };
	if (asks === "read" && !isRead(tool.descriptor)) return { refused: notARead(method) };
	return { tool, featureStep: built(tool) };
}

/** The step a gate refuses, where the call's input builds it. A call whose input doesn't validate is refused without a record. */
function gatedOf(build: () => TFeatureStep): { gated?: TFeatureStep } {
	try {
		return { gated: { ...build(), isSubStep: true } };
	} catch {
		return {};
	}
}

/** Records a call its gate refused through dispatch, whose gate writes the step's record with the refusal and the action the
 *  caller lacked, and returns the refusal with the id of that record. A refusal without a gated step is returned as it is. */
async function recordedRefusal(within: DispatchContext, caller: TCaller, { refused, gated }: { refused: TRpcRefusal; gated?: TFeatureStep }): Promise<TRpcRefusal> {
	if (gated === undefined) return refused;
	try {
		await dispatchCall(within, caller, gated, {});
	} catch (err) {
		if (refusalCarried(err) === undefined) throw err;
	}
	return { ...refused, step: stepRecordOf(within.world.tag, gated.seqPath) };
}

/** The refusal of a call of `method` that states the cause and the remedy of `stated`, or else `failure`, its message, with the remedy of a failure that states none. */
const refusalStating = (
	method: string,
	{ refused, remedy }: ReturnType<typeof carriedRefusal>,
	failure: string,
	step?: string,
	statement?: TStatementRefusal,
	verdict?: TVerdict,
): TRpcRefusal =>
	refused !== undefined && remedy !== undefined
		? callRefused(method, refused, remedy, step, statement, verdict)
		: callFailed(method, failure, remedy ?? unexplainedRemedy(method, step), step, statement, verdict);

/** The refusal of a call whose step returned that it didn't succeed, or that passed and whose values its caller isn't returned (`withheld`), which states the read the caller lacks as the gate's
 *  refusal of that read does. Undefined for a call that is returned its products. A call that leaves its step's record names it, from which a reader reads why it was refused. */
function resultRefusal({ world }: DispatchContext, { tool, featureStep }: TBuiltStep, result: TReturnedResult, asks?: TStepCall["asks"]): TRpcRefusal | undefined {
	const { method } = tool.descriptor;
	const step = recordsCall(tool.descriptor, asks) ? stepRecordOf(world.tag, featureStep.seqPath) : undefined;
	if (!result.ok) return refusalStating(method, result, result.errorMessage, step, result.contract?.statement, verdictOf(result));
	return result.withheld === undefined ? undefined : callRefused(method, result.withheld.refused, result.withheld.remedy, step, undefined, verdictOf(result));
}

/** How the failure of a call opens whose step threw before it returned a result. */
export const NOT_RUN = "the call's step didn't run";

/** The refusal of a call of `method` that threw `err`: the cause and the remedy it carries, or else the failure, which `said` opens. */
export const thrownRefusal = (method: string, err: unknown, said: string): TRpcRefusal =>
	refusalStating(method, err instanceof InvalidInput ? err.refusal : carriedRefusal(err), `${said}: ${errorDetail(err)}`);

/** Runs a call's step as whoever proved themselves at the boundary, holding only what the request presented, so what the step
 *  records names the reader who called it rather than the process that carried it out, at the levels the call's envelope states. The server was started inside a step of actuality, and a caller doesn't hold what that step held.
 *  Returns what the caller is returned of the step's result (`StepCalls.returned`), which is the result `answeredAs` reads where it names the call's tool. */
function dispatchCall(
	within: DispatchContext,
	caller: TCaller,
	featureStep: TFeatureStep,
	levels: TEnvelopeLevels,
	asks?: TStepCall["asks"],
	answeredAs?: StepTool,
): Promise<TReturnedResult> {
	// A call that requests a read leaves no record, as the envelope states, a ViewAction's included: a view reads its step again to follow
	// actuality, and a record of each such read would announce a step's end to the view that read it.
	return runInCall(asks === "read" ? { ...verifiedCallerAt(caller), unrecorded: true } : verifiedCallerAt(caller), () =>
		new StepCalls(within).returned(() => runAtLevels(levels, () => proveClaimed(within, featureStep)), answeredAs),
	);
}

/** A call as a transport serves it: the call, whether its step is logged as a nested call, and whether its caller reads what the step changed (`StepCalls.answered`). */
export type TServedCall = TStepCall & { isSubStep?: boolean; answered?: boolean };
/** A call that left dispatch: the step it ran, and the products its caller is returned. */
export type TReturnedCall = TBuiltStep & { products: Record<string, unknown> | undefined };

/**
 * Runs `call` as `caller` at the levels its envelope states, and returns the step it ran with the products the caller is returned, or the refusal of the call. This is the one way a transport's
 * call leaves dispatch: its gate's refusal is recorded (`recordedRefusal`), its result passes the decision that bounds what a caller is returned, and a step that failed or whose values are withheld
 * is a refusal (`resultRefusal`). Throws where the call's input doesn't validate or its step throws.
 */
export async function returnedCall(
	within: DispatchContext,
	caller: TCaller,
	{ isSubStep, answered, ...call }: TServedCall,
	levels: TEnvelopeLevels,
): Promise<TReturnedCall | { refused: TRpcRefusal }> {
	const called = calledStep(within, call, caller);
	if ("refused" in called) return { refused: await recordedRefusal(within, caller, called) };
	if (isSubStep !== undefined) called.featureStep.isSubStep = isSubStep;
	const result = await dispatchCall(within, caller, called.featureStep, levels, call.asks, answered === true ? called.tool : undefined);
	const refused = resultRefusal(within, called, result, call.asks);
	return refused === undefined ? { ...called, products: result.products } : { refused };
}
