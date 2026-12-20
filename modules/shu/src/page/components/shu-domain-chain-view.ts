/**
 * ShuDomainChainView: the domains the steps take and return, the waypoints they reach and the features that reach them, as a graph each
 * of whose nodes opens what it stands for, beneath what the unification's lint found where the chain is incomplete.
 */
import { pageConcern, SHU_CONCERNS } from "../../domains/concern-targets.js";
import { html, css, nothing, unsafeCSS, type TemplateResult } from "lit";
import { disclosure, SHU_SLOTTED_VIEW_CSS, shuBaseStyles } from "./styles.js";
import { projectDomainChain, waypointNodeId, waypointRelatedNodes, type TChainLinks } from "../derivations/project-domain-chain.js";
import { graphToQuads } from "../derivations/graph-quads.js";
import { SHU_EVENT, UNIFICATION_PARAM, SHU_TAG, SHU_VIEW_TITLE } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import * as PageHash from "../controllers/hash-controller.js";
import { deepLinkOf, followDeepLink, linkTpl } from "./ref-navigation.js";
import { paneHref } from "../derivations/pane-kinds.js";
import { openDeclaration } from "../controllers/file-controller.js";
import { LINT_FINDING, recordCriterionAddress, ShownUnificationSchema, type TLintFinding, type TUnification } from "@haibun/core/lib/domains/goal-resolution.js";
import { waypointTestCase } from "@haibun/core/lib/domains/earl.js";
import type { TOpenDeclaration } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { domainRef, sourceRef, stepRef } from "./shu-ref.js";
import { findDomain } from "../controllers/registry-controller.js";
import { STATED_ENTRY_CSS, statedEntryTpl } from "./stated-entry.js";
import { noteActualityFeature } from "../client-cache/controllers/device-controller.js";
import { ShuElement, type TLinkedData } from "./shu-element.js";
import { DomainChainViewSchema } from "../../domains/schemas.js";
import { nodeIn, type TGraph, type TGraphNode } from "../domains/graph.js";
import { graphPresenterTag, mountGraphPresenter, presenterIn } from "../controllers/presenter-controller.js";
import { persistingUnder, provideGraphScope } from "../graph/controllers/graph-scope.js";
import type { TGraphPresenter, TPresenterNodeClick } from "../ports.js";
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

/** The label of the section of what the unification's lint found. */
export const FINDINGS_SAID = "Findings";

/** What the chain links its nodes to: the view of the type each domain persists as, which the registry states, and a step's record. */
const chainLinks = (): TChainLinks => ({ typeOf: (domain) => findDomain(domain)?.persistedAs ?? domain, stepShownAs: () => typeShownIn(SHU_TAG.STEP_DETAIL) });

/** A finding's link to the declaration it names, where a package holds the declaration's file. */
const declarationTpl = (remedy: TOpenDeclaration | null): TemplateResult | typeof nothing =>
	remedy === null ? nothing : html`: ${sourceRef(remedy.source, pageConcern("domain-chain-declaration"))}`;

/** A finding of the unification's lint, its step and its domain each a link to its view. */
function findingSaid(f: TLintFinding): TemplateResult {
	const step = (stepperName: string, stepName: string) => stepRef(stepMethodName(stepperName, stepName));
	switch (f.kind) {
		case LINT_FINDING.UNSUPPLIED_STEP:
			return html`${step(f.stepperName, f.stepName)} takes ${domainRef(f.inputDomain)}, but no step returns it and a caller doesn't supply it`;
		case LINT_FINDING.UNREACHABLE_DOMAIN:
			return html`no step takes or returns ${domainRef(f.domain)}`;
		case LINT_FINDING.UNPRODUCED_DOMAIN:
			return html`a step takes ${domainRef(f.domain)}, but no step returns it`;
		case LINT_FINDING.IMPURE_PROOF:
			return html`the proof of ${f.waypoint} runs ${f.line}, which makes a change where a proof should only read${declarationTpl(f.remedy)}`;
		case LINT_FINDING.UNREACHED_WAYPOINT:
			return html`${f.feature} ensures ${f.line}, a line that doesn't name its waypoint until the feature runs`;
		case LINT_FINDING.UNESTABLISHED_WAYPOINT:
			return html`${f.usedBy.join(", ")} uses ${f.waypoint}, which has no wayfare, and no feature establishes it${declarationTpl(f.remedy)}`;
		case LINT_FINDING.UNUSED_WAYPOINT:
			return html`no feature uses ${f.waypoint}${declarationTpl(f.remedy)}`;
		case LINT_FINDING.FEATURE_WITHOUT_EVIDENCE:
			return html`${f.feature} has no recorded verdict${declarationTpl(f.remedy)}`;
	}
}

export class ShuDomainChainView extends ShuElement<typeof DomainChainViewSchema> {
	static override persistFields = ["findingsOpen"];

