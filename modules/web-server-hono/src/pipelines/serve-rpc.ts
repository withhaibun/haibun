/**
 * The `/rpc` calls a server's transport carries to actuality's steps, each under the authority its request presents.
 * Actuality's own registry holds what actuality's transports injected, so a caller reaching actuality by RPC dispatches
 * and discovers the same steps as every other caller of actuality.
 */
import { stepRecordOf } from "@haibun/core/lib/seq-path.js";
import { AccessQuery, LinkRelations, NOTE_LABEL, SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { recordOf } from "@haibun/core/lib/records/pipelines/record-reads.js";
import { TRACE_RECORD, TRACE_SEQ_PATH, verdictOf } from "@haibun/core/lib/domains/protocol.js";
import { errorDetail, isRefusal } from "@haibun/core/lib/domains/util.js";
import type { TWorld } from "@haibun/core/lib/world.js";
import type { AStepper } from "@haibun/core/lib/astepper.js";
import {
	ACTION_BEGIN,
	ANSWERED_WITHOUT_PRODUCTS,
	OF_FEATURE_ACTION,
	parseRpcRequest,
	authorityRefusal,
	callFailed,
	callRefused,
	carriedRefusal,
	RPC_PROTOCOL,
	type THandshake,
	type TRpcRefusal,
	type TRpcRequest,
} from "@haibun/core/lib/rpc-wire.js";
import { runWithRequestContext, requestBaseIri } from "@haibun/core/lib/request-context.js";
import { canonicalJson, contentHash } from "@haibun/core/lib/domains/content-address.js";
import { refusal } from "@haibun/core/lib/steps/pipelines/gate.js";
import { runRegistry, type StepRegistry } from "@haibun/core/lib/step-registry.js";
import { recordsCall, mayCall } from "@haibun/core/lib/domains/actions.js";
import { activeSitePrincipal } from "@haibun/core/lib/domains/host-id.js";
import { SERVING } from "@haibun/core/lib/domains/serving.js";
import { streamContext } from "@haibun/core/lib/step-stream-context.js";
import { verifiedCallerAt, runInCall, runReadingAt, runWritingAt } from "@haibun/core/lib/domains/capability-context.js";
import type { IWebServer, TCapabilityVerifier } from "../ports.js";
import type { IStepTransport, ITransport } from "../domains/transport.js";
import { notARead } from "../domains/web-server.js";
import { boundaryCaller, calledStep, dispatchCall, recordedRefusal, type TCaller } from "./dispatch-call.js";
import { servedOutcomes } from "../machines/served-outcomes.js";

/** What serving `/rpc` reads: actuality's world and steppers, the server and its transport, and the verifier of each
 *  request's authority. */
type TServeRpcParts = { world: TWorld; steppers: AStepper[]; webserver: IWebServer; transport: ITransport & Partial<IStepTransport>; verifier: TCapabilityVerifier };

/**
 * Serves `/rpc` calls to actuality's steps on a server's transport, and returns the registry that dispatches the calls.
 * The registry states which methods are reads, which the transport reads before narrating that it served a call: reading
 * actuality isn't an act of actuality, so serving a read isn't announced as one.
 */
export function serveRpc({ world, steppers, webserver, transport, verifier }: TServeRpcParts): StepRegistry {
	const registry = runRegistry(world);
	transport.attach?.(registry);
	const within = { registry, world, steppers };
	const outcomes = servedOutcomes(world.clock);
	transport.onMessage(async (raw, request, audience) => {
		// A call states the actuality whose records it reads, and one stating another actuality doesn't parse.
		const parsed = parseRpcRequest(raw, world.runtime.actualityId);
		if (!parsed.success) return parsed.refusal;
		const msg = parsed.data;
		const { method, params } = msg;
		// The handshake is open to every caller and allocates nothing: a path is allocated only in `calledStep`, which reads the caller
		// the gate admitted. An action's path is allocated by its first admitted call, which states ACTION_BEGIN as the step it acts under.
		if (method === ACTION_BEGIN) return handshakeOf(world, webserver.lastRequestAt, webserver.requestsInFlight);

		const authority = await verifier.authorityOf(request);
		// A proof the verifier refused for a cause it states as data is refused with that cause and its remedy.
		if (authority.cause !== undefined) return callRefused(method, authority.cause.refused, authority.cause.remedy);
		// The path and the envelope can each state an audience beside the capability's. The envelope states one for a confined caller on
		// another instance, and states `ask` for a model's turn there, which the call's posts are checked against.
		const proved = boundaryCaller(verifier, authority, [audience, msg.audience], msg.ask);
		if (isRefusal(proved)) return authorityRefusal(`${method}: ${proved.refused}`);
		// A reader's call that replies to a question names one the reader asked, so a call doesn't attach itself to another's turn.
		const refusedReply = msg.askedIn === undefined ? undefined : await refusedReplyTo(world, proved, msg.askedIn);
		if (refusedReply !== undefined) return callFailed(method, refusedReply);
		const caller: TCaller = msg.askedIn === undefined ? proved : { ...proved, askedIn: msg.askedIn };
		/** The call of a caller whose proof passed the gate: its reply, its served method or its step, and the outcome or refusal it returns. */
		const servedCall = async (): Promise<unknown> => {
			const { capabilityAction: allowedAction, restsOn } = caller;
			// A streamed call is held open only while the authority it was allowed under holds.
			const stream = streamContext.getStore();
			if (stream) verifier.endWhenLapsed(restsOn, stream.signal, stream.end);

			// A method of a served family is gated by the action it declares, verified as a step's capability is, without an
			// ungated default.
			const served = webserver.rpcMethod(method);
			if (served) {
				if (!mayCall(allowedAction, { capability: served.action })) return refusal(method, served.action, caller.delegate);
				if (msg.asks === "read") return { error: notARead(method) };
				try {
					// Whoever proved themselves at this boundary acts inside it, holding what it presented and reading within the
					// read it holds, or the narrower level it requested, as in a dispatched step. A caller that doesn't
					// hold a read action is refused each read and write of records.
					return await runInCall(verifiedCallerAt(caller), () => runReadingAt(msg.readingAt, () => runWritingAt(msg.writingAt, () => served.handle(params))));
				} catch (err) {
					return thrownRefusal(method, err, "the served method failed");
				}
			}

			// A call logs its step as a step of the caller's feature only where the capability it holds allows that (W15). A request invokes
			// one action, its step's, so the statement is checked against what the caller's chain holds.
			if (msg.ofFeature === true && !mayCall(caller.held, { capability: OF_FEATURE_ACTION })) return refusal(method, OF_FEATURE_ACTION, caller.delegate);
			try {
				const called = calledStep(within, { method, params, asks: msg.asks, under: msg.under }, caller);
				if ("refused" in called) return await recordedRefusal(within, caller, called);
				const { tool, featureStep } = called;
				// A call that runs a feature's step, as `on host` does, is logged as that feature's step. Every other call, such as a
				// page's polling of getClusteredQuads, is logged at trace so it doesn't bury actuality's own steps in the timeline.
				featureStep.isSubStep = msg.ofFeature !== true;
				// What a step reads is bounded by the read its caller holds, in dispatch, and by the level the call requested,
				// which can only be narrower.
				const baseIri = requestBaseIri(request?.headers, webserver.origins);
				const hr = await runWithRequestContext({ baseIri }, () => dispatchCall(within, caller, featureStep, { readingAt: msg.readingAt, writingAt: msg.writingAt }, msg.asks));
				// A step that isn't a read leaves its record, from which a reader reads why it was refused.
				if (!hr.ok) {
					const step = recordsCall(tool.descriptor, msg.asks) ? stepRecordOf(world.tag, featureStep.seqPath) : undefined;
					return hr.refused !== undefined && hr.remedy !== undefined
						? callRefused(method, hr.refused, hr.remedy, step, hr.contract?.statement, verdictOf(hr))
						: callFailed(method, hr.errorMessage, hr.remedy, step, hr.contract?.statement, verdictOf(hr));
				}
				// A step that isn't a read states the path and the id of its record, from which a reader reads why it holds and names what it did.
				const answered = hr.products === undefined ? ANSWERED_WITHOUT_PRODUCTS : hr.products;
				if (!recordsCall(tool.descriptor, msg.asks)) return answered;
				const record = { persistedAs: SEQ_PATH_LABEL, id: stepRecordOf(world.tag, featureStep.seqPath) };
				return { ...answered, [TRACE_SEQ_PATH]: featureStep.seqPath, [TRACE_RECORD]: record };
			} catch (err) {
				world.eventLogger.error(`[RPC] ${method}: ${errorDetail(err)}`);
				return thrownRefusal(method, err, "the call's step didn't run");
			}
		};
		// A client proves each send of one call anew over bytes that state one call id, so a call that outlived its client's timeout
		// arrives again under a proof this instance hasn't taken. Only a caller whose proof this instance verified reaches the hold, and
		// only under its own key, that call id and the other fields the call stated: a captured proof, a proof whose delegation no longer
		// holds, a proof carried over other fields, and another key's call of the same id each read nothing they aren't owed.
		// A streamed call holds its response open for its chunks and the client sends it once, so it isn't held.
		const callName = msg.stream === true ? undefined : servedCallName(caller, msg);
		// A call's step runs once for the call this instance is serving or has served under that name: a later send of the same call
		// reads that outcome rather than running the step again, and waits for it where it is still running.
		return callName === undefined ? await servedCall() : await outcomes.runs(callName, servedCall);
	});
	return registry;
}

/** The refusal of a call of `method` that threw `err`: the cause and the remedy it carries, or else the failure, which `said` opens. */
function thrownRefusal(method: string, err: unknown, said: string): TRpcRefusal {
	const { refused, remedy } = carriedRefusal(err);
	return refused !== undefined && remedy !== undefined ? callRefused(method, refused, remedy) : callFailed(method, `${said}: ${errorDetail(err)}`, remedy);
}

/** What names one call for the outcomes this instance holds: the key its verified caller proved, where a caller that proved no key is
 *  named by that fact, the id the call states in the bytes its proof covers, and the digest of every other field the call stated: its
 *  method, its parameters, the path it acts under, and the level and audience it reads at. Every send of one call states one id over one
 *  set of fields, since a client proves the same bytes again, and another call differs in at least one of these three. */
function servedCallName(caller: TCaller, call: TRpcRequest): string {
	const { id, jsonrpc: _jsonrpc, ...stated } = call;
	return `${caller.principal ?? "no key"}\n${id}\n${contentHash(canonicalJson(stated))}`;
}

/** Returns why a call that replies to the question `question` is refused, or undefined where `caller` wrote it: the caller proved a
 *  key, and the question is a Note it reads whose author is that key. */
async function refusedReplyTo(world: TWorld, caller: TCaller, question: string): Promise<string | undefined> {
	const { principal } = caller;
	if (principal === undefined) return `this call replies to the question ${question}, and only the key that wrote a question may reply to it. The caller didn't prove a key.`;
	let note: Record<string, unknown> | undefined;
	try {
		note = await runInCall(verifiedCallerAt(caller), () => recordOf(world.shared.getStore(), NOTE_LABEL, question, AccessQuery.all));
	} catch (err) {
		return `the question ${question} that this call replies to couldn't be read for the caller: ${errorDetail(err)}`;
	}
	if (note === undefined) return `the question ${question} that this call replies to isn't a Note the caller can read: no such Note exists, or the caller isn't allowed to read it`;
	return note[LinkRelations.AUTHOR.rel] === principal
		? undefined
		: `the question ${question} that this call replies to was written by another key, and only the key that wrote a question may reply to it`;
}
/**
 * The handshake a session's first call receives. `hostId` is the first part of every seqPath this host allocates, stated
 * so a remote caller doesn't read it from a seqPath. `site` is this instance's site principal, which federation reads to
 * stamp and separate merged reads. `serving` states whether this instance's feature has finished its setup (the SERVING
 * runtime key), so a caller waits for the instance rather than for its port. `lastRequestAt` states when the server last served a
 * request from outside, and `requestsInFlight` how many it is serving now, which a supervisor reads to stop an idle instance without
 * stopping one mid-request.
 */
function handshakeOf(world: TWorld, lastRequestAt: string | null, requestsInFlight: number): THandshake {
	const { runtime, tag } = world;
	return {
		protocol: RPC_PROTOCOL,
		hostId: tag.hostId,
		site: activeSitePrincipal(world),
		actualityId: runtime.actualityId,
		serving: runtime[SERVING] === true,
		lastRequestAt,
		requestsInFlight,
	};
}
