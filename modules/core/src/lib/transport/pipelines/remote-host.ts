/**
 * The steps of a remote haibun host as this process registers them. The host id is read through the handshake that begins
 * every remote surface, and the step descriptors through the host's show steps step. Each proxy StepTool forwards its call
 * through the remote steps port. A call is signed for the capability the remote step declares where the step declares one.
 */
import * as z from "zod";
import { RecordSchema } from "../../domains/json-text.js";
import { VERDICT, type TActionResult } from "../../domains/protocol.js";
import { actionNotOK } from "../../domains/util.js";
import type { StepTool } from "../../steps/pipelines/step-registry.js";
import { hostScopedMethodName } from "../../steps/domains/step-method.js";
import { StepArguments } from "../../steps/pipelines/populate-action-args.js";
import {
	ShownResultSchemasSchema,
	ShownStepDefinitionsSchema,
	SHOW_RESULT_SCHEMAS_METHOD,
	SHOW_STEP_DEFINITIONS_METHOD,
	SHOW_STEPS_ACTION,
	stepperDescriptionOf,
	type TStepDescriptor,
} from "../../steps/domains/step-discovery.js";
import { NO_INPUT } from "../../steps/pipelines/call-step.js";
import type { TRemoteSteps } from "../ports.js";
import { refusedResult, type TRpcRefusal } from "../domains/rpc-wire.js";
import { contractProducts, declaresProducts } from "../../steps/domains/contract.js";

/** A remote host as this process reads it: its host id, which prefixes its registry keys, and the steps it offers this process. */
export type TRemoteHost = { hostId: number; descriptors: TStepDescriptor[] };

/** Reads the host id through the handshake, then the steps the host offers this process, by the reads that every caller makes: the step definitions, and the
 *  schemas of their results, which a tool of this process states as the host's own does. Each call is signed like any other, so the host states which of its
 *  steps this process may call there, and only those are registered. */
export async function readRemoteHost(rpc: TRemoteSteps, remoteUrl: string): Promise<TRemoteHost> {
	const { hostId } = await rpc.handshake();
	const shown = async <S extends z.ZodType>(method: string, schema: S): Promise<z.output<S>> => {
		const read = await rpc.call(method, NO_INPUT, schema, undefined, SHOW_STEPS_ACTION);
		if (read.served) return read.result;
		throw new Error(`the steps of ${remoteUrl} couldn't be read: ${read.reason}. Check that the host is serving and that this process is allowed ${SHOW_STEPS_ACTION} there.`);
	};
	const [{ steps, steppers }, results] = await Promise.all([
		shown(SHOW_STEP_DEFINITIONS_METHOD, ShownStepDefinitionsSchema),
		shown(SHOW_RESULT_SCHEMAS_METHOD, ShownResultSchemasSchema),
	]);
	const outputSchemas = new Map(results.steps.map(({ method, outputSchema }) => [method, outputSchema]));
	const callable = steps.filter((step) => step.callable);
	return {
		hostId,
		descriptors: callable.map(({ _links, callable: _callable, ...step }) => ({
			...step,
			stepperDescription: stepperDescriptionOf(steppers, step.method),
			outputSchema: outputSchemas.get(step.method),
		})),
	};
}

/**
 * The proxy StepTools of a remote host's steps. Remote tools are keyed `host{hostId}_{method}`. Local tools use bare method
 * names, so the keys don't collide with local tools or with other remote hosts' tools.
 */
export function remoteTools(rpc: TRemoteSteps, remoteUrl: string, { hostId, descriptors }: TRemoteHost): StepTool[] {
	const remoteOrigin = new URL(remoteUrl).origin;
	return descriptors.map(
		(descriptor): StepTool => ({
			descriptor: { ...descriptor, method: hostScopedMethodName(hostId, descriptor.method), remoteOrigin },
			paramDomainKeys: new Map(),
			isAsync: true,
			transport: "remote",
			// The RPC call uses the unprefixed method name. The prefix names the tool in the local registry and isn't part
			// of the wire call. A statement's values are read where the statement was written, as a local step's are, so
			// the remote host receives values.
			// A list combinator's listings are functions this process holds, so a statement the host runs states its own combinators.
			handler: async (featureStep, world) =>
				featureStep.listings !== undefined && featureStep.listings.length > 0
					? actionNotOK(
							`${descriptor.method} runs at ${remoteOrigin}, so a list combinator written here can't be applied to its list. Write the combinator inside the statement the host runs, as in \`on host ${hostId}, limited to 3, ${descriptor.pattern}\``,
						)
					: callRemote(rpc, descriptor, await new StepArguments(world, featureStep).sent(), featureStep.seqPath),
		}),
	);
}

/** A remote call the host didn't serve, as this step's result: the host's structured refusal, with its cause and remedy, or its failure's words,
 *  and the verdict the host computed for the step. */
// X-DECISION: a host's unserved response that states proved is read as unknown, so a host can't upgrade a caller's failed step to proved.
export const unserved = ({ reason, refusal }: { reason: string; refusal?: TRpcRefusal }): TActionResult => {
	const result = refusal !== undefined && "refused" in refusal ? refusedResult(refusal) : actionNotOK(reason);
	return refusal === undefined || refusal.verdict === VERDICT.proved ? result : { ...result, verdict: refusal.verdict };
};

/** Calls a step on the remote host and invokes the capability the step declares. The remote step's refusal is this step's
 *  refusal, and its failure is this step's failure, in the host's words where the host gave them. A step that doesn't declare products doesn't return them,
 *  whatever the host's response carries in their place. */
async function callRemote(rpc: TRemoteSteps, descriptor: TStepDescriptor, params: Record<string, unknown>, under: number[]): Promise<TActionResult> {
	const { method, capability } = descriptor;
	const answersWithProducts = declaresProducts(descriptor) || contractProducts(descriptor).of !== undefined;
	if (!answersWithProducts) {
		const called = await rpc.call(method, params, z.unknown(), under, capability);
		return called.served ? { ok: true } : unserved(called);
	}
	const called = await rpc.call(method, params, RecordSchema, under, capability);
	return called.served ? { ok: true, products: called.result } : unserved(called);
}