	/** What the embedded graph shows of the chain. */
	summarizeForContext(): TLinkedData | null {
		if (!this.unification) return null;
		return presenterIn(this, CHAIN_GRAPH.slot)?.summarizeForContext() ?? null;
	}

	static styles = [
		shuBaseStyles,
		css`
		:host { display: flex; flex-direction: column; height: 100%; font-family: inherit; }
		.findings { flex: none; max-height: 40%; overflow: auto; padding: 0 var(--shu-space-3); }
		.graph { flex: 1; min-height: 0; overflow: hidden; }
		${unsafeCSS(STATED_ENTRY_CSS)}
		${unsafeCSS(SHU_SLOTTED_VIEW_CSS)}
	`,
	];
	static domainSelector = SHU_TAG.DOMAIN_CHAIN_VIEW;

	/** The unification as its host gave it, and as the chain reads it; null before the host gives it. */
	#given: { offered: Record<string, unknown>; unification: TUnification } | null = null;

	/** The unification the chain draws, or null before its host gives it. */
	private get unification(): TUnification | null {
		return this.#given === null ? null : this.#given.unification;
	}

	/** The unification its host gave, as the host gave it. */
	get products(): Record<string, unknown> | undefined {
		return this.#given?.offered;
	}

	/** The unification its host reads, with its lint findings. */
	set products(p: Record<string, unknown>) {
		const unification = this.productsAs(ShownUnificationSchema, p);
		noteActualityFeature(unification.actuality);
		this.#given = { offered: p, unification };
		this.requestUpdate();
	}
	/** Test-only accessor; production reads happen inside `render()`. */
	getUnification(): TUnification | null {
		return this.unification;
	}
	/** The chain as last projected, in which a node a reader opens is found. */
	private graph: TGraph | null = null;

	constructor() {
		super(DomainChainViewSchema, { findingsOpen: true });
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
		return this.unification === null ? this.loadingTemplate() : html`${this.findingsTemplate(this.unification.findings)}${this.chainTemplate()}`;
	}

	/** What the unification's lint found, each finding's step, domain and declaration linked, or nothing where it found nothing. */
	private findingsTemplate(findings: readonly TLintFinding[]): TemplateResult | typeof nothing {
		if (findings.length === 0) return nothing;
		const entries = html`${findings.map((f) => statedEntryTpl({ concern: pageConcern("domain-chain-finding"), subject: findingSaid(f) }))}`;
		const open = this.state.findingsOpen;
		return html`<div class="findings">${disclosure(FINDINGS_SAID, open ? entries : html``, open, {
			count: findings.length,
			concern: pageConcern("domain-chain-findings"),
			onToggle: (opened) => this.setState({ findingsOpen: opened }),
		})}</div>`;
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
		this.graph = projectDomainChain(this.unification, chainLinks());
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
		const waypoint = this.addressedWaypoint();
		presenter.previewNodes(waypoint === undefined || this.unification === null ? null : waypointRelatedNodes(this.unification.features, waypoint));
	}

	/** The waypoint the address names: by its outcome, or by its criterion, which a waypoint's node links; undefined where it names none. */
	private addressedWaypoint(): string | undefined {
		const waypoint = PageHash.hashParam(UNIFICATION_PARAM.WAYPOINT);
		if (waypoint !== undefined) return waypoint;
		const criterion = PageHash.hashParam(UNIFICATION_PARAM.CRITERION);
		return this.unification?.waypoints.find(({ outcome }) => recordCriterionAddress(waypointTestCase(outcome)) === criterion)?.outcome;
	}

	/** The node the address names: its goal, else its waypoint; null where the address doesn't name either. */
	private addressedNode(): string | null {
		const goal = PageHash.hashParam(UNIFICATION_PARAM.GOAL);
		const waypoint = this.addressedWaypoint();
		return goal ? goal : waypoint ? waypointNodeId(waypoint) : null;
	}

	/** A node the reader opened in the graph opens what it names. The click stops at the chain, so the Unification view that holds the
	 *  chain doesn't read the node as one of its goal graphs'. */
	private onNodeClick(e: Event): void {
		e.stopPropagation();
		const { nodeId } = (e as CustomEvent<TPresenterNodeClick>).detail;
		this.routeNodeClick(nodeIn(this.graph, nodeId, "the chain graph"));
	}

	/** Opens what `node` stands for: a feature's file in a tab of its own, as a finding's source link does, since the page doesn't show a
	 *  feature's source, and every other node's link beside the chain. Public for testability. */
	routeNodeClick(node: TGraphNode): void {
		if (node.declaration !== undefined) {
			openDeclaration(node.declaration);
			return;
		}
		const addressed = deepLinkOf(node.link?.href ?? "");
		if (!addressed) throw new Error(chainNodeNoLinkRefusal(node.id));
		followDeepLink(this, addressed);
	}
}

defineElement(SHU_TAG.DOMAIN_CHAIN_VIEW, ShuDomainChainView);
