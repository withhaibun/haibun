/**
 * A supervisor's I/O for its peer spaces: it writes a space's config and the directory its instance's TMPDIR names, and holds a stopped
 * space's port with a listener that responds 503 with `Retry-After` and calls the space's wake. The listener responds before it reads a
 * request's body or headers and closes the connection, so a request's body and its authorization headers are neither parsed nor logged
 * (Slice 5 decisions 7 and 9).
 */
import nodeFS from "node:fs";
import path from "node:path";
import { listenHttpOn } from "@haibun/core/lib/adapters/listen.js";
import { LOOPBACK_INTERFACE } from "@haibun/core/lib/domains/local-origin.js";
import { SPACE_CONFIG, SPACE_TMP } from "../domains/peer-space.js";
import type { TSpaceFiles, TWakes } from "../ports.js";

/** The status a wake listener responds with: the space's instance is unavailable while it starts. */
const SERVICE_UNAVAILABLE = 503;

export const spaceFiles: TSpaceFiles = {
	write: (dir, config) => {
		nodeFS.mkdirSync(path.join(dir, SPACE_TMP), { recursive: true });
		nodeFS.writeFileSync(path.join(dir, SPACE_CONFIG), `${JSON.stringify(config, null, "\t")}\n`);
	},
};

export const wakeListeners: TWakes = {
	hold: async (port, retryAfterSeconds, wake) => {
		const listener = await listenHttpOn(`the wake listener of the space on port ${port}`, port, LOOPBACK_INTERFACE, (_request, response) => {
			response.writeHead(SERVICE_UNAVAILABLE, { "Retry-After": String(retryAfterSeconds), Connection: "close", "Content-Length": "0" });
			response.end();
			wake();
		});
		return { close: listener.close };
	},
};
