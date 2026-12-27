/** The code of the layout's worker as a text. A build of a bundle writes it here in place of this module (`workerSources` in haibun's tooling), so a page a site serves and a report opened from a file start
 *  the worker the same way. */
const WORKER_ENTRY = "../../../../entries/graph-layout.worker.ts";

export const workerSource = (): string => {
	throw new Error("The graph can't be drawn: this page was built without the code that lays it out. Build it again with `npm run build`, and reload the page.", {
		cause: WORKER_ENTRY,
	});
};
