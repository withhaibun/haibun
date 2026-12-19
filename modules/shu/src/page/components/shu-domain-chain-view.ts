import { SHU_CONCERNS } from "../../domains/concern-targets.js";
import { html, css, unsafeCSS, type TemplateResult } from "lit";
import { SHU_SLOTTED_VIEW_CSS, shuBaseStyles } from "./styles.js";
import { producingStepOf, projectDomainChain, waypointNodeId, waypointRelatedNodes, type TUnificationSnapshot } from "../derivations/project-domain-chain.js";
import { graphToQuads } from "../derivations/graph-quads.js";
import { SHU_EVENT, UNIFICATION_PARAM, SHU_TAG, SHU_VIEW_TITLE } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import * as PageHash from "../controllers/hash-controller.js";
import { deepLinkOf, followDeepLink, linkTpl, openRef, paneHref } from "./ref-navigation.js";
import { openDeclaration } from "../controllers/file-controller.js";
import { ShownUnificationSchema } from "@haibun/core/lib/domains/goal-resolution.js";
import { noteActualityFeature } from "../client-cache/controllers/device-controller.js";
import { ShuElement, type TLinkedData } from "./shu-element.js";
import { DomainChainViewSchema } from "../../domains/schemas.js";
import { NODE_KIND, nodeIn, type TGraph, type TGraphNode } from "../domains/graph.js";
import { graphPresenterTag, mountGraphPresenter, presenterIn } from "../controllers/presenter-controller.js";
import { persistingUnder, provideGraphScope } from "../graph/controllers/graph-scope.js";
import type { TGraphPresenter, TPresenterNodeClick } from "../ports.js";
import { REF_DENOTES } from "@haibun/core/lib/domains/references.js";
import { typeShownIn } from "../controllers/catalog-controller.js";
import "./shu-spinner.js";
import { emptyState, waitingTpl } from "./empty-state.js";
import { LoadController } from "../controllers/load-controller.js";
import { unificationRead } from "../controllers/read-controller.js";
import { hasConduit } from "../controllers/conduit-controller.js";
import { loadRenders } from "./load-renders.js";

/** The slot the chain's graph is placed in within the view, and the scope it keeps its settings under. */
export const CHAIN_GRAPH = { slot: "domain-chain-graph", scope: "domain-chain" } as const;

/** The state of a chain that the unification is still being read for. */
export const WAITING_FOR_UNIFICATION = "Waiting for the unification…";

/** The refusal of a chain node that holds no deep link to open, which a projection bug would leave it without. */
export const chainNodeNoLinkRefusal = (id: string): string => `chain node ${id} doesn't have a deep link to open`;

export class ShuDomainChainView extends ShuElement<typeof DomainChainViewSchema> {
	static override persistFields = [];

	/** What the embedded graph shows of the chain. */
	summarizeForContext(): TLinkedData | null {
		if (!this.unification) return null;
		return presenterIn(this, CHAIN_GRAPH.slot)?.summarizeForContext() ?? null;
	}

	static styles = [
		shuBaseStyles,
		css`
		:host { display: flex; flex-direction: column; height: 100%; font-family: inherit; }
		.graph { flex: 1; min-height: 0; overflow: hidden; }
		${unsafeCSS(SHU_SLOTTED_VIEW_CSS)}
	`,
	];
	static domainSelector = SHU_TAG.DOMAIN_CHAIN_VIEW;

	/** The unification as its host gave it, and the snapshot of it the chain draws; null before the host gives it. */
	#given: { offered: Record<string, unknown>; snapshot: TUnificationSnapshot } | null = null;

	/** The unification the chain draws, or null before its host gives it. */
	private get unification(): TUnificationSnapshot | null {
		return this.#given === null ? null : this.#given.snapshot;
	}

	/** The unification its host gave, as the host gave it. */
	get products(): Record<string, unknown> | undefined {
		return this.#given?.offered;
	}

	/** The unification its host reads, with its lint findings. */
	set products(p: Record<string, unknown>) {
		const snapshot = this.productsAs(ShownUnificationSchema, p);
		noteActualityFeature(snapshot.actuality);
		this.#given = { offered: p, snapshot };
		this.requestUpdate();
	}
	/** Test-only accessor; production reads happen inside `render()`. */
	getUnification(): TUnificationSnapshot | null {
		return this.unification;
	}
	/** The chain as last projected, in which a node a reader opens is found. */
	private graph: TGraph | null = null;

	constructor() {
		super(DomainChainViewSchema, {});
		provideGraphScope(this, persistingUnder(CHAIN_GRAPH.scope));
	}

