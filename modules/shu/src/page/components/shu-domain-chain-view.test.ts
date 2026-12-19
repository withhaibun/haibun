// @vitest-environment jsdom
/**
 * Runtime contract for the domain-chain view.
 *
 * The chain drawn by the site's graph presenter from the unification its host, the Unification view, gives it.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { CHAIN_GRAPH, chainNodeNoLinkRefusal, ShuDomainChainView, WAITING_FOR_UNIFICATION } from "./shu-domain-chain-view.js";
import * as PageHash from "../controllers/hash-controller.js";
import { UNIFICATION_PARAM, RPC_METHOD, SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { DOMAIN_UNIFICATION, LINT_FINDING } from "@haibun/core/lib/domains/goal-resolution.js";
import { REF_DENOTES } from "@haibun/core/lib/domains/references.js";
import { factIdOf, factIdWithoutRecordRefusal } from "@haibun/core/lib/seq-path.js";
import { readingActualityFeature } from "../client-cache/controllers/device-controller.js";
import { declareFakeGraphPresenter, mountedPresenter } from "../../graph-presenter.test-fake.js";
import { reportedErrors, setupShuTest, type TShuTestHandle } from "../../test/setup.js";
import { NODE_KIND, nodeMissingRefusal, type TGraphNode } from "../domains/graph.js";
import { productsMismatchPrefix } from "./shu-element.js";
import { followPaneRequests } from "../../test/pane-requests.js";
import { offeredStep, offeredSteps, unknownGoal, type TOffered } from "../../test/unification-fixture.js";
import { SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { providedGraphScope, stepsShown } from "../../test/setup.js";
import { declareRegistry } from "../../test/catalog-fixture.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { ServerUnreachable } from "@haibun/core/lib/rpc-wire.js";
import { OPEN_DECLARATION } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import { readAgainSaid } from "./shu-refusal.js";
import { conformingRecordsLabel } from "./task-states-mark.js";
import { sourceLinkSaid } from "@haibun/core/lib/domains/source-link.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { EARL_OUTCOME } from "@haibun/core/lib/domains/earl.js";
import { TASK_STATE } from "@haibun/core/lib/records/domains/task-state.js";
import { featureTestId } from "@haibun/core/lib/records/derivations/suite-runs.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";

/** The actuality from which a snapshot records its facts. */
const ACTUALITY_FEATURE = "1790000000000-1";
/** The path zod's prettified error states for the field of the products that holds actuality's feature. */
const ZOD_ACTUALITY_PATH = "at actuality";
const GRAPH = CHAIN_GRAPH.slot;

const deepLink = (name: string): string | undefined => PageHash.hashParam(name);
const clearDeepLink = (): void => PageHash.mergeHashParams({ [UNIFICATION_PARAM.GOAL]: undefined, [UNIFICATION_PARAM.WAYPOINT]: undefined }, PageHash.HASH_WRITE.replacement);

/** A snapshot of the actuality, empty except what `offered` states. */
const snapshot = (offered: Partial<TOffered> = {}): TOffered => offeredSteps(ACTUALITY_FEATURE, offered);

/** A snapshot with N forward entries, as a step's products or a read of them give it. */
const mkSnap = (n: number): TOffered => snapshot({ forward: Array.from({ length: n }, (_, i) => offeredStep("S", `s${i}`, [`d${i}`])) });

const mount = (): ShuDomainChainView => {
	const view = document.body.appendChild(new ShuDomainChainView());
	return view;
};

/** The title the Unification view's declaration gives its pane. */
const UNIFICATION_TITLE = "Unification";

/** A chain node as the projection gives one. */
const chainNode = (node: Partial<TGraphNode> & { id: string }): TGraphNode => ({ label: node.id, ...node });

