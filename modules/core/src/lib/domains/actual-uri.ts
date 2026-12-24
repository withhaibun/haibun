import { relative, resolve } from "path";
import { pathToFileURL } from "url";
import type { TBaseOptions } from "../actuality/domains/world.js";

/** The base option that names the project's directory on the host, which a recording's container mounts as its working directory. */
export const HOST_PROJECT_DIR = "HOST_PROJECT_DIR";

// C-DECISION: a report and a twin page stay logged by their file URL, since each is a document made to be opened without a server, the
// supervisor reads the report's address from that line, and no record states it.
/** The address of a file a run reports. A run in a recording's container states the file's address on the host: its place under the
 *  project's directory there, which is its place under the working directory. */
export function actualURI(options: TBaseOptions, file: string) {
	return pathToFileURL(options.HOST_PROJECT_DIR === undefined ? resolve(file) : resolve(options.HOST_PROJECT_DIR, relative(".", file)));
}
