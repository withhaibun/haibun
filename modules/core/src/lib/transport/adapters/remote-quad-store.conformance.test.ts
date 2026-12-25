// The store another instance serves, held to the same specification as the store it serves from: a satellite keeps its
// records in the main instance's store, so what a reader is given must not depend on which side holds them.
import { ACTION_BEGIN, callFailed, callRefused, carriedRefusal } from "../domains/rpc-wire.js";
import { errorDetail } from "../../domains/util.js";
import { QuadStore, newStoreChain } from "../../steps/pipelines/quad-store.js";
import { RemoteQuadStore } from "./remote-quad-store.js";
import { handleStoreCall, isStoreMethod } from "../../domains/store-protocol.js";
import { callInForce, runInCall } from "../../domains/capability-context.js";
import { describeQuadStore } from "../../test/quad-store-conformance.js";
import { describeTimeWindow } from "../../test/time-window-conformance.js";
import type { TRegisteredDomain } from "../../domains/resources.js";
import { readDeclarationsOf } from "../../records/derivations/read-records.js";
import { testServedWrite } from "../../test/declared-types.js";
import { hostHandshake, rpcAnswer } from "../../test/rpc-answer.js";
import { FakeInvoker } from "../../test/fake-authority.js";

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
			return rpcAnswer(refused !== undefined && remedy !== undefined ? callRefused(method, refused, remedy) : callFailed(method, errorDetail(err)), CALL_FAILED_STATUS);
		}
	}) as unknown as typeof fetch;
}

/** The store another instance serves of every type of `domains`. It connects before use, as an instance that mounts it does, so it holds the serving site's principal. */
async function mounted(domains: Record<string, TRegisteredDomain>): Promise<RemoteQuadStore> {
	const declarations = readDeclarationsOf(domains);
	const serving = new QuadStore(newStoreChain(), undefined, () => declarations);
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

const SERVED_ELSEWHERE = "served by another instance";
describeQuadStore(SERVED_ELSEWHERE, mounted, { nature: { apart: true } });
describeTimeWindow(SERVED_ELSEWHERE, mounted, { accesses: true });
