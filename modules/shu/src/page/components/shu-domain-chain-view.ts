/**
 * ShuDomainChainView: the domain chain, drawn by the site's graph presenter.
 *
 * Projects the affordances snapshot (`projectDomainChain`): domains, waypoints and asserted facts as nodes of the kind
 * their goal verdict gives them, the steps between them as edges labelled by the step, and the features of this actuality as
 * nodes of the kind their status gives them, with edges to the waypoints they use and establish. The presenter draws it with
 * the graph's own controls (fit, follow, prune, reading, layout, filters), mounted in light DOM and shown through a slot.
 * A node opens what it names: a fact the step that produced it, a domain or waypoint the affordances panel at it, and a feature
 * its declaration. The affordances panel holds the view and gives it the affordances it reads; the view owns the deep-link
 * selection and lists the affordances' lint findings, each with the declaration it names.
 */
import { html, css, nothing, unsafeCSS, type TemplateResult } from "lit";
import { disclosure, SHU_PANEL_HEADING_CSS, SHU_SLOTTED_VIEW_CSS, shuBaseStyles } from "./styles.js";
import { producingStepOf, projectDomainChain, waypointNodeId, type TAffordancesSnapshot } from "../derivations/project-domain-chain.js";
import { graphToQuads } from "../derivations/graph-quads.js";
import { SHU_EVENT, AFFORDANCE_PARAM, SHU_TAG, SHU_VIEW_TITLE, VIEW_READING_LABEL } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import * as PageHash from "../controllers/hash-controller.js";
import { deepLinkOf, followDeepLink, openRef, paneHref } from "./ref-navigation.js";
import { domainRef, sourceRef, stepRef } from "./shu-ref.js";
import { openDeclaration } from "../controllers/file-controller.js";
import type { TOpenDeclaration } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import { LINT_FINDING, ShownApplicableStepsSchema, type TLintFinding } from "@haibun/core/lib/domains/goal-resolution.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { SHU_TEST_IDS } from "../../domains/test-ids.js";
import { noteActualityFeature } from "../client-cache/controllers/device-controller.js";
import { ShuElement, type TLinkedData } from "./shu-element.js";
import { DomainChainViewSchema } from "../../domains/schemas.js";
import { NODE_KIND, nodeIn, type TGraph, type TGraphNode } from "../domains/graph.js";
import { graphPresenterTag, mountGraphPresenter, presenterIn } from "../controllers/presenter-controller.js";
import { persistingUnder, provideGraphScope } from "../graph/controllers/graph-scope.js";
import type { TGraphPresenter, TPresenterNodeClick } from "../ports.js";
import { REF_DENOTES } from "@haibun/core/lib/domains/typed-links.js";
import { typeShownIn } from "../controllers/catalog-controller.js";
import "./shu-spinner.js";
import { emptyState, waitingTpl } from "./empty-state.js";
import { LoadController } from "../controllers/load-controller.js";
import { applicableSteps } from "../controllers/read-controller.js";
import { hasConduit } from "../controllers/conduit-controller.js";
import { loadRenders } from "./load-renders.js";

/** A finding's link to the declaration it names, where a package holds the declaration's file. */
const declarationTpl = (remedy: TOpenDeclaration | null): TemplateResult | typeof nothing =>
	remedy === null ? nothing : html`: ${sourceRef(remedy.source, SHU_TEST_IDS.DOMAIN_CHAIN.DECLARATION)}`;

/** Where the chain's graph is placed in the view, which is also the test id it is found by, and the scope it keeps its
 *  settings under. */
const CHAIN_GRAPH = { slot: SHU_TEST_IDS.DOMAIN_CHAIN.GRAPH, scope: "domain-chain" } as const;

export class ShuDomainChainView extends ShuElement<typeof DomainChainViewSchema> {
	static override persistFields = ["explanationOpen", "findingsOpen"];

	/** What the embedded graph shows of the chain. */
	summarizeForContext(): TLinkedData | null {
		if (!this.affordances) return null;
		return presenterIn(this, CHAIN_GRAPH.slot)?.summarizeForContext() ?? null;
	}

	static styles = [
		shuBaseStyles,
		css`
		:host { display: flex; flex-direction: column; height: 100%; font-family: inherit; }
		.header { display: flex; justify-content: space-between; align-items: baseline; padding: var(--shu-space-4) var(--shu-space-5) var(--shu-space-2); flex-shrink: 0; }
		.header h3 { ${unsafeCSS(SHU_PANEL_HEADING_CSS)} }
		.shu-disclosure { padding-inline: var(--shu-space-5); flex-shrink: 0; }
		.shu-disclosure p { margin-block: var(--shu-space-2); }
		.graph { flex: 1; min-height: 0; overflow: hidden; }
		${unsafeCSS(SHU_SLOTTED_VIEW_CSS)}
	`,
	];
	static domainSelector = SHU_TAG.DOMAIN_CHAIN_VIEW;

