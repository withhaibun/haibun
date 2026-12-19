/**
 * ShuDomainChainView: the domain chain, drawn by the site's graph presenter.
 *
 * Projects the unification snapshot (`projectDomainChain`): domains, waypoints and asserted facts as nodes of the kind
 * their goal verdict gives them, the steps between them as edges labelled by the step, and the features of this actuality as
 * nodes of the kind their status gives them, with edges to the waypoints they use and establish. The presenter draws it with
 * the graph's own controls (fit, follow, prune, reading, layout, filters), mounted in light DOM and shown through a slot.
 * A node opens what it names: a fact the step that produced it, a domain or waypoint the Unification view at it, and a feature
 * its declaration. The Unification view holds the view and gives it the unification it reads; the view owns the deep-link
 * selection and lists the unification's lint findings, each with the declaration it names.
 */
import { featureTestId } from "@haibun/core/lib/records/derivations/suite-runs.js";
import { conformedByTpl, type TConformanceStated } from "./task-states-mark.js";
import { pageConcern, SHU_CONCERNS } from "../../domains/concern-targets.js";
import { html, css, nothing, unsafeCSS, type TemplateResult } from "lit";
import { disclosure, SHU_PANEL_HEADING_CSS, SHU_SLOTTED_VIEW_CSS, shuBaseStyles } from "./styles.js";
import { producingStepOf, projectDomainChain, waypointNodeId, waypointRelatedNodes, type TUnificationSnapshot } from "../derivations/project-domain-chain.js";
import { graphToQuads } from "../derivations/graph-quads.js";
import { SHU_EVENT, UNIFICATION_PARAM, SHU_TAG, SHU_VIEW_TITLE, VIEW_READING_LABEL } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import * as PageHash from "../controllers/hash-controller.js";
import { deepLinkOf, followDeepLink, linkTpl, openRef, paneHref } from "./ref-navigation.js";
import { domainRef, sourceRef, stepRef } from "./shu-ref.js";
import { openDeclaration } from "../controllers/file-controller.js";
import type { TOpenDeclaration } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import type { TSuiteFeature, TSuiteRuns } from "@haibun/core/lib/records/domains/suite.js";
import { LINT_FINDING, ShownUnificationSchema, type TLintFinding } from "@haibun/core/lib/domains/goal-resolution.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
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

/** A finding's link to the declaration it names, where a package holds the declaration's file. */
const declarationTpl = (remedy: TOpenDeclaration | null): TemplateResult | typeof nothing =>
	remedy === null ? nothing : html`: ${sourceRef(remedy.source, pageConcern("domain-chain-declaration"))}`;
/** The slot the chain's graph is placed in within the view, and the scope it keeps its settings under. */
export const CHAIN_GRAPH = { slot: "domain-chain-graph", scope: "domain-chain" } as const;

/** The state of a chain that the unification is still being read for. */
export const WAITING_FOR_UNIFICATION = "Waiting for the unification…";

/** The refusal of a chain node that holds no deep link to open, which a projection bug would leave it without. */
export const chainNodeNoLinkRefusal = (id: string): string => `chain node ${id} doesn't have a deep link to open`;

export class ShuDomainChainView extends ShuElement<typeof DomainChainViewSchema> {
	static override persistFields = ["explanationOpen", "findingsOpen", "suiteOpen"];

