/**
 * The call of a route that serves records to whoever may read them, such as a record at its address. The request's reader holds what the
 * request's proof states, and the unrestricted read that every reader of an address holds, which the reader of a list doesn't. So, at an address, a request without a proof, a request that a page of another site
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
const withPublicRead = (held: string[]): string[] => [...new Set([...held, PUBLIC_READ])];

/** Makes the call of the reader who sent a request, or the response that refuses it. */
type TReaderCall = (c: Context, runtime: TRuntime, served: TServed) => Promise<TCallContext | Response>;

/** Returns what makes the call of the reader who sent a request, whose actions `holds` returns from those its proof states, or from those the deployment allows without one. A proof that doesn't
 *  verify is refused before the route reads anything. The call leaves no record, since a read of actuality isn't an act of actuality. */
const callHolding =
	(holds: (held: string[]) => string[]): TReaderCall =>
	async (c, runtime, served) => {
		const authority = await grantedCapabilityForRequest({ method: c.req.method, url: c.req.url, headers: c.req.header() }, runtime, served);
		const caller = boundaryCaller({ delegateOf: (proved) => delegateOf(proved, served) }, authority);
		if (isRefusal(caller)) return refuseInvocation(c, `${c.req.path}: ${caller.refused}`);
		return { ...verifiedCallerAt({ ...caller, capabilityAction: holds(caller.capabilityAction), held: holds(caller.held) }), unrecorded: true };
	};

/** The call of the reader of an address, who holds the unrestricted read beside what the request states. */
export const provedRead = callHolding(withPublicRead);
/** The call of a reader who holds what the request states alone, as the caller of a step does. */
export const calledRead = callHolding((held) => held);
