/** The worker the page's graph is placed in: it returns where the layout places each graph it is sent (d3-force-3d or ELK). A build of a bundle writes it, with what it imports, into the page's code as a text. */
import { placeByElk } from "../src/page/graph/derivations/elk-layout.js";
import { placeByForce } from "../src/page/graph/derivations/polymorphic-layout.js";
import type { TLayoutResult, TLayoutWorkerRequest, TLayoutWorkerResponse } from "../src/page/graph/domains/layout.js";

globalThis.addEventListener("message", async ({ data: { id, input } }: MessageEvent<TLayoutWorkerRequest>) => {
	try {
		const result: TLayoutResult = input.kind === "elk" ? await placeByElk(input) : { places: placeByForce(input) };
		const response: TLayoutWorkerResponse = { id, ok: true, result };
		globalThis.postMessage(response, { transfer: [result.places.buffer] });
	} catch (err) {
		const response: TLayoutWorkerResponse = { id, ok: false, error: err instanceof Error ? err.message : String(err) };
		globalThis.postMessage(response);
	}
});
