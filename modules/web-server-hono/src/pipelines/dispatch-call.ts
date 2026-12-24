/**
 * A call to one of actuality's steps from outside a feature, as `/rpc` and MCP carry it. A call is refused before its
 * input is read, and alike whether its step exists, so a refusal doesn't map the steps a caller may not call. A call it
 * may make is validated and built into a feature step, at a path this host allocates under the step the call acts under,
 * and runs as whoever proved themselves at the boundary, holding only what the request presented.
 */
import type { TFeatureStep } from "@haibun/core/lib/astepper.js";
import { VERDICT, verdictOf, type TStepResult, type TVerdict } from "@haibun/core/lib/domains/protocol.js";
import type { TRestsOn, TSignedRequest } from "@haibun/core/lib/domains/authority-types.js";
import { ACTION_BEGIN, callFailed, callRefused, carriedRefusal, refusalCarried, type TRpcRefusal, type TStatementRefusal } from "@haibun/core/lib/rpc-wire.js";
import { stepRecordOf } from "@haibun/core/lib/seq-path.js";
import { proveClaimed, type DispatchContext } from "@haibun/core/lib/step-dispatch.js";
import { validatedFeatureStep } from "@haibun/core/lib/call-step.js";
import { InvalidInput } from "@haibun/core/lib/tool-validation.js";
import { refusal } from "@haibun/core/lib/steps/pipelines/gate.js";
import type { StepTool } from "@haibun/core/lib/step-registry.js";
import { allocateCallPath, allocateSyntheticSeqPath } from "@haibun/core/lib/domains/host-id.js";
import { verifiedCallerAt, mayRun, runInCall, runReadingAt, runWritingAt } from "@haibun/core/lib/domains/capability-context.js";
import type { AccessLevel } from "@haibun/core/lib/domains/resources.js";
import { notARead } from "../domains/web-server.js";
import { isRead, leavesRecord, narrowedAudience, recordsCall } from "@haibun/core/lib/domains/actions.js";
import { errorDetail, isRefusal } from "@haibun/core/lib/domains/util.js";
import type { z } from "zod";
import type { TCapabilityVerifier, TRequestAuthority } from "../ports.js";
import type { TOpeningCaveat } from "@haibun/core/lib/domains/caveats.js";

/** Who a call is: the actions it presents and holds, its principal, the capabilities its proof rests on, the key a remedy names as the one
 *  to delegate, the audience it reads within, `remoteAsk`, the model's turn on another instance that made the call, and `askedIn`, the
 *  question of the caller's own to which its call replies, and the caveats that narrow what its steps open. */
export type TCaller = {
	capabilityAction: string[];
	held: string[];
	principal: string | undefined;
	restsOn: TRestsOn | undefined;
	delegate: string | undefined;
	audience?: string;
	remoteAsk?: string;
	askedIn?: string;
	caveats?: TOpeningCaveat[];
	signedRequest?: TSignedRequest;
} & z.BRAND<"BoundaryCaller">;

/** Returns the caller a boundary serves from the authority its request proved, or the refusal of the request. The caller reads within the
 *  one audience that the capability and `audiences`, the audiences the boundary states, name. Two audiences refuse the call. */
