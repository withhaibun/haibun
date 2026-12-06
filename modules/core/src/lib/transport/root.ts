/**
 * The composition root of the transport: the client through which a proxy calls a remote host's steps.
 */
import type { TRequestSigner } from "../domains/authority-types.js";
import type { TRemoteCall } from "./domains/rpc-wire.js";
import type { TRemoteSteps } from "./ports.js";
import { HOST_CALL_TIMING, RpcCallFailed, RpcClient } from "./adapters/rpc-client.js";
import { endpointFetch } from "./adapters/endpoint-fetch.js";
import { refusalCarried, rpcRefusalSaid } from "./domains/rpc-wire.js";

/** The steps of the host at `baseUrl`, each call signed through `sign`. A call the host refused, a call its signer refused,
 *  or one that didn't reach the host after every attempt, is the failure of its step, with the refusal where one was stated;
 *  every other failure throws. */
export function remoteSteps(baseUrl: string, sign: TRequestSigner): TRemoteSteps {
	const rpc = new RpcClient({ baseUrl, sign, timing: HOST_CALL_TIMING, fetchImpl: endpointFetch(baseUrl, "a remote host's address") });
	const failed = (e: unknown): TRemoteCall<never> => {
		if (e instanceof RpcCallFailed) return { served: false, reason: e.answered ? e.reason : e.message, ...(e.refusal === undefined ? {} : { refusal: e.refusal }) };
		const refused = refusalCarried(e);
		if (refused !== undefined) return { served: false, reason: rpcRefusalSaid(refused), refusal: refused };
		throw e;
	};
	return {
		handshake: () => rpc.handshake(),
		call: (method, params, schema, under, action) =>
			rpc
				.call(method, params, schema, under, { action, ...(under === undefined ? {} : { ofFeature: true as const }) })
				.then((result) => ({ served: true as const, result }), failed),
	};
}
