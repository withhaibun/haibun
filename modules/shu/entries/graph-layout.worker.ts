/** The worker the page's graph is placed in: it returns where the layout places each graph it is sent. A build of a bundle writes it, with what it imports, into the page's code as a text. */
import { placeByForce } from "../src/page/graph/derivations/polymorphic-layout.js";
import { handedOver, type TLayoutInput } from "../src/page/graph/domains/layout.js";

globalThis.addEventListener("message", ({ data }: MessageEvent<TLayoutInput>) => {
	const places = placeByForce(data);
	globalThis.postMessage(places, { transfer: handedOver([places]) });
});
