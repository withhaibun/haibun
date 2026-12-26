/**
 * Where actuality holds its capability authority, and the reads of it: the authority, the authority an operation requires,
 * whether the chain a call rests on still holds, and the signer of a request to another host.
 */
import type { TRuntime } from "../actuality/domains/world.js";
import type { IAuthority, TRequestSigner } from "./authority-types.js";
import { isNested, type TCallContext, type TRequestFor } from "./capability-context.js";

export const AUTHORITY_KEY = "authority";

export function getAuthority(runtime: TRuntime): IAuthority | undefined {
	return runtime.keys[AUTHORITY_KEY] as IAuthority | undefined;
}

/** Returns actuality's authority. Throws where actuality doesn't hold one, and the error names `need` as the operation
 *  that requires it. */
export function heldAuthority(runtime: TRuntime, need: string): IAuthority {
	const authority = getAuthority(runtime);
	if (!authority) throw new Error(`${need} requires an authority, and this instance has none`);
	return authority;
}

/** Returns why the chain that the nested call `call` rests on doesn't hold now, as actuality's authority reads its expiry and its revocation records, or undefined where it holds
 *  or the call isn't nested in one that rests on a chain. A call that outlives its chain stops at its next nested step, and the work it left for later isn't done. */
export async function lapseOf(runtime: TRuntime, call: TCallContext | undefined): Promise<string | undefined> {
	if (!isNested(call) || call?.restsOn === undefined) return undefined;
	return await heldAuthority(runtime, "checking the chain a nested call rests on").lapsed(call.restsOn);
}

/** Returns the signer a client in this process uses for its requests to other hosts, each the act that `actOf` states as it is sent. The signer reads actuality's
 *  authority at each call, so a client created before the invoker's registration still signs with that invoker. */
export function requestSigner(runtime: TRuntime, actOf: () => TRequestFor): TRequestSigner {
	return async (request, action) => await heldAuthority(runtime, `invoking ${action} at ${request.url}`).signRequest(request, action, actOf());
}