export function boundaryCaller(
	verifier: Pick<TCapabilityVerifier, "delegateOf">,
	authority: TRequestAuthority,
	audiences: ReadonlyArray<string | undefined>,
	remoteAsk?: string,
): TCaller | { refused: string } {
	const { allowedAction, held, principal, refused, restsOn } = authority;
	if (refused !== undefined) return { refused };
	const confined = narrowedAudience(authority.audience, ...audiences);
	if (isRefusal(confined)) return confined;
	return {
		capabilityAction: allowedAction,
		held,
		principal,
		restsOn,
		delegate: verifier.delegateOf(authority),
		...(authority.caveats === undefined ? {} : { caveats: authority.caveats }),
		...(authority.signedRequest === undefined ? {} : { signedRequest: authority.signedRequest }),
		...confined,
		...(remoteAsk === undefined ? {} : { remoteAsk }),
	} as TCaller;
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
export function calledStep({ registry, world, steppers }: DispatchContext, call: TStepCall, caller: TCaller): TCalledStep {
	const { method, params, asks, under } = call;
	const tool = registry.get(method);
	const lacked = tool && mayRun(verifiedCallerAt(caller), tool.descriptor);
	const built = (step: StepTool) => validatedFeatureStep(step, params, allocateCallPath(world, under === ACTION_BEGIN ? allocateSyntheticSeqPath(world) : under), world, steppers);
	// The refusal of a caller that didn't prove a key reads the same for every method, so its refused call isn't built or recorded: a
	// record, or an input that validates, would show that the step exists.
	const recorded = tool !== undefined && lacked !== undefined && caller.delegate !== undefined && leavesRecord(tool.descriptor);
	if (!tool || lacked) return { refused: refusal(method, lacked, caller.delegate), ...(recorded ? gatedOf(() => built(tool)) : {}) };
	if (asks === "read" && !isRead(tool.descriptor)) return { refused: { error: notARead(method), verdict: VERDICT.refuted } };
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
export async function recordedRefusal(within: DispatchContext, caller: TCaller, { refused, gated }: { refused: TRpcRefusal; gated?: TFeatureStep }): Promise<TRpcRefusal> {
	if (gated === undefined) return refused;
	try {
		await dispatchCall(within, caller, gated, {});
	} catch (err) {
		if (refusalCarried(err) === undefined) throw err;
	}
	return { ...refused, step: stepRecordOf(within.world.tag, gated.seqPath) };
}

/** The refusal of a call of `method` that states the cause and the remedy of `stated`, or else `failure`, its message. */
const refusalStating = (
	method: string,
	{ refused, remedy }: ReturnType<typeof carriedRefusal>,
	failure: string,
	step?: string,
	statement?: TStatementRefusal,
	verdict?: TVerdict,
): TRpcRefusal =>
	refused !== undefined && remedy !== undefined ? callRefused(method, refused, remedy, step, statement, verdict) : callFailed(method, failure, remedy, step, statement, verdict);

/** The failure of a step whose result says it didn't succeed. */
type TFailedStep = Extract<TStepResult, { ok: false }>;

/** The refusal of a call whose step returned that it didn't succeed. A call that leaves its step's record names it, from which a reader reads why it was refused. */
export const resultRefusal = ({ world }: DispatchContext, { tool, featureStep }: TBuiltStep, result: TFailedStep, asks?: TStepCall["asks"]): TRpcRefusal =>
	refusalStating(
		tool.descriptor.method,
		result,
		result.errorMessage,
		recordsCall(tool.descriptor, asks) ? stepRecordOf(world.tag, featureStep.seqPath) : undefined,
		result.contract?.statement,
		verdictOf(result),
	);

/** How the failure of a call opens whose step threw before it returned a result. */
export const NOT_RUN = "the call's step didn't run";

/** The refusal of a call of `method` that threw `err`: the cause and the remedy it carries, or else the failure, which `said` opens. */
export const thrownRefusal = (method: string, err: unknown, said: string): TRpcRefusal =>
	refusalStating(method, err instanceof InvalidInput ? err.refusal : carriedRefusal(err), `${said}: ${errorDetail(err)}`);

/** Runs a call's step as whoever proved themselves at the boundary, holding only what the request presented, so what the step
 *  records names the reader who called it rather than the process that carried it out, reading at `readingAt` at most and writing a
 *  record that doesn't state its level at `writingAt`, where the
 *  call requests a level. The server was started inside a step of actuality, and a caller doesn't hold what that step held. */
export function dispatchCall(
	within: DispatchContext,
	caller: TCaller,
	featureStep: TFeatureStep,
	levels: { readingAt?: AccessLevel; writingAt?: AccessLevel },
	asks?: TStepCall["asks"],
): Promise<TStepResult> {
	// A call that requests a read leaves no record, as the envelope states, a ViewAction's included: a view reads its step again to follow
	// actuality, and a record of each such read would announce a step's end to the view that read it.
	return runInCall(asks === "read" ? { ...verifiedCallerAt(caller), unrecorded: true } : verifiedCallerAt(caller), () =>
		runReadingAt(levels.readingAt, () => runWritingAt(levels.writingAt, () => proveClaimed(within, featureStep))),
	);
}
