// @vitest-environment jsdom
/**
 * shu-step-detail reads one step's record and the variables whose records link it, through a LoadController that a new
 * step reads again, so switching steps stops the earlier read and shows the new step's data alone. The record is read from
 * the graph; the variables come from a stubbed RPC behind LiveConduit.
 */
import { declareGraphSpec } from "../../test/catalog-fixture.js";
import { heldOwnRootActions, requiredActionOf } from "../controllers/registry-controller.js";
import { manualClock, newPage, serveThePage } from "../../test/setup.js";
import { ACTUALITY_RELS, actualityStore, cachedGraphOver } from "../client-cache/actuality-store.test-fake.js";
import { describe, it, expect, beforeEach } from "vitest";
import "./shu-step-detail.js"; // the module defines the element
import { SHU_TAG } from "../../domains/elements.js";
import { checkN3, CONTRACT_CHECK } from "@haibun/core/lib/steps/domains/contract.js";
import { dataSetLabel, recordTypeNotShownRefusal, stepNotReadMessage, stepTitle, type ShuStepDetail } from "./shu-step-detail.js";
import { callAgainSaid } from "./shu-refusal.js";
import { Access, EDGE, SEQ_PATH_LABEL, UNSERVED_RECORDS } from "@haibun/core/lib/domains/resources.js";
import { SHARED_GRAPH } from "@haibun/core/lib/quad-types.js";
import { VARIABLE_FIELD } from "@haibun/core/lib/records/domains/variables.js";
import { installCarriedEventStream, installClock, installServedConduit } from "../root.js";
import { installGraph, noteActualityFeature } from "../client-cache/controllers/device-controller.js";
import { rpcAnswer, HANDSHAKE_PATH } from "@haibun/core/lib/test/rpc-answer.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { VERDICT, VERDICT_MARK } from "@haibun/core/lib/domains/protocol.js";

const ACTUALITY_FEATURE = "1700000000000-1";
const STEP = `${ACTUALITY_FEATURE}.0.1`;
/** The record of a variable the step set, as a query of the variables that reach the step returns it. */
const SET_BY_STEP = { "@type": SHARED_GRAPH, accessLevel: Access.private, [VARIABLE_FIELD.name]: "myVar", [VARIABLE_FIELD.value]: "42" };

