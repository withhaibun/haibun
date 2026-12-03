/**
 * The fetch of an endpoint: an address the deployment names, such as a remote host a feature states or the port of an instance this
 * process launched. A composition root passes it to a client that sends requests, bound to the one address the client reaches.
 */
import { egress } from "../../adapters/egress-gate.js";
import { endpointAt } from "../../domains/egress.js";

/** Returns a fetch bound to the endpoint at `address`, which `namedBy` names: each request leaves through that endpoint's exit, so a
 *  request to another host or port is refused. */
export function endpointFetch(address: string | URL, namedBy: string): typeof fetch {
	const destination = endpointAt(address, namedBy);
	return (input, init) => egress(destination, () => fetch(input, init));
}
