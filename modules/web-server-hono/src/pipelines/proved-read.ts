/**
 * The call of a route that serves records to whoever may read them, such as a record at its address. The request's reader holds what the
 * request's proof states, and the unrestricted read that every reader holds. So a request without a proof, a request that a page of another site
 * sends, and a request whose proof doesn't state a read each read the unrestricted records alone.
 */
import { readAction } from "@haibun/core/lib/domains/actions.js";
import { verifiedCallerAt, type TCallContext } from "@haibun/core/lib/domains/capability-context.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { isRefusal } from "@haibun/core/lib/domains/util.js";
import type { TRuntime } from "@haibun/core/lib/world.js";
import type { Context, TServed } from "../ports.js";
import { delegateOf, grantedCapabilityForRequest, refuseInvocation } from "./capability-verifier.js";
import { boundaryCaller } from "./dispatch-call.js";

/** The read every reader holds. */
const PUBLIC_READ = readAction(Access.unrestricted);
const withPublicRead = (held: readonly string[]): string[] => [...new Set([...held, PUBLIC_READ])];

/** Returns the call of the reader who sent a request, or the response that refuses a proof that doesn't verify, before the route reads
 *  anything. The call leaves no record, since a read of actuality isn't an act of actuality. */
export async function provedRead(c: Context, runtime: TRuntime, served: TServed): Promise<TCallContext | Response> {
	const authority = await grantedCapabilityForRequest({ method: c.req.method, url: c.req.url, headers: c.req.header() }, runtime, served);
	const caller = boundaryCaller({ delegateOf: (proved) => delegateOf(proved, served) }, authority);
	if (isRefusal(caller)) return refuseInvocation(c, `${c.req.path}: ${caller.refused}`);
	return { ...verifiedCallerAt({ ...caller, capabilityAction: withPublicRead(caller.capabilityAction), held: withPublicRead(caller.held) }), unrecorded: true };
}
