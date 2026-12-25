/**
 * The step domains a type's pane shows: the domain chain, the domains the steps take and return, the waypoints they reach and the
 * features that reach them, which the site's graph presenter draws. The controller reads the unification while its host shows the step
 * domains, and again as actuality changes it; mounts the presenter in the element its host renders for the graph, with settings of its own;
 * marks the node the route names as the graph's active node; and hands its host each node a reader opens.
 */
import type { ReactiveController, ReactiveControllerHost } from "lit";
import { createRef } from "lit/directives/ref.js";
import { recordCriterionAddress, type TUnification } from "@haibun/core/lib/domains/goal-resolution.js";
import { waypointTestCase } from "@haibun/core/lib/domains/earl.js";
import { SHU_EVENT, SHU_TAG, UNIFICATION_PARAM } from "../../../domains/elements.js";
import { route, routeCell } from "../../controllers/route-controller.js";
import { UnificationController } from "../../controllers/unification-controller.js";
import { persistedTypeOf } from "../../controllers/registry-controller.js";
import { catalog } from "../../controllers/catalog-controller.js";
import { mountGraphPresenter, presenterIn } from "../../controllers/presenter-controller.js";
import { projectDomainChain, waypointNodeId, waypointRelatedNodes, type TChainLinks } from "../../derivations/project-domain-chain.js";
import { graphToQuads } from "../../derivations/graph-quads.js";
import { nodeIn, type TGraph, type TGraphNode } from "../../domains/graph.js";
import type { TGraphPresenter, TPresenterNodeClick } from "../../ports.js";
import { persistingUnder, provideGraphScope } from "./graph-scope.js";

/** The slot the chain's graph is placed in, and the scope it keeps its settings under. */
export const CHAIN_GRAPH = { slot: "domain-chain-graph", scope: "domain-chain" } as const;

/** What a projected graph links its nodes to: the view of the type each domain persists as, which the registry states, and a step's record. */
export const chainLinks = (): TChainLinks => ({ typeOf: persistedTypeOf, stepShownAs: () => catalog().typeShownIn(SHU_TAG.STEP_DETAIL) });

/** The element that shows the step domains: a Lit host whose controllers the controller joins. */
type TStepDomainsHost = ReactiveControllerHost & HTMLElement;

export class StepDomainsController implements ReactiveController {
	/** Whether the host shows the step domains, which it alone reads them for. */
	readonly #shown: () => boolean;
	/** What the host opens for a node a reader opens. */
	readonly #opened: (node: TGraphNode) => void;
	/** The unification, which the host renders. */
	readonly read: UnificationController;
	/** The element the host renders for the chain's graph. */
	readonly graphRef = createRef<HTMLElement>();
	/** The element the presenter is mounted in, given its scope as the host renders it. */
	#scoped: HTMLElement | undefined;
	/** The chain as last projected, in which a node a reader opens is found. */
	#graph: TGraph | null = null;
	#teardowns: (() => void)[] = [];

	constructor(host: TStepDomainsHost, shown: () => boolean, opened: (node: TGraphNode) => void) {
		this.#shown = shown;
		this.#opened = opened;
		this.read = new UnificationController(host, () => undefined);
		host.addController(this);
	}

	/** The unification the chain draws, or null before it is read. */
	get unification(): TUnification | null {
		return this.read.page ?? null;
	}

	hostConnected(): void {
		// A host restored on the step domains reads them as it connects.
		this.load();
		// The route names the goal or waypoint the reader is on, which the graph marks as its active node.
		this.#teardowns.push(routeCell().subscribe(() => this.#select()));
	}

	hostDisconnected(): void {
		for (const teardown of this.#teardowns.splice(0)) teardown();
	}

	/** Reads the unification, where the host shows the step domains and it isn't read yet. */
	load(): void {
		if (this.#shown() && this.read.pending) this.read.open();
	}

	/** The chain is projected from each read and given to the presenter, mounted once in the element the host renders for it. */
	hostUpdated(): void {
		const el = this.graphRef.value;
		const u = this.unification;
		if (!this.#shown() || el === undefined || u === null) return;
		if (this.#scoped !== el) this.#scope(el);
		this.#graph = projectDomainChain(u, chainLinks());
		const presenter = presenterIn(el, CHAIN_GRAPH.slot);
		if (presenter) this.#feed(presenter);
		else void mountGraphPresenter(el, CHAIN_GRAPH.slot).then((mounted) => mounted && this.#feed(mounted));
	}

	/** Gives `el` the chain's own settings, and takes the clicks on the nodes of the graph it holds, so the host doesn't read them as
	 *  clicks on a graph of its own. */
	#scope(el: HTMLElement): void {
		this.#scoped = el;
		provideGraphScope(el, persistingUnder(CHAIN_GRAPH.scope));
		el.addEventListener(SHU_EVENT.GRAPH_NODE_CLICK, (e) => {
			e.stopPropagation();
			const { nodeId } = (e as CustomEvent<TPresenterNodeClick>).detail;
			this.#opened(nodeIn(this.#graph, nodeId, "the chain graph"));
		});
	}

	/** Gives the presenter the chain, and the node the route names as its active node. */
	#feed(presenter: TGraphPresenter): void {
		if (!this.#graph) return;
		const { quads, clusters } = graphToQuads(this.#graph);
		presenter.setQuads(quads, clusters);
		this.#mark(presenter);
	}

	#select(): void {
		const el = this.graphRef.value;
		const presenter = el === undefined ? undefined : presenterIn(el, CHAIN_GRAPH.slot);
		if (presenter !== undefined) this.#mark(presenter);
	}

	/** Marks the node the route names as the presenter's active node, and where it names a waypoint, lights the waypoint with the
	 *  features that establish it and the features that use it. */
	#mark(presenter: TGraphPresenter): void {
		const waypoint = this.#addressedWaypoint();
		const goal = route()[UNIFICATION_PARAM.GOAL];
		presenter.selectNode(goal ? goal : waypoint ? waypointNodeId(waypoint) : null);
		presenter.previewNodes(waypoint === undefined || this.unification === null ? null : waypointRelatedNodes(this.unification.features, waypoint));
	}

	/** The waypoint the route names: by its outcome, or by its criterion; undefined where it names none. */
	#addressedWaypoint(): string | undefined {
		const { [UNIFICATION_PARAM.WAYPOINT]: waypoint, [UNIFICATION_PARAM.CRITERION]: criterion } = route();
		if (waypoint !== null) return waypoint;
		return this.unification?.waypoints.find(({ outcome }) => recordCriterionAddress(waypointTestCase(outcome)) === criterion)?.outcome;
	}
}
