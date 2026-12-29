/** The worker the page's graph is placed in: it returns where the layout places each graph it is sent (d3-force-3d or ELK). A build of a bundle writes it, with what it imports, into the page's code as a text. */
import { placeByElk } from "../src/page/graph/derivations/elk-layout.js";
import { placeByForce } from "../src/page/graph/derivations/polymorphic-layout.js";
import type { TLayoutInput, TLayoutResult } from "../src/page/graph/domains/layout.js";

globalThis.addEventListener("message", async ({ data }: MessageEvent<TLayoutInput>) => {
	const result: TLayoutResult = data.kind === "elk" ? await placeByElk(data) : { places: placeByForce(data) };
	globalThis.postMessage(result, { transfer: [result.places.buffer] });
});
