/**
 * The bind of a Node server this process makes (review C2, C12): each binds here, or through the web server's listen, which admits it
 * the same way, so a call's caveats bound every port the process opens. A bind of port 0 takes any free port, which a port caveat
 * can't admit in advance, so a caveated call is refused it.
 */
import type { Server } from "node:net";
import { admitOpening } from "../domains/capability-context.js";
import { CAVEATED_ACTION } from "../domains/caveats.js";

/** Binds `server` to `port` on `host` once the call in force admits the listen, and returns the port it binds. `why` names the
 *  listen in a refusal. */
export async function listenOn(server: Server, why: string, port: number, host: string): Promise<number> {
	admitOpening({ action: CAVEATED_ACTION.listen, what: why, host, port });
	await new Promise<void>((resolve, reject) => {
		server.once("error", reject);
		server.listen(port, host, () => resolve());
	});
	const bound = server.address();
	if (bound === null || typeof bound === "string") throw new Error(`${why} doesn't listen on a TCP port`);
	return bound.port;
}
