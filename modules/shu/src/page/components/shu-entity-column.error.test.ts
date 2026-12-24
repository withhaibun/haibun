// @vitest-environment jsdom
/** Regression: a failing open() RPC must flip loading off and render the error banner. */
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { heldOwnRootActions, requiredActionOf } from "../controllers/registry-controller.js";
import { describe, it, expect, beforeEach } from "vitest";
import { ShuEntityColumn } from "./shu-entity-column.js";
import { addressWithoutTypeRefusal } from "../derivations/pane-kinds.js";
import { installServedConduit } from "../root.js";
import { installCarriedEventStream } from "../root.js";
import { rpcAnswer, HANDSHAKE_PATH } from "@haibun/core/lib/test/rpc-answer.js";
import { SHOW_STEP_DEFINITIONS_METHOD } from "@haibun/core/lib/step-discovery.js";
import { ENTITY_STEP_LIST, PAGE_ACTUALITY, hydrate, serveThePage, servedWith, newPage, refusalsIn } from "../../test/setup.js";
import { hydrateFromDom } from "../controllers/hydration-controller.js";
import { concernSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal.js";
import { typeCollectionRemedy } from "@haibun/core/lib/domains/references.js";
import { callRefused } from "@haibun/core/lib/rpc-wire.js";
import { pageConcern } from "../../domains/concern-targets.js";
import { PAGE_BUNDLE_JS } from "../../domains/serving.js";
import { setPageBundleUrl } from "../domains/view-script.js";
import { OPEN_ADDRESS } from "../domains/refusal.js";
import { SHU_TAG } from "../../domains/elements.js";

describe("shu-entity-column error surfacing", () => {
	beforeEach(() => {
		newPage();
		// LiveConduit honours the stubbed `fetch` below; CarriedEventStream replaces actuality's stream, which this case doesn't follow.
		installServedConduit("", requiredActionOf, heldOwnRootActions);
		serveThePage();
		installCarriedEventStream();
		if (!customElements.get(SHU_TAG.SPINNER)) customElements.define(SHU_TAG.SPINNER, class extends HTMLElement {});
		// 422 + {error} mirrors a server actionNotOK response.
		globalThis.fetch = (input: unknown): Promise<Response> => {
			const url = typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;
			if (url.endsWith(HANDSHAKE_PATH)) return Promise.resolve(rpcAnswer({ seqPath: [0, -1, 1] }, 200));
			if (url.endsWith(`/rpc/${SHOW_STEP_DEFINITIONS_METHOD}`)) return Promise.resolve(rpcAnswer(ENTITY_STEP_LIST, 200));
			if (url.includes("getIndividualWithEdges")) {
				return Promise.resolve(rpcAnswer({ error: "Issuer not found: did:example:pookie", verdict: VERDICT.refuted }, 422));
			}
			return Promise.resolve(rpcAnswer({}, 200));
		};
	});

	it("surfaces the server's 'not found' error in the entity column instead of leaving it spinning", async () => {
		const el = document.body.appendChild(new ShuEntityColumn());
		await el.open("did:example:pookie", "Issuer");
		await el.updateComplete;
		expect(refusalsIn(el), "the site's refusal, through the refusal view").toMatchObject([{ error: expect.stringContaining("Issuer not found: did:example:pookie") }]);
		expect(el.shadowRoot?.querySelector(SHU_TAG.SPINNER), "no wait stands once the read ended").toBeNull();
	});

	it("hands on the remedy the site's refusal carries", async () => {
		const remedy = { do: "sign-in", at: "https://example.org/sign-in" };
		const answering = globalThis.fetch;
		globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
			const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
			if (url.includes("getIndividualWithEdges")) return Promise.resolve(rpcAnswer({ error: "sign in to read the issuer", remedy, verdict: VERDICT.refuted }, 401));
			return answering(input, init);
		};
		const el = document.body.appendChild(new ShuEntityColumn());
		await el.open("did:example:pookie", "Issuer");
		await el.updateComplete;
		expect(refusalsIn(el)).toMatchObject([{ remedy }]);
	});

	it("links the page that pairs the browser's key where a page without a delegation reads a record it isn't shown, and doesn't for another failure", async () => {
		const failing = globalThis.fetch;
		const pairingBeside = async (): Promise<string | null | undefined> => {
			const el = document.body.appendChild(new ShuEntityColumn());
			await el.open("private-1", "Issuer");
			await el.updateComplete;
			return el.shadowRoot?.querySelector(concernSelector(pageConcern("pairing-page")))?.getAttribute("href");
		};
		const unheld = callRefused("getIndividualWithEdges", { cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: "Issuer", id: "private-1" } }, typeCollectionRemedy("Issuer"));
		const refusing = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
			const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
			return url.includes("getIndividualWithEdges") ? Promise.resolve(rpcAnswer(unheld, 422)) : failing(input, init);
		};
		globalThis.fetch = refusing;
		expect(await pairingBeside(), "a deployment that names no pairing page").toBeUndefined();
		hydrate({ actualityId: PAGE_ACTUALITY, settings: servedWith({ pairingPage: "/pair" }) });
		hydrateFromDom();
		setPageBundleUrl(`https://site.example/behind/a-proxy${PAGE_BUNDLE_JS}`);
		expect(await pairingBeside(), "under the prefix that serves the page").toBe("/behind/a-proxy/pair");
		globalThis.fetch = failing;
		expect(await pairingBeside(), "a failure that isn't one of access").toBeUndefined();
	});

	it("shows an address that names a record without its type as a refusal that opens the page's addresses", async () => {
		const el = document.body.appendChild(new ShuEntityColumn());
		await el.open("did:example:pookie", "");
		await el.updateComplete;
		expect(refusalsIn(el)).toMatchObject([{ error: expect.stringContaining(addressWithoutTypeRefusal("did:example:pookie")), remedy: { do: OPEN_ADDRESS } }]);
	});
});
