/**
 * The bind of a Node server this process makes (review C2, C12): each binds here, or through the web server's listen, which admits it
 * the same way, so a call's caveats bound every port the process opens. A bind of port 0 takes any free port, which a port caveat
 * can't admit in advance, so a caveated call is refused it. An HTTP server a module holds apart from the web server, such as a supervisor's
 * wake listener, is created here, so no other module imports node:http to serve.
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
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

/** What an HTTP server of `listenHttpOn` does with each request. */
export type THttpHandler = (request: IncomingMessage, response: ServerResponse) => void;
/** An HTTP server `listenHttpOn` holds: the port it binds, and its close, which closes its idle connections. */
export type THttpListener = { port: number; close: () => Promise<void> };

/** Creates an HTTP server that responds to each request with `handle`, binds it to `port` on `host` through `listenOn`, and returns it. A
 *  malformed request ends its connection without a response. Its close stops new connections and closes the idle ones. */
export async function listenHttpOn(why: string, port: number, host: string, handle: THttpHandler): Promise<THttpListener> {
	const server = createServer(handle);
	server.on("clientError", (_error, socket) => socket.destroy());
	const bound = await listenOn(server, why, port, host);
	return {
		port: bound,
		close: () =>
			new Promise<void>((resolve, reject) => {
				server.close((error) => (error === undefined ? resolve() : reject(error)));
				server.closeIdleConnections();
			}),
	};
}
