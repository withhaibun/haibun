/** A store that another instance serves, over core's wire contract without a network, for a specification that a store served elsewhere is held to as the one it serves from is. */
import { runInCall, callInForce } from "../domains/capability-context.js";
import type { TRegisteredDomain } from "../domains/resources.js";
import { handleStoreCall, isStoreMethod } from "../domains/store-protocol.js";
import { errorDetail } from "../domains/util.js";
import { readDeclarationsOf } from "../records/derivations/read-records.js";
import { newStoreChain, QuadStore } from "../steps/pipelines/quad-store.js";
import type { TStoreLevels } from "../steps/ports.js";
import { RemoteQuadStore } from "../transport/adapters/remote-quad-store.js";
import { ACTION_BEGIN, callAgain, callFailed, callRefused, carriedRefusal } from "../transport/domains/rpc-wire.js";
import { testServedWrite } from "./declared-types.js";
import { FakeInvoker } from "./fake-authority.js";
import { hostHandshake, rpcAnswer } from "./rpc-answer.js";

/** The status the server's transport returns for a call whose handler failed. */
const CALL_FAILED_STATUS = 422;

/** The serving side, as the transport reaches it: the wire contract runs, so what JSON carries is what a caller is given. It
 *  returns a store's rejection as a failed call, as the server does. */
function servedBy(store: QuadStore): typeof fetch {
	return (async (url: string, init: { body: string }) => {
		const { method, params } = JSON.parse(init.body) as { method: string; params: Record<string, unknown> };
		if (method === ACTION_BEGIN) return rpcAnswer(hostHandshake(1, "did:example:serving"), 200);
		if (!isStoreMethod(method)) return rpcAnswer({ error: `no such method ${method} at ${url}` }, 404);
		try {
			// The serving instance's call is its own: the reader's call states nothing over the wire of what its reads return.
			return rpcAnswer(await runInCall({ ...callInForce(), hostFields: undefined, step: undefined }, () => handleStoreCall(store, method, params, testServedWrite)), 200);
		} catch (err) {
			const { refused, remedy } = carriedRefusal(err);
			return rpcAnswer(
				refused !== undefined && remedy !== undefined ? callRefused(method, refused, remedy) : callFailed(method, errorDetail(err), remedy ?? callAgain(method)),
				CALL_FAILED_STATUS,
			);
		}
	}) as unknown as typeof fetch;
}

/** The store another instance serves of every type of `domains`. It connects before use, as an instance that mounts it does, so it holds the serving site's principal. The serving store classifies what it writes by
 *  `levels`, or holds a copy of what a site served where they aren't stated. */
export async function servedElsewhere(domains: Record<string, TRegisteredDomain>, levels?: TStoreLevels): Promise<RemoteQuadStore> {
	const declarations = readDeclarationsOf(domains);
	const serving = new QuadStore(newStoreChain(), levels, () => declarations);
	const remote = new RemoteQuadStore({
		url: "http://serving.example",
		sign: new FakeInvoker("delegated").signer,
		graphs: [...declarations.types],
		fetchImpl: servedBy(serving),
		requiredReferences: serving.requiredReferences,
	});
	await remote.connect();
	return remote;
}
