/** The code of the layout's worker as a text. A build of a bundle writes it here in place of this module (`workerSources` in haibun's tooling), so a page a site serves and a report opened from a file start
 *  the worker the same way. */
const WORKER_ENTRY = "../../../../entries/graph-layout.worker.ts";

export const workerSource = (): string => {
	throw new Error(`the build of a bundle writes the code of ${WORKER_ENTRY} here, and this module was loaded as it stands`);
};
