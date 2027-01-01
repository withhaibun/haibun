/** The entry of a test page that opens as the page does, as far as the key the browser keeps, and draws the refusal of an opening that failed. */
import "../page/components/shu-refusal.js"; // the module defines the element
import { browserKeyStore } from "../page/authority/adapters/key-store.js";
import type { ShuRefusal } from "../page/components/shu-refusal.js";
import { PAGE_OPENING } from "../page/domains/page-opening.js";
import { openPage } from "../page/pipelines/open-page.js";
import { SHU_TAG } from "../domains/elements.js";

const opening = await openPage({
	carried: false,
	arrivedWithAddress: false,
	openAuthority: async () => ({ controller: String((await browserKeyStore().keyPair()).publicJwk.x), delegations: [], records: undefined, withoutDelegation: [] }),
	mayRead: () => false,
	delegateFromEmbedder: undefined,
	readSteps: () => Promise.resolve([]),
	connect: () => undefined,
	followTurns: () => undefined,
	viewsShown: () => Promise.resolve([]),
	pageBuild: () => "a test page",
});
const main = document.body.appendChild(document.createElement("main"));
main.dataset.state = opening.status;
if (opening.status === PAGE_OPENING.failed) main.appendChild(Object.assign(document.createElement(SHU_TAG.REFUSAL) as ShuRefusal, { refusal: opening.refusal }));