	/** What the embedded graph shows of the chain. */
	summarizeForContext(): TLinkedData | null {
		if (!this.unification) return null;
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
		this.findings = snapshot.findings;
		this.suiteRuns = snapshot.suite;
		this.conformance = { tasks: snapshot.tasks, conformedBy: snapshot.conformedBy };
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
		super(DomainChainViewSchema, { explanationOpen: false, findingsOpen: true, suiteOpen: true });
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

	/** The ways the steps' chain is incomplete, as the unification's lint finds them. */
	private findings: TLintFinding[] = [];
	private suiteRuns: TSuiteRuns = { configs: [], features: [], waypoints: [] };
	/** The records that conform to the unification's tests, which a feature of the suite's runs lists its own of. */
	private conformance: TConformanceStated = { tasks: [], conformedBy: {} };

	/** One finding, its step and its domain each a link to its view. */
	private findingTpl(f: TLintFinding): TemplateResult {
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

	render(): TemplateResult {
		return this.unification === null ? this.loadingTemplate() : this.chainTemplate();
	}

	/** The chain's header, its explanation and its graph. */
	private chainTemplate(): TemplateResult {
		return html`
			<div class="header"><h3>Domain chain</h3></div>
			${disclosure(
				VIEW_READING_LABEL,
				html`<p>Domains, waypoints, asserted facts and the features of this actuality are nodes; the steps that take and return them are edges, labelled by the step. A feature's edges connect it to the waypoints it uses (prov:used) and establishes (hbn:establishes). A ⚷ on a step means it needs a capability that has not been granted.</p>
				<p>A node's type is its verdict: satisfied, a fact exists; reachable, a path reaches it; unreachable or refused, the resolver's findings. A waypoint's type is the verdict its proof gives now, and a feature's is its status in this actuality or in the last recorded one. The filter's type chips show and hide each verdict, and its property chips each step.</p>
				<p>Open a domain or waypoint to see it in the Unification view. Open a fact instance to see the step that produced it. Open a feature to see its declaration.</p>`,
				this.state.explanationOpen,
				{ onToggle: (explanationOpen) => this.setState({ explanationOpen }), concern: pageConcern("domain-chain-reading") },
			)}
			${
				graphPresenterTag()
					? html`<div class="graph" data-concern=${SHU_CONCERNS["domain-chain-graph"]}><slot name=${CHAIN_GRAPH.slot}></slot></div>`
					: emptyState({
							message: "The site doesn't declare a graph view that draws the chain.",
							next: html`The ${linkTpl(paneHref({ paneType: "component", tag: SHU_TAG.VIEWS_PICKER, label: SHU_VIEW_TITLE.views }), "views")} it declares.`,
						})
			}
			${
				this.findings.length
					? disclosure(
							"Findings",
							html`<ul>${this.findings.map((f) => html`<li data-concern=${SHU_CONCERNS["domain-chain-finding"]}>${this.findingTpl(f)}</li>`)}</ul>`,
							this.state.findingsOpen,
							{ count: this.findings.length, onToggle: (findingsOpen) => this.setState({ findingsOpen }), concern: pageConcern("domain-chain-findings") },
						)
					: ""
			}
			${
				this.suiteRuns.features.length
					? disclosure(
							"Suite runs",
							html`<ul>${this.suiteRuns.features.map((run) => html`<li data-concern=${SHU_CONCERNS["domain-chain-suite-run"]}>${this.suiteRunTpl(run)}</li>`)}</ul>`,
							this.state.suiteOpen,
							{ count: this.suiteRuns.features.length, onToggle: (suiteOpen) => this.setState({ suiteOpen }), concern: pageConcern("domain-chain-suite") },
						)
					: ""
			}
		`;
	}

	/** A feature of a suite's config: the config's file, the feature, how it ended, its cause, and the records that conform to its test. A cause that names a feature links to the
	 *  feature's declaration where this actuality holds the feature, and a cause that names a source or an input states its key. */
	private suiteRunTpl({ config, path, outcome, cause }: TSuiteFeature): TemplateResult {
		const named = cause !== null && "of" in cause ? cause.of : undefined;
		const declared = this.unification?.features.find((feature) => feature.path === named)?.declaration;
		const of = named === undefined ? nothing : html` of ${declared ? sourceRef(declared, pageConcern("domain-chain-cause")) : named}`;
		return html`${config.split("/").slice(-2).join("/")} ${path}: ${outcome}, ${cause === null ? "no cause" : cause.kind}${of}${conformedByTpl(this.conformance, featureTestId(config, path), path)}`;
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
