// @vitest-environment jsdom
/** Regression: a failing open() RPC must flip loading off and render the error banner. */
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { heldOwnRootActions, requiredActionOf } from "../controllers/registry-controller.js";
import { describe, it, expect, beforeEach } from "vitest";
import { ShuEntityColumn, fetchingIndividualStatus } from "./shu-entity-column.js";
import { addressWithoutTypeRefusal } from "../derivations/pane-kinds.js";
import { SIGN_IN_LABEL } from "./shu-refusal.js";
import { installServedConduit } from "../root.js";
import { installCarriedEventStream } from "../root.js";
import { rpcAnswer, HANDSHAKE_PATH } from "@haibun/core/lib/test/rpc-answer.js";
import { SHOW_STEP_DEFINITIONS_METHOD } from "@haibun/core/lib/step-discovery.js";
import { ENTITY_STEP_LIST, PAGE_ACTUALITY, hydrate, serveThePage, servedWith, newPage } from "../../test/setup.js";
import { hydrateFromDom } from "../controllers/hydration-controller.js";
import { concernSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal.js";
import { typeCollectionRemedy } from "@haibun/core/lib/domains/references.js";
import { callRefused } from "@haibun/core/lib/rpc-wire.js";
import { pageConcern } from "../../domains/concern-targets.js";
import { PAGE_BUNDLE_JS } from "../../domains/serving.js";
import { setPageBundleUrl } from "../domains/view-script.js";

describe("shu-entity-column error surfacing", () => {
	beforeEach(() => {
		newPage();
		document.body.innerHTML = "";
		// LiveConduit honours the stubbed `fetch` below; CarriedEventStream replaces actuality's stream, which this case doesn't follow.
		installServedConduit("", requiredActionOf, heldOwnRootActions);
		serveThePage();
		installCarriedEventStream();
		if (!customElements.get("shu-spinner")) customElements.define("shu-spinner", class extends HTMLElement {});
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
		const refusal = el.shadowRoot?.querySelector("shu-refusal");
		await (refusal as (Element & { updateComplete?: Promise<unknown> }) | null)?.updateComplete;
		expect(refusal?.shadowRoot?.textContent, "the site's refusal, through the refusal view").toContain("Issuer not found: did:example:pookie");
		expect(el.shadowRoot?.innerHTML ?? "").not.toContain(fetchingIndividualStatus("Issuer", "did:example:pookie"));
	});

	it("renders the remedy the site's refusal carries as its control", async () => {
		const answering = globalThis.fetch;
		globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
			const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
			if (url.includes("getIndividualWithEdges"))
				return Promise.resolve(rpcAnswer({ error: "sign in to read the issuer", remedy: { do: "sign-in", at: "https://example.org/sign-in" }, verdict: VERDICT.refuted }, 401));
			return answering(input, init);
		};
		const el = document.body.appendChild(new ShuEntityColumn());
		await el.open("did:example:pookie", "Issuer");
		await el.updateComplete;
		const refusal = el.shadowRoot?.querySelector("shu-refusal");
		await (refusal as (Element & { updateComplete?: Promise<unknown> }) | null)?.updateComplete;
		expect(refusal?.shadowRoot?.querySelector('a[href="https://example.org/sign-in"]')?.textContent).toBe(SIGN_IN_LABEL);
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
		const refusal = el.shadowRoot?.querySelector("shu-refusal");
		await (refusal as (Element & { updateComplete?: Promise<unknown> }) | null)?.updateComplete;
		expect(refusal?.shadowRoot?.textContent).toContain(addressWithoutTypeRefusal("did:example:pookie"));
		expect(refusal?.shadowRoot?.querySelector("a[href]"), "a control that opens an address").not.toBeNull();
	});
});