describe("shu-domain-chain-view", () => {
	let handle: TShuTestHandle;
	afterEach(() => handle.teardown());
	beforeEach(() => {
		document.body.innerHTML = "";
		handle = setupShuTest();
		// Clear the deep link left over from previous tests so each one starts clean: the view hash holds it, which
		// is module state rather than the document's.
		clearDeepLink();
		// The site declares the Unification view as core does, titled by its summary.
		// A fact opens the step that produced it, as the record view its type declares.
		declareFakeGraphPresenter({ [DOMAIN_UNIFICATION]: { component: SHU_TAG.UNIFICATION, summary: UNIFICATION_TITLE }, [SEQ_PATH_LABEL]: { component: SHU_TAG.STEP_DETAIL } }, [
			SEQ_PATH_LABEL,
		]);
		if (!customElements.get("shu-spinner")) customElements.define("shu-spinner", class extends HTMLElement {});
	});

	it("shows that it waits for the unification until the panel that holds it in its slot gives it", async () => {
		const view = new ShuDomainChainView();
		view.slot = "domain-chain";
		document.body.appendChild(view);
		await view.updateComplete;
		expect(view.shadowRoot?.innerHTML ?? "").toMatch(/shu-spinner/);
		expect(view.shadowRoot?.textContent).toContain(WAITING_FOR_UNIFICATION);
	});

	it("opened on its own, reads the unification and draws the chain, or shows why the read was refused until its reader reads the call again", async () => {
		handle.teardown();
		let refusing = true;
		handle = setupShuTest({
			dispatch: (method) => {
				if (method !== RPC_METHOD.SHOW_UNIFICATION) throw new Error(`the chain reads the unification alone, and read ${method}`);
				if (refusing) throw new ServerUnreachable(`/rpc/${method}`, new TypeError("Failed to fetch"));
				return mkSnap(1);
			},
		});
		declareRegistry(
			stepsShown([
				{
					method: RPC_METHOD.SHOW_UNIFICATION,
					stepperName: "LogicStepper",
					stepName: "showUnification",
					pattern: "show unification",
					contract: { read: true },
					readsAt: Access.public,
				},
			]),
		);
		const view = mount();
		await vi.waitFor(() => {
			if (view.shadowRoot?.querySelector(SHU_TAG.REFUSAL) === null) throw new Error("the chain doesn't show its refusal yet");
		});
		refusing = false;
		// The refusal's remedy is the read again of the very call that failed, which the chain itself reads.
		const stated = view.shadowRoot?.querySelector(SHU_TAG.REFUSAL) as (HTMLElement & { updateComplete: Promise<boolean> }) | null;
		if (stated === null) throw new Error("the chain states no refusal");
		await stated.updateComplete;
		const remedy = stated.shadowRoot?.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["refusal-remedy"]));
		if (remedy === null || remedy === undefined) throw new Error("the refusal states no control that reads the failed call again");
		expect(remedy.textContent, "the control names the read it re-calls").toBe(readAgainSaid(RPC_METHOD.SHOW_UNIFICATION));
		remedy.click();
		await vi.waitFor(() => {
			if (view.getUnification() === null) throw new Error("the chain doesn't hold the unification yet");
		});
		expect(view.getUnification()?.forward).toHaveLength(1);
		expect(view.shadowRoot?.querySelector(SHU_TAG.REFUSAL), "the refused chain shows the unification instead").toBeNull();
	});

	it("draws the chain in the site's graph presenter, a light-DOM child shown through its slot, with settings of its own", async () => {
		const view = mount();
		view.products = snapshot({ forward: [offeredStep("S", "s", ["vc"])], goals: [unknownGoal("vc")] });
		await view.updateComplete;
		const presenter = await mountedPresenter(view, GRAPH);
		expect(presenter.parentElement).toBe(view);
		expect(view.shadowRoot?.querySelector(`slot[name="${GRAPH}"]`)).toBeTruthy();
		expect(presenter.hasAttribute("data-external")).toBe(true);
		expect(providedGraphScope(presenter)?.persist, "the scope the host provides its presenter").toBe("domain-chain");
		expect(presenter.quads.find((q) => q.subject === "vc")?.namedGraph, "a domain is drawn as its verdict").toBe(NODE_KIND.reachable);
		expect(view.summarizeForContext(), "the chat context reads what the graph shows").toEqual(presenter.summarizeForContext());
	});

	it("opens the Unification view at a domain a reader opens in the graph", async () => {
		const view = mount();
		view.products = snapshot({ forward: [offeredStep("S", "s", ["vc"])], goals: [unknownGoal("vc")] });
		await view.updateComplete;
		const presenter = await mountedPresenter(view, GRAPH);
		const opened = followPaneRequests();
		let announced = 0;
		const heard = PageHash.onHashChanged(() => announced++);
		presenter.openNode("vc");
		expect(deepLink(UNIFICATION_PARAM.GOAL)).toBe("vc");
		expect(announced, "and every view reading the same deep link receives its move").toBeGreaterThanOrEqual(1);
		expect(opened.requested).toEqual([{ paneType: "component", tag: SHU_TAG.UNIFICATION, label: UNIFICATION_TITLE }]);
		// A listener's error is the page's to report, not the dispatcher's to catch.
		expect(reportedErrors(() => presenter.openNode("nowhere")).join(), "a node the chain does not hold is refused").toMatch(nodeMissingRefusal("the chain graph", "nowhere"));
		heard();
		opened.stop();
	});

	it("routes a node click with link.href to the deep link it names; never dispatches STEP_CHOOSE (every click opens a view)", () => {
		const view = mount();
		const opened = followPaneRequests();
		let stepChosen: string | undefined;
		const onChoose = (e: Event) => {
			stepChosen = (e as CustomEvent).detail?.method;
		};
		document.addEventListener("step-choose", onChoose);
		expect(deepLink(UNIFICATION_PARAM.GOAL)).toBeUndefined();
		view.routeNodeClick(chainNode({ id: "vc", link: { href: "#?col=shu-unification&u-goal=vc" } }));
		expect(deepLink(UNIFICATION_PARAM.GOAL)).toBe("vc");
		expect(stepChosen).toBeUndefined();
		// A node without link.href that isn't fact-instance is a projection bug, refused rather than dispatching a step.
		expect(() => view.routeNodeClick(chainNode({ id: "vc" }))).toThrow(chainNodeNoLinkRefusal("vc"));
		expect(stepChosen).toBeUndefined();
		document.removeEventListener("step-choose", onChoose);
		opened.stop();
	});

	it("takes the actuality it names as the actuality the page reads, where a fact's step opens, and refuses one that doesn't name an actuality", () => {
		const view = mount();
		view.products = mkSnap(1);
		expect(readingActualityFeature()).toBe(ACTUALITY_FEATURE);
		const refused = () => {
			view.products = { satisfiedDomains: [], forward: [], goals: [] };
		};
		expect(refused).toThrow(productsMismatchPrefix(SHU_TAG.DOMAIN_CHAIN_VIEW));
		expect(refused).toThrow(ZOD_ACTUALITY_PATH);
	});

	it("marks the goal or waypoint the address names as the graph's active node", async () => {
		const view = mount();
		view.products = mkSnap(2);
		await view.updateComplete;
		const presenter = await mountedPresenter(view, GRAPH);
		PageHash.mergeHashParams({ [UNIFICATION_PARAM.GOAL]: "d1" }, PageHash.HASH_WRITE.replacement);
		expect(presenter.selected).toBe("d1");
		PageHash.mergeHashParams({ [UNIFICATION_PARAM.GOAL]: undefined, [UNIFICATION_PARAM.WAYPOINT]: "Logged in" }, PageHash.HASH_WRITE.replacement);
		expect(presenter.selected, "a waypoint as its waypoint-prefixed node").toBe("waypoint:Logged in");
		clearDeepLink();
		expect(presenter.selected).toBeNull();
	});

	it("lists the unification's lint findings, each step and domain a link to its view", async () => {
		const view = mount();
		view.products = snapshot({
			findings: [
				{ kind: LINT_FINDING.UNSUPPLIED_STEP, stepperName: "S", stepName: "s", inputDomain: "order" },
				{ kind: LINT_FINDING.UNREACHABLE_DOMAIN, domain: "dead" },
			],
		});
		await view.updateComplete;
		const findings = view.shadowRoot?.querySelector<HTMLDetailsElement>(targetSelector(SHU_TARGETS["domain-chain-findings"]));
		if (findings === null || findings === undefined) throw new Error("the chain doesn't have its findings disclosure");
		expect(findings.querySelector("summary")?.textContent).toBe("Findings (2)");
		expect(findings.open).toBe(true);
		findings.open = false;
		findings.dispatchEvent(new Event("toggle"));
		await view.updateComplete;
		expect(view.state.findingsOpen).toBe(false);
		expect(view.shadowRoot?.querySelector<HTMLDetailsElement>(targetSelector(SHU_TARGETS["domain-chain-findings"]))?.open).toBe(false);
		const refs = [...(view.shadowRoot?.querySelectorAll(`${targetSelector(SHU_TARGETS["domain-chain-finding"])} shu-ref`) ?? [])].map((ref) => [
			ref.getAttribute("kind"),
			JSON.parse(ref.getAttribute("linkTarget") ?? "{}"),
		]);
		expect(refs).toEqual([
			["step", { method: "S-s" }],
			[REF_DENOTES.type, { domain: "order" }],
			[REF_DENOTES.type, { domain: "dead" }],
		]);
	});

	it("lists, under a feature of the suite's runs, the records that conform to the feature's test, each with its task states", async () => {
		const config = "file:///suite/tests/config.json";
		const feature = { config, path: "/features/a.feature", name: "a", outcome: EARL_OUTCOME.passed, at: "2026-12-06T00:00:00.000Z", cause: null };
		const row = { persistedAs: "Action", id: "ship", states: [TASK_STATE.verified], prerequisites: [], waitsFor: [], unresolved: [] };
		const test = featureTestId(config, feature.path);
		const view = mount();
		view.products = snapshot({
			suite: { configs: [config], features: [feature], waypoints: [] },
			tasks: [row],
			conformedBy: { [test]: [{ persistedAs: row.persistedAs, id: row.id }] },
		});
		await view.updateComplete;
		const list = view.shadowRoot?.querySelector(`${targetSelector(SHU_TARGETS["domain-chain-suite-run"])} ${targetSelector(SHU_TARGETS["conformed-by"](test))}`);
		expect(list?.getAttribute("aria-label")).toBe(conformingRecordsLabel("/features/a.feature"));
		expect([...(list?.querySelectorAll("shu-ref") ?? [])].map((ref) => ref.getAttribute("linkTarget"))).toEqual([JSON.stringify({ persistedAs: row.persistedAs, id: row.id })]);
	});

	it("lists a chain finding with a link that opens the declaration it names", async () => {
		const view = mount();
		const source = { package: "@haibun/example", path: "features/a.feature.ts", line: 3, href: "https://example.org/features/a.feature.ts#L3" };
		view.products = snapshot({ findings: [{ kind: LINT_FINDING.UNUSED_WAYPOINT, waypoint: "Made", remedy: { do: OPEN_DECLARATION, source } }] });
		await view.updateComplete;
		const link = view.shadowRoot?.querySelector<HTMLAnchorElement>(
			`${targetSelector(SHU_TARGETS["domain-chain-finding"])} ${targetSelector(SHU_TARGETS["domain-chain-declaration"])}`,
		);
		expect(link?.href).toBe(source.href);
		expect(link?.textContent).toBe(sourceLinkSaid(source));
	});

	it("opens the node its presenter states, and stops the click at the chain, so the panel that holds the chain doesn't read it", async () => {
		const view = mount();
		view.products = mkSnap(1);
		await view.updateComplete;
		const presenter = await mountedPresenter(view, GRAPH);
		const opened = followPaneRequests();
		let reachedHost = false;
		const onHost = () => {
			reachedHost = true;
		};
		document.body.addEventListener(SHU_EVENT.GRAPH_NODE_CLICK, onHost);
		presenter.dispatchEvent(new CustomEvent(SHU_EVENT.GRAPH_NODE_CLICK, { detail: { nodeId: "d0" }, bubbles: true, composed: true }));
		expect(deepLink(UNIFICATION_PARAM.GOAL)).toBe("d0");
		expect(reachedHost).toBe(false);
		document.body.removeEventListener(SHU_EVENT.GRAPH_NODE_CLICK, onHost);
		opened.stop();
	});

	it("routes a feature's node click to its declaration, in a tab of its own", () => {
		const view = mount();
		const declaration = { package: "@haibun/example", path: "features/a.feature.ts", line: 1, href: "https://example.org/features/a.feature.ts#L1" };
		const open = vi.spyOn(window, "open").mockReturnValue(null);
		view.routeNodeClick(chainNode({ id: "feature:/features/a.feature.ts#A", declaration }));
		expect(open).toHaveBeenCalledWith(declaration.href, "_blank", "noopener");
		open.mockRestore();
	});

	it("routes a fact-instance node click to the step that produced it, a field's fact included, without writing a goal deep link", () => {
		const view = mount();
		const opened = followPaneRequests();
		const initialAffGoal = deepLink(UNIFICATION_PARAM.GOAL);
		const whole = factIdOf({ actuality: ACTUALITY_FEATURE, path: [0, 1, 3, 2] });
		const field = factIdOf({ actuality: ACTUALITY_FEATURE, path: [0, 1, 4] }, "issuer");
		view.routeNodeClick(chainNode({ id: `fact:${whole}`, kind: NODE_KIND.factInstance, wasGeneratedBy: { factId: whole, domain: "issuer" } }));
		view.routeNodeClick(chainNode({ id: `fact:${field}`, kind: NODE_KIND.factInstance, wasGeneratedBy: { factId: field, domain: "issuer" } }));
		expect(opened.requested).toEqual([
			{ paneType: "entity", persistedAs: SEQ_PATH_LABEL, id: whole },
			{ paneType: "entity", persistedAs: SEQ_PATH_LABEL, id: `${ACTUALITY_FEATURE}.0.1.4` },
		]);
		expect(deepLink(UNIFICATION_PARAM.GOAL)).toBe(initialAffGoal);
		expect(() => view.routeNodeClick(chainNode({ id: "f", kind: NODE_KIND.factInstance, wasGeneratedBy: { factId: "issuer-1", domain: "issuer" } }))).toThrow(
			factIdWithoutRecordRefusal("issuer-1"),
		);
		opened.stop();
	});
});
