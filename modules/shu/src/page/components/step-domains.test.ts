// @vitest-environment jsdom
/**
 * The step domains a view shows through StepDomainsController and stepDomainsTpl: the unification it reads, the lint's findings above the domain chain,
 * the chain drawn by the site's graph presenter in the element the host renders for it, the node the address names marked as the
 * graph's active node, and what each node a reader opens stands for.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { LitElement } from "lit";
import { CHAIN_GRAPH, StepDomainsController } from "../graph/controllers/step-domains-controller.js";
import { chainNodeNoLinkRefusal, openChainNode, stepDomainsTpl } from "./step-domains.js";
import * as PageHash from "../controllers/hash-controller.js";
import { UNIFICATION_PARAM, RPC_METHOD, SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { DOMAIN_UNIFICATION, LINT_FINDING, recordCriterionAddress } from "@haibun/core/lib/domains/goal-resolution.js";
import { factIdOf } from "@haibun/core/lib/seq-path.js";
import { OPEN_DECLARATION } from "@haibun/core/lib/rpc-wire.js";
import { REF_DENOTES } from "@haibun/core/lib/domains/references.js";
import { sourceLinkSaid } from "@haibun/core/lib/domains/source-link.js";
import { waypointTestCase } from "@haibun/core/lib/domains/earl.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { SEQ_PATH_LABEL, Access } from "@haibun/core/lib/domains/resources.js";
import { ServerUnreachable } from "@haibun/core/lib/rpc-wire.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { readingActualityFeature } from "../client-cache/controllers/device-controller.js";
import { declareFakeGraphPresenter, mountedPresenter, type FakeGraphPresenter } from "../../graph-presenter.test-fake.js";
import { providedGraphScope, reportedErrors, setupShuTest, stepsShown, type TShuTestHandle } from "../../test/setup.js";
import { declareRegistry } from "../../test/catalog-fixture.js";
import { followPaneRequests } from "../../test/pane-requests.js";
import { offeredStep, offeredSteps, unknownGoal, type TOffered } from "../../test/unification-fixture.js";
import { NODE_KIND, nodeMissingRefusal, type TGraphNode } from "../domains/graph.js";
import { factNodeId, waypointNodeId } from "../derivations/project-domain-chain.js";
import { FINDINGS_SAID } from "./lint-findings.js";
import { callAgainSaid } from "./shu-refusal.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";

/** The actuality from which a snapshot records its facts. */
const ACTUALITY_FEATURE = "1790000000000-1";
/** The title the Unification view's declaration gives its pane. */
const UNIFICATION_TITLE = "Unification";
const HOST_TAG = "test-step-domains-host";

/** A host that shows the step domains, in its light DOM as a type's pane does. */
class StepDomainsHost extends LitElement {
	shown = true;
	findingsOpen = true;
	readonly steps = new StepDomainsController(
		this,
		() => this.shown,
		(node) => openChainNode(this, node),
	);
	override createRenderRoot(): HTMLElement {
		return this;
	}
	override render() {
		return stepDomainsTpl(this.steps, {
			open: this.findingsOpen,
			toggle: (opened) => {
				this.findingsOpen = opened;
				this.requestUpdate();
			},
		});
	}
}
if (!customElements.get(HOST_TAG)) customElements.define(HOST_TAG, StepDomainsHost);

/** The step that reads the unification, as the site offers it. */
const SHOW_UNIFICATION = {
	method: RPC_METHOD.SHOW_UNIFICATION,
	stepperName: "LogicStepper",
	stepName: "showUnification",
	pattern: "show unification",
	contract: { read: true },
	readsAt: Access.public,
};

/** A snapshot of the actuality, empty except what `offered` states. */
const snapshot = (offered: Partial<TOffered> = {}): TOffered => offeredSteps(ACTUALITY_FEATURE, offered);
/** A snapshot with N forward entries. */
const mkSnap = (n: number): TOffered => snapshot({ forward: Array.from({ length: n }, (_, i) => offeredStep("S", `s${i}`, [`d${i}`])) });

/** A chain node as the projection gives one. */
const chainNode = (node: Partial<TGraphNode> & { id: string }): TGraphNode => ({ label: node.id, ...node });