	/** The affordances as its host gave them, and the snapshot of them the chain draws; null before the host gives them. */
	#given: { offered: Record<string, unknown>; snapshot: TAffordancesSnapshot } | null = null;

	/** The affordances the chain draws, or null before its host gives them. */
	private get affordances(): TAffordancesSnapshot | null {
		return this.#given === null ? null : this.#given.snapshot;
	}

	/** The affordances its host gave, as the host gave them. */
	get products(): Record<string, unknown> | undefined {
		return this.#given?.offered;
	}

	/** The affordances its host reads, with their lint findings. */
	set products(p: Record<string, unknown>) {
		const snapshot = this.productsAs(ShownApplicableStepsSchema, p);
		noteActualityFeature(snapshot.actuality);
		this.findings = snapshot.findings;
		this.#given = { offered: p, snapshot };
		this.requestUpdate();
	}
	/** Test-only accessor; production reads happen inside `render()`. */
	getAffordances(): TAffordancesSnapshot | null {
		return this.affordances;
	}
	/** The chain as last projected, in which a node a reader opens is found. */
	private graph: TGraph | null = null;

	constructor() {
		super(DomainChainViewSchema, { explanationOpen: false, findingsOpen: true });
		provideGraphScope(this, persistingUnder(CHAIN_GRAPH.scope));
	}

	protected override onConnected(): void {
		if (!this.hasAttribute("data-testid")) this.setAttribute("data-testid", SHU_TEST_IDS.DOMAIN_CHAIN.ROOT);
		this.autoListen(this, SHU_EVENT.GRAPH_NODE_CLICK, (e) => this.onNodeClick(e));
		// The address names the goal or waypoint the reader is on, which the graph marks as its active node.
		this.autoTeardown(PageHash.onHashChanged(() => presenterIn(this, CHAIN_GRAPH.slot)?.selectNode(this.addressedNode())));
		// A chain the applicable steps panel holds takes its place in the panel's slot before it connects; a chain without one reads.
		if (this.slot === "" && this.#given === null && hasConduit()) void this.#read.run();
	}

	/** The read of the applicable steps a chain opened on its own makes, since a host doesn't give it them. Its outcome is the
	 *  chain's products, or the refusal it shows with the control that reads again. */
	// U-DECISION: a chain a pane opens on its own reads the applicable steps through the load machine, so it resolves to the chain or
	// to a refusal with a control that reads again, rather than waiting for a host. A chain the applicable steps panel holds in its slot
	// takes the panel's read, and states it waits for it.
	readonly #read = new LoadController<Record<string, unknown>>(
		this,
		(signal) => applicableSteps(undefined, signal),
		(outcome) => {
			if (outcome.ok) this.products = outcome.value;
		},
	);