	protected override onConnected(): void {
		this.autoListen(this, SHU_EVENT.GRAPH_NODE_CLICK, (e) => this.onNodeClick(e));
		// The address names the goal or waypoint the reader is on, which the graph marks as its active node, lighting a waypoint's features.
		this.autoTeardown(
			PageHash.onHashChanged(() => {
				const presenter = presenterIn(this, CHAIN_GRAPH.slot);
				if (presenter !== undefined) this.select(presenter);
			}),
		);
		// A chain the Unification view holds takes its place in the panel's slot before it connects; a chain without one reads.
		if (this.slot === "" && this.#given === null && hasConduit()) void this.#read.run();
	}

	/** The read of the unification a chain opened on its own makes, since a host doesn't give it. Its outcome is the
	 *  chain's products, or the refusal it shows with the control that reads again. */
	// U-DECISION: a chain a pane opens on its own reads the unification through the load machine, so it resolves to the chain or
	// to a refusal with a control that reads again, rather than waiting for a host. A chain the Unification view holds in its slot
	// takes the panel's read, and states it waits for it.
	readonly #read = new LoadController<Record<string, unknown>>(
		this,
		(signal) => unificationRead(undefined, signal),
		(outcome) => {
			if (outcome.ok) this.products = outcome.value;
		},
	);

	/** What the chain shows before it holds the unification: the read it makes on its own, or a wait for the panel that holds it. */
	private loadingTemplate(): TemplateResult {
		return this.#read.render({ ...loadRenders(html`Reading the domain chain`), pending: () => waitingTpl(html`${WAITING_FOR_UNIFICATION}`), completed: () => html`` });
	}

	render(): TemplateResult {
		return this.unification === null ? this.loadingTemplate() : this.chainTemplate();
	}

	/** The chain's graph, or where the site declares no graph view, the views it declares. */
	private chainTemplate(): TemplateResult {
		return graphPresenterTag()
			? html`<div class="graph" data-concern=${SHU_CONCERNS["domain-chain-graph"]}><slot name=${CHAIN_GRAPH.slot}></slot></div>`
			: emptyState({
					message: "The site doesn't declare a graph view that draws the chain.",
					next: html`The ${linkTpl(paneHref({ paneType: "component", tag: SHU_TAG.VIEWS_PICKER, label: SHU_VIEW_TITLE.views }), "views")} it declares.`,
				});
	}

	/** The chain is projected from each snapshot and given to the presenter, mounted once. */
	protected updated(): void {
		if (!this.unification) return;
		this.graph = projectDomainChain(this.unification);
		const presenter = presenterIn(this, CHAIN_GRAPH.slot);
		if (presenter) this.feed(presenter);
		else void mountGraphPresenter(this, CHAIN_GRAPH.slot).then((mounted) => mounted && this.feed(mounted));
	}

	/** Give the presenter the chain, and the node the address names as its active node. */
	private feed(presenter: TGraphPresenter): void {
		if (!this.graph) return;
		const { quads, clusters } = graphToQuads(this.graph);
		presenter.setQuads(quads, clusters);
		this.select(presenter);
	}

	/** Marks the node the address names as the presenter's active node, and where it names a waypoint, lights the waypoint with the
	 *  features that establish it and the features that use it. */
	private select(presenter: TGraphPresenter): void {
		presenter.selectNode(this.addressedNode());
		const waypoint = PageHash.hashParam(UNIFICATION_PARAM.WAYPOINT);
		presenter.previewNodes(waypoint === undefined || this.unification === null ? null : waypointRelatedNodes(this.unification.features, waypoint));
	}

	/** The node the address names: its goal, else its waypoint; null where the address doesn't name either. */
	private addressedNode(): string | null {
		const goal = PageHash.hashParam(UNIFICATION_PARAM.GOAL);
		const waypoint = PageHash.hashParam(UNIFICATION_PARAM.WAYPOINT);
		return goal ? goal : waypoint ? waypointNodeId(waypoint) : null;
	}

	/** A node the reader opened in the graph opens what it names. The click stops at the chain, so the Unification view that holds the
	 *  chain doesn't read the node as one of its goal graphs'. */
	private onNodeClick(e: Event): void {
		e.stopPropagation();
		const { nodeId } = (e as CustomEvent<TPresenterNodeClick>).detail;
		this.routeNodeClick(nodeIn(this.graph, nodeId, "the chain graph"));
	}

	/** Click router for a graph node. Public for testability. */
	routeNodeClick(node: TGraphNode): void {
		// U-DECISION: a feature's node opens its file's declaration in a tab of its own, as a finding's source link does, since the
		// page doesn't show a feature's source; a waypoint's node opens the Unification view, which states its proof and its users.
		// A feature's node opens its declaration.
		if (node.declaration !== undefined) {
			openDeclaration(node.declaration);
			return;
		}
		// A fact-instance node opens the step that produced the fact.
		const step = node.kind === NODE_KIND.factInstance ? producingStepOf(node) : undefined;
		if (step !== undefined) {
			openRef(this, { kind: REF_DENOTES.individual, target: { persistedAs: typeShownIn(SHU_TAG.STEP_DETAIL), id: step } }, false);
			return;
		}
		// Every other node of the chain projection deep-links into the Unification view.
		const addressed = deepLinkOf(node.link?.href ?? "");
		if (!addressed) throw new Error(chainNodeNoLinkRefusal(node.id));
		followDeepLink(this, addressed);
	}
}

defineElement(SHU_TAG.DOMAIN_CHAIN_VIEW, ShuDomainChainView);