const clearDeepLink = (): void =>
	PageHash.mergeHashParams(
		{ [UNIFICATION_PARAM.GOAL]: undefined, [UNIFICATION_PARAM.WAYPOINT]: undefined, [UNIFICATION_PARAM.CRITERION]: undefined },
		PageHash.HASH_WRITE.replacement,
	);

describe("step domains", () => {
	let handle: TShuTestHandle;
	/** What the site returns for a read of the unification. */
	let served: () => TOffered;
	afterEach(() => handle.teardown());
	beforeEach(() => {
		document.body.innerHTML = "";
		served = () => mkSnap(1);
		handle = setupShuTest({
			dispatch: (method) => {
				if (method !== RPC_METHOD.SHOW_UNIFICATION) throw new Error(`the step domains read the unification alone, and read ${method}`);
				return served();
			},
		});
		clearDeepLink();
		declareRegistry(stepsShown([SHOW_UNIFICATION]));
		// The site declares the Unification view as core does, and a fact opens the step that produced it.
		declareFakeGraphPresenter({ [DOMAIN_UNIFICATION]: { component: SHU_TAG.UNIFICATION, summary: UNIFICATION_TITLE }, [SEQ_PATH_LABEL]: { component: SHU_TAG.STEP_DETAIL } }, [
			SEQ_PATH_LABEL,
		]);
	});

	/** Mounts a host whose read returns `offered`, and returns it once it holds the unification. */
	const mounted = async (offered: TOffered = mkSnap(1)): Promise<StepDomainsHost> => {
		served = () => offered;
		const host = document.body.appendChild(new StepDomainsHost());
		await vi.waitUntil(() => host.steps.unification !== null);
		await host.updateComplete;
		return host;
	};
	const graphOf = (host: StepDomainsHost): HTMLElement => {
		const el = host.querySelector<HTMLElement>(targetSelector(SHU_TARGETS["domain-chain-graph"]));
		if (el === null) throw new Error("the host doesn't render the chain's graph");
		return el;
	};
	const presenterOf = (host: StepDomainsHost): Promise<FakeGraphPresenter> => mountedPresenter(graphOf(host), CHAIN_GRAPH.slot);

	it("reads the unification only while its host shows the step domains", async () => {
		let reads = 0;
		served = () => {
			reads++;
			return mkSnap(1);
		};
		const host = new StepDomainsHost();
		host.shown = false;
		document.body.appendChild(host);
		await host.updateComplete;
		expect(reads, "a host that doesn't show the step domains doesn't read them").toBe(0);
		host.shown = true;
		host.steps.load();
		await vi.waitUntil(() => host.steps.unification !== null);
		expect(reads).toBe(1);
	});

	it("shows why the read was refused until its reader reads the call again", async () => {
		let refusing = true;
		served = () => {
			if (refusing) throw new ServerUnreachable(`/rpc/${RPC_METHOD.SHOW_UNIFICATION}`, new TypeError("Failed to fetch"));
			return mkSnap(1);
		};
		const host = document.body.appendChild(new StepDomainsHost());
		const stated = (await vi.waitUntil(() => host.querySelector(SHU_TAG.REFUSAL))) as HTMLElement & { updateComplete: Promise<boolean> };
		refusing = false;
		await stated.updateComplete;
		const remedy = stated.shadowRoot?.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["refusal-remedy"]));
		if (remedy === null || remedy === undefined) throw new Error("the refusal states no control that reads the failed call again");
		expect(remedy.textContent, "the control names the call it makes again").toBe(callAgainSaid(RPC_METHOD.SHOW_UNIFICATION));
		remedy.click();
		await vi.waitUntil(() => host.steps.unification !== null);
		await host.updateComplete;
		expect(host.querySelector(SHU_TAG.REFUSAL), "the refused read shows the step domains instead").toBeNull();
	});

	it("draws the chain in the site's graph presenter, in the element its host renders for it, with settings of its own", async () => {
		const host = await mounted(snapshot({ forward: [offeredStep("S", "s", ["vc"])], goals: [unknownGoal("vc")] }));
		const presenter = await presenterOf(host);
		expect(presenter.parentElement).toBe(graphOf(host));
		expect(presenter.hasAttribute("data-external")).toBe(true);
		expect(providedGraphScope(presenter)?.persist, "the scope the chain provides its presenter").toBe(CHAIN_GRAPH.scope);
		expect(presenter.quads.find((q) => q.subject === "vc")?.namedGraph, "a domain is drawn as its verdict").toBe(NODE_KIND.reachable);
		expect(readingActualityFeature(), "a fact's step opens in the actuality the unification is of").toBe(ACTUALITY_FEATURE);
	});

	it("opens the Unification view at a goal's domain a reader opens, keeps the click from its host, and refuses a node the chain doesn't hold", async () => {
		const host = await mounted(snapshot({ forward: [offeredStep("S", "s", ["vc"])], goals: [unknownGoal("vc")] }));
		const presenter = await presenterOf(host);
		const opened = followPaneRequests();
		let reachedHost = false;
		const onHost = () => {
			reachedHost = true;
		};
		host.addEventListener(SHU_EVENT.GRAPH_NODE_CLICK, onHost);
		presenter.openNode("vc");
		expect(PageHash.hashParam(UNIFICATION_PARAM.GOAL)).toBe("vc");
		expect(opened.requested).toEqual([{ paneType: "component", tag: SHU_TAG.UNIFICATION, label: UNIFICATION_TITLE }]);
		expect(reachedHost, "the host doesn't read a click on the chain as one on its own graph").toBe(false);
		expect(reportedErrors(() => presenter.openNode("nowhere")).join()).toMatch(nodeMissingRefusal("the chain graph", "nowhere"));
		host.removeEventListener(SHU_EVENT.GRAPH_NODE_CLICK, onHost);
		opened.stop();
	});

	it("opens a domain that isn't a goal at its type's view", async () => {
		const host = await mounted(mkSnap(1));
		const presenter = await presenterOf(host);
		const opened = followPaneRequests();
		presenter.openNode("d0");
		expect(opened.requested).toEqual([{ paneType: "type", persistedAs: "d0" }]);
		opened.stop();
	});

	it("routes a node to the deep link it names, a feature's node to its declaration in a tab of its own, and refuses a node without a link", async () => {
		const host = await mounted();
		const opened = followPaneRequests();
		openChainNode(host, chainNode({ id: "vc", link: { href: "#?col=shu-unification&u-goal=vc" } }));
		expect(PageHash.hashParam(UNIFICATION_PARAM.GOAL)).toBe("vc");
		const declaration = { package: "@haibun/example", path: "features/a.feature.ts", line: 1, href: "https://example.org/features/a.feature.ts#L1" };
		const open = vi.spyOn(window, "open").mockReturnValue(null);
		openChainNode(host, chainNode({ id: "feature:/features/a.feature.ts#A", declaration }));
		expect(open).toHaveBeenCalledWith(declaration.href, "_blank", "noopener");
		open.mockRestore();
		expect(() => openChainNode(host, chainNode({ id: "vc" }))).toThrow(chainNodeNoLinkRefusal("vc"));
		opened.stop();
	});

	it("marks the goal, waypoint or waypoint's criterion the address names as the graph's active node", async () => {
		const outcome = "Logged in";
		const waypoint = {
			outcome,
			description: "Log in",
			verdict: VERDICT.unknown,
			cause: "its proof doesn't hold",
			method: "WayfareStepper-Logged in",
			args: {},
			paramSlots: [],
			proofStatements: [],
			wayfareStatements: [],
			source: { path: "acts.feature.ts" },
			isBackground: false,
			usedBy: [],
			establishedBy: [],
			standingQuery: null,
			evaluatedBy: null,
			readRefusal: null,
		};
		const host = await mounted(snapshot({ ...mkSnap(2), waypoints: [waypoint] }));
		const presenter = await presenterOf(host);
		PageHash.mergeHashParams({ [UNIFICATION_PARAM.GOAL]: "d1" }, PageHash.HASH_WRITE.replacement);
		expect(presenter.selected).toBe("d1");
		PageHash.mergeHashParams({ [UNIFICATION_PARAM.GOAL]: undefined, [UNIFICATION_PARAM.WAYPOINT]: outcome }, PageHash.HASH_WRITE.replacement);
		expect(presenter.selected, "a waypoint as its waypoint-prefixed node").toBe(waypointNodeId(outcome));
		PageHash.mergeHashParams(
			{ [UNIFICATION_PARAM.WAYPOINT]: undefined, [UNIFICATION_PARAM.CRITERION]: recordCriterionAddress(waypointTestCase(outcome)) },
			PageHash.HASH_WRITE.navigation,
		);
		expect(presenter.selected, "a waypoint's criterion, which its node links").toBe(waypointNodeId(outcome));
		clearDeepLink();
		expect(presenter.selected).toBeNull();
	});

	it("opens the step that produced a fact a reader opens in the graph, a field's fact included, without writing a goal deep link", async () => {
		const whole = factIdOf({ actuality: ACTUALITY_FEATURE, path: [0, 1, 3, 2] });
		const field = factIdOf({ actuality: ACTUALITY_FEATURE, path: [0, 1, 4] }, "issuer");
		const host = await mounted(snapshot({ forward: [offeredStep("S", "s", ["issuer"])], satisfiedDomains: ["issuer"], satisfiedFacts: { issuer: [whole, field] } }));
		const presenter = await presenterOf(host);
		const opened = followPaneRequests();
		presenter.openNode(factNodeId(whole));
		presenter.openNode(factNodeId(field));
		expect(opened.requested).toEqual([
			{ paneType: "entity", persistedAs: SEQ_PATH_LABEL, id: whole },
			{ paneType: "entity", persistedAs: SEQ_PATH_LABEL, id: `${ACTUALITY_FEATURE}.0.1.4` },
		]);
		expect(PageHash.hashParam(UNIFICATION_PARAM.GOAL)).toBeUndefined();
		opened.stop();
	});

	it("lists what the unification's lint found above the graph, each step, domain and declaration a link to its view, and closes as its reader closes it", async () => {
		const source = { package: "@haibun/example", path: "features/a.feature.ts", line: 3, href: "https://example.org/features/a.feature.ts#L3" };
		const host = await mounted(
			snapshot({
				findings: [
					{ kind: LINT_FINDING.UNSUPPLIED_STEP, stepperName: "S", stepName: "s", inputDomain: "order" },
					{ kind: LINT_FINDING.UNREACHABLE_DOMAIN, domain: "dead" },
					{ kind: LINT_FINDING.UNUSED_WAYPOINT, waypoint: "Made", remedy: { do: OPEN_DECLARATION, source } },
					{ kind: LINT_FINDING.UNUSED_STEP, stepperName: "S", steps: [{ stepName: "t", actions: ["S:t"] }] },
				],
			}),
		);
		const section = () => host.querySelector<HTMLDetailsElement>(`details${targetSelector(SHU_TARGETS["domain-chain-findings"])}`);
		expect(section()?.querySelector("summary")?.textContent).toBe(`${FINDINGS_SAID} (4)`);
		const refs = [...(section()?.querySelectorAll(`${targetSelector(SHU_TARGETS["domain-chain-finding"])} shu-ref`) ?? [])].map((ref) => [
			ref.getAttribute("kind"),
			JSON.parse(ref.getAttribute("linkTarget") ?? "{}"),
		]);
		expect(refs).toEqual([
			["step", { method: "S-s" }],
			[REF_DENOTES.type, { domain: "order" }],
			[REF_DENOTES.type, { domain: "dead" }],
			["step", { method: "S-t" }],
			["action", { action: "S:t" }],
		]);
		const link = section()?.querySelector<HTMLAnchorElement>(targetSelector(SHU_TARGETS["domain-chain-declaration"]));
		expect([link?.href, link?.textContent]).toEqual([source.href, sourceLinkSaid(source)]);
		const open = section();
		if (!open) throw new Error("the host shows no findings");
		open.open = false;
		open.dispatchEvent(new Event("toggle"));
		await host.updateComplete;
		expect(host.findingsOpen).toBe(false);
	});
});