describe("shu-step-detail", () => {
	/** How many variables the site states the step set. */
	let variableCount = 1;
	/** The store that holds the actuality the page reads. */
	let store = actualityStore();
	/** The page's clock and event stream, which a case moves. */
	let time: ReturnType<typeof manualClock>;
	let stream: ReturnType<typeof installCarriedEventStream>;
	beforeEach(async () => {
		newPage();
		time = manualClock(0);
		installClock(time.clock);
		variableCount = 1;
		document.body.innerHTML = "";
		installServedConduit("", requiredActionOf, heldOwnRootActions);
		serveThePage();
		stream = installCarriedEventStream();
		if (!customElements.get("shu-spinner")) customElements.define("shu-spinner", class extends HTMLElement {});
		// One step of the actuality feature being read: what it requested, what ran, how it went and where.
		store = actualityStore();
		await store.merge({
			"@type": SEQ_PATH_LABEL,
			id: STEP,
			stepText: "a step",
			called: "S.does",
			actionStatus: "passed",
			accessLevel: Access.private,
			ranVia: "remote",
			level: "info",
			generatedAtTime: new Date(1000).toISOString(),
			endedAtTime: new Date(1005).toISOString(),
		});
		installGraph(cachedGraphOver(store));
		declareGraphSpec({ types: [SEQ_PATH_LABEL], rels: ACTUALITY_RELS, ui: { [SEQ_PATH_LABEL]: { component: SHU_TAG.STEP_DETAIL } } });
		noteActualityFeature(ACTUALITY_FEATURE);
		globalThis.fetch = (input: unknown, init?: RequestInit): Promise<Response> => {
			const url = typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;
			if (url.endsWith(HANDSHAKE_PATH)) return Promise.resolve(rpcAnswer({ seqPath: [0, -1, 1] }, 200));
			if (url.includes("graphQuery")) {
				const { label, references } = JSON.parse(String(init?.body)).params.query;
				const reached = label === SHARED_GRAPH && references.id === STEP && references.via.includes(EDGE.wasGeneratedBy);
				return Promise.resolve(rpcAnswer({ vertices: reached ? [SET_BY_STEP] : [], total: reached ? variableCount : 0, saturated: false }, 200));
			}
			// The page reads the step's record from what it holds, as it does where the site doesn't respond.
			return Promise.reject(new TypeError("the step's record is read from the page"));
		};
	});

	const text = (el: ShuStepDetail): string => el.shadowRoot?.textContent.replace(/\s+/g, " ").trim() ?? "";
	/** The refusal the view shows, as its own shadow root renders it. */
	const refusalOf = (el: ShuStepDetail): ShadowRoot | null | undefined => el.shadowRoot?.querySelector("shu-refusal")?.shadowRoot;

	it("renders the step's record and the variables it set", async () => {
		const el = document.createElement("shu-step-detail") as ShuStepDetail;
		document.body.appendChild(el);
		await el.open(`${ACTUALITY_FEATURE}.0.1`, SEQ_PATH_LABEL);
		await el.updateComplete;
		const t = text(el);
		expect(t).toContain(stepTitle("0.1"));
		expect(t, "what ran, and how it went").toContain("S.does");
		expect(t, "where it ran and how long it took, which its record states").toContain("remote 5ms");
		expect(t).toContain(dataSetLabel(1));
		expect(t).toContain("myVar");
	});

	it("states how many variables the step set where the pane lists the first of them", async () => {
		variableCount = 1200;
		const el = document.createElement("shu-step-detail") as ShuStepDetail;
		document.body.appendChild(el);
		await el.open(STEP, SEQ_PATH_LABEL);
		await el.updateComplete;
		expect(text(el)).toContain(dataSetLabel(1200, 1));
	});

	it("states whether the step's contract held, as a mark and a word", async () => {
		const contracted = {
			"@type": SEQ_PATH_LABEL,
			stepText: "a step",
			called: "S.does",
			accessLevel: Access.private,
			level: "info",
			generatedAtTime: new Date(1000).toISOString(),
			contract: checkN3(CONTRACT_CHECK.requires, "", UNSERVED_RECORDS),
		};
		await store.merge({ ...contracted, id: `${ACTUALITY_FEATURE}.0.3`, actionStatus: "passed" });
		await store.merge({ ...contracted, id: `${ACTUALITY_FEATURE}.0.4`, actionStatus: "failed", error: "The call is refused before its action runs" });
		const el = document.createElement("shu-step-detail") as ShuStepDetail;
		document.body.appendChild(el);
		const contractOf = async (path: string) => {
			await el.open(`${ACTUALITY_FEATURE}.${path}`, SEQ_PATH_LABEL);
			await el.updateComplete;
			return el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["step-contract"]))?.textContent.replace(/\s+/g, " ").trim();
		};
		expect(await contractOf("0.3")).toBe(`Contract: ${VERDICT_MARK.proved} ${VERDICT.proved} contract holds`);
		expect(await contractOf("0.4")).toBe(`Contract: ${VERDICT_MARK.refuted} ${VERDICT.refuted} contract refused`);
		expect(refusalOf(el)?.textContent, "the step's error is drawn as every refusal is").toContain("The call is refused before its action runs");
		expect(await contractOf("0.1"), "a step without a contract doesn't state one").toBeUndefined();
	});

	it("re-keys the read when the step changes, dropping the previous step's data", async () => {
		const el = document.createElement("shu-step-detail") as ShuStepDetail;
		document.body.appendChild(el);
		await el.open(`${ACTUALITY_FEATURE}.0.1`, SEQ_PATH_LABEL);
		await el.updateComplete;
		expect(text(el)).toContain("myVar");
		await el.open(`${ACTUALITY_FEATURE}.0.2`, SEQ_PATH_LABEL); // the page doesn't hold a record of this step, and it doesn't have a site to call
		await el.updateComplete;
		const t = text(el);
		expect(t, "a step the page cannot read reports that, rather than claiming that the step doesn't exist").toContain(stepNotReadMessage("0.2"));
		expect(refusalOf(el)?.textContent, "a site that doesn't respond offers a read again of the very call that failed").toContain(
			callAgainSaid("GraphSourceStepper-getIndividualWithEdges"),
		);
		expect(t).not.toContain("myVar");
	});

	it("surfaces a failed read instead of spinning forever", async () => {
		globalThis.fetch = (input: unknown): Promise<Response> => {
			const url = typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;
			if (url.endsWith(HANDSHAKE_PATH)) return Promise.resolve(rpcAnswer({ seqPath: [0, -1, 1] }, 200));
			return Promise.resolve(rpcAnswer({ error: "boom", verdict: VERDICT.refuted }, 422));
		};
		const el = document.createElement("shu-step-detail") as ShuStepDetail;
		document.body.appendChild(el);
		await el.open(`${ACTUALITY_FEATURE}.0.3`, SEQ_PATH_LABEL);
		await el.updateComplete;
		expect(text(el)).toContain(stepNotReadMessage("0.3"));
		expect(refusalOf(el)?.textContent, "the site's refusal, as the site stated it").toContain("boom");
	});

	it("reads a running step again as the stream opens again, since the page wasn't sent the step's end, and an ended step no more", async () => {
		const running = {
			"@type": SEQ_PATH_LABEL,
			id: `${ACTUALITY_FEATURE}.0.5`,
			stepText: "a slow step",
			actionStatus: "running",
			accessLevel: Access.private,
			ranVia: "remote",
			level: "info",
			generatedAtTime: new Date(1000).toISOString(),
		};
		const ended = { ...running, actionStatus: "passed", endedAtTime: new Date(1009).toISOString() };
		await store.merge(running);
		const el = document.body.appendChild(document.createElement("shu-step-detail")) as ShuStepDetail;
		const afterReopening = async (): Promise<string> => {
			stream.disconnect();
			stream.reconnect();
			await time.idle();
			await el.updateComplete;
			return text(el);
		};
		await el.open(running.id, SEQ_PATH_LABEL);
		await store.merge(ended);
		expect(text(el)).not.toContain("remote 9ms");
		expect(await afterReopening()).toContain("remote 9ms");
		await store.merge({ ...ended, stepText: "a changed step" });
		expect(await afterReopening(), "the record of a step that ended is read once").toContain("a slow step");
	});

	it("throws where a pane opens it at a record of a type whose declaration doesn't name it", async () => {
		const el = document.createElement("shu-step-detail") as ShuStepDetail;
		await expect(el.open("m-1", "Email")).rejects.toThrow(recordTypeNotShownRefusal(SEQ_PATH_LABEL, "Email"));
	});
});