	/** What the chain shows before it holds the affordances: the read it makes on its own, or a wait for the panel that holds it. */
	private loadingTemplate(): TemplateResult {
		return this.#read.render({
			...loadRenders(html`Reading the domain chain`, this.#read),
			pending: () => waitingTpl(html`Waiting for the applicable steps…`),
			completed: () => html``,
		});
	}

	/** The ways the steps' chain is incomplete, as the affordances' lint finds them. */
	private findings: TLintFinding[] = [];

	/** One finding, its step and its domain each a link to its view. */
	private findingTpl(f: TLintFinding): TemplateResult {
		const step = (stepperName: string, stepName: string) => stepRef(stepMethodName(stepperName, stepName));
		switch (f.kind) {
			case LINT_FINDING.UNSUPPLIED_STEP:
				return html`${step(f.stepperName, f.stepName)} takes ${domainRef(f.inputDomain)}, which the steps don't return and a caller doesn't write`;
			case LINT_FINDING.UNREACHABLE_DOMAIN:
				return html`the steps don't take or return ${domainRef(f.domain)}`;
			case LINT_FINDING.UNPRODUCED_DOMAIN:
				return html`a step takes ${domainRef(f.domain)}, and the steps don't return it`;
			case LINT_FINDING.IMPURE_PROOF:
				return html`the proof of ${f.waypoint} runs ${f.line}, which changes what it reads${declarationTpl(f.remedy)}`;
			case LINT_FINDING.UNREACHED_WAYPOINT:
				return html`${f.feature} ensures ${f.line}, whose waypoint is named at run time`;
			case LINT_FINDING.UNESTABLISHED_WAYPOINT:
				return html`${f.usedBy.join(", ")} uses ${f.waypoint}, which doesn't state a wayfare, and no feature establishes it${declarationTpl(f.remedy)}`;
			case LINT_FINDING.UNUSED_WAYPOINT:
				return html`no feature uses ${f.waypoint}${declarationTpl(f.remedy)}`;
			case LINT_FINDING.FEATURE_WITHOUT_EVIDENCE:
				return html`${f.feature} has no recorded verdict${declarationTpl(f.remedy)}`;
		}
	}

	render(): TemplateResult {
		return this.affordances === null ? this.loadingTemplate() : this.chainTemplate();
	}

	/** The chain's header, its explanation and its graph. */
	private chainTemplate(): TemplateResult {
		return html`
			<div class="header"><h3>Domain chain</h3></div>
			${disclosure(
				SHU_TEST_IDS.DOMAIN_CHAIN.READING,
				VIEW_READING_LABEL,
				html`<p>Domains, waypoints, asserted facts and the features of this actuality are nodes; the steps that take and return them are edges, labelled by the step. A feature's edges connect it to the waypoints it uses (prov:used) and establishes (hbn:establishes). A ⚷ on a step means it needs a capability that has not been granted.</p>
				<p>A node's type is its verdict: satisfied, a fact exists; reachable, a path reaches it; unreachable or refused, the resolver's findings. A waypoint's type is the verdict its proof gives now, and a feature's is its status in this actuality or in the last recorded one. The filter's type chips show and hide each verdict, and its property chips each step.</p>
				<p>Open a domain or waypoint to see it in the affordances panel. Open a fact instance to see the step that produced it. Open a feature to see its declaration.</p>`,
				this.state.explanationOpen,
				{ onToggle: (explanationOpen) => this.setState({ explanationOpen }) },
			)}
			${
				graphPresenterTag()
					? html`<div class="graph" data-testid=${CHAIN_GRAPH.slot}><slot name=${CHAIN_GRAPH.slot}></slot></div>`
					: emptyState({
							message: "The site doesn't declare a graph view that draws the chain.",
							next: html`The <a href=${paneHref({ paneType: "component", tag: SHU_TAG.VIEWS_PICKER, label: SHU_VIEW_TITLE.views })}>views</a> it declares.`,
						})
			}
			${
				this.findings.length
					? disclosure(
							SHU_TEST_IDS.DOMAIN_CHAIN.FINDINGS,
							"Findings",
							html`<ul>${this.findings.map((f) => html`<li data-testid=${SHU_TEST_IDS.DOMAIN_CHAIN.FINDING}>${this.findingTpl(f)}</li>`)}</ul>`,
							this.state.findingsOpen,
							{ count: this.findings.length, onToggle: (findingsOpen) => this.setState({ findingsOpen }) },
						)
					: ""
			}
		`;
	}

	/** The chain is projected from each snapshot and given to the presenter, mounted once. */
	protected updated(): void {
		if (!this.affordances) return;
		this.graph = projectDomainChain(this.affordances);
		const presenter = presenterIn(this, CHAIN_GRAPH.slot);
		if (presenter) this.feed(presenter);
		else void mountGraphPresenter(this, CHAIN_GRAPH.slot).then((mounted) => mounted && this.feed(mounted));
	}

	/** Give the presenter the chain, and the node the address names as its active node. */
	private feed(presenter: TGraphPresenter): void {
		if (!this.graph) return;
		const { quads, clusters } = graphToQuads(this.graph);
		presenter.setQuads(quads, clusters);
		presenter.selectNode(this.addressedNode());
	}

	/** The node the address names: its goal, else its waypoint; null where the address doesn't name either. */
	private addressedNode(): string | null {
		const goal = PageHash.hashParam(AFFORDANCE_PARAM.GOAL);
		const waypoint = PageHash.hashParam(AFFORDANCE_PARAM.WAYPOINT);
		return goal ? goal : waypoint ? waypointNodeId(waypoint) : null;
	}

	/** A node the reader opened in the graph opens what it names. The click stops at the chain, so the affordances panel that holds the
	 *  chain doesn't read the node as one of its goal graphs'. */
	private onNodeClick(e: Event): void {
		e.stopPropagation();
		const { nodeId } = (e as CustomEvent<TPresenterNodeClick>).detail;
		this.routeNodeClick(nodeIn(this.graph, nodeId, "the chain graph"));
	}

	/** Click router for a graph node. Public for testability. */
	routeNodeClick(node: TGraphNode): void {
		// U-DECISION: a feature's node opens its file's declaration in a tab of its own, as a finding's source link does, since the
		// page doesn't show a feature's source; a waypoint's node opens the affordances panel, which states its proof and its users.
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
		// Every other node of the chain projection deep-links into the affordances panel.
		const addressed = deepLinkOf(node.link?.href ?? "");
		if (!addressed) throw new Error(`chain node ${node.id} doesn't have a deep link to open`);
		followDeepLink(this, addressed);
	}
}

defineElement(SHU_TAG.DOMAIN_CHAIN_VIEW, ShuDomainChainView);
