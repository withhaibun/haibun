/**
 * <shu-path-column>: the paths to one criterion or goal of the unification, which a row's or a record's `Plan a path here` opens in a pane of its
 * own, so Back, Reload and a shared link restore it. A graph from left to right draws the paths together, and a card for each states its steps and
 * its inputs, and starts it. A reader who points at a card sees its path lit in the graph. The graph's own control gives it the whole pane.
 */
import { css, html, nothing, unsafeCSS, type PropertyValues, type TemplateResult } from "lit";
import * as z from "zod";
import type { TBinding, TCriterion, TFieldBinding, TPlan, TUnification } from "@haibun/core/lib/domains/goal-resolution.js";
import type { TDomainKey } from "@haibun/core/lib/domains/domains.js";
import { PROGRAM_SYMBOL } from "@haibun/core/lib/domains/logic-symbols.js";
import { StepMethodSchema, stepMethodName, type TStepMethod } from "@haibun/core/lib/steps/domains/step-method.js";
import { pageConcern, SHU_CONCERNS } from "../../domains/concern-targets.js";
import { pathPaneLabel, SHU_EVENT, SHU_TAG, UNIFICATION_PARAM } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { pageWindowSaid } from "../controllers/page-window-controller.js";
import { mountGraphPresenter, presenterIn } from "../controllers/presenter-controller.js";
import { heldStepsOf, persistedTypeOf } from "../controllers/registry-controller.js";
import { chooseStep } from "../controllers/step-choice.js";
import { UnificationController } from "../controllers/unification-controller.js";
import { runSourcesOf, runsToward } from "../derivations/criterion-runs.js";
import { graphToQuads } from "../derivations/graph-quads.js";
import { projectCriterionPath } from "../derivations/project-criterion-path.js";
import { nodeLinks, unificationHref } from "../derivations/project-domain-chain.js";
import { pathNodeIds, projectGoalPaths } from "../derivations/project-goal-paths.js";
import { safeHTML } from "../derivations/safe-html.js";
import { noPathSaid, noRunSaid, plannedAt, producedDirectlySaid, producersOf } from "../derivations/unification-plan.js";
import { nodeIn, type TGraph } from "../domains/graph.js";
import { persistingUnder, provideGraphScope } from "../graph/controllers/graph-scope.js";
import { chainLinks } from "../graph/controllers/step-domains-controller.js";
import { VIEW } from "../graph/domains/views.js";
import type { TGraphPresenter, TPresenterNodeClick } from "../ports.js";
import { resolutionTpl } from "./goal-said.js";
import { openGraphNode } from "./graph-node-link.js";
import { joined } from "./joined.js";
import { loadTpl } from "./load-renders.js";
import { linkTpl } from "./ref-navigation.js";
import { ShuElement, type TLinkedData } from "./shu-element.js";
import { domainRef, factIdRef, stepRef } from "./shu-ref.js";
import { SCOPE_NOTICE, scopeNoticeTpl } from "./shu-scope-notice.js";
import { STATED_ENTRY_CSS, statedEntryTpl } from "./stated-entry.js";
import { disclosure, SHU_ACCENT_CONTROL_CSS, SHU_BOUNDED_PARTS_CSS, SHU_SLOTTED_VIEW_CSS, SHU_VIEWPORT_CSS, shuBaseStyles } from "./styles.js";

/** The slot the paths' graph is shown in, and the store its settings persist under. */
const GRAPH = { slot: "path-graph", scope: "path-graph" } as const;

/** The attribute the column carries while the graph fills it. */
const FILLED = "data-graph-fills";

/** What the column states where the page states a window of time, which the reasoner doesn't plan in. */
export const PATHS_OF_NOW_SAID = "These paths are of what actuality holds now, and not of the window of time the page shows";

/** The label of the control that starts a path. */
export const START_PATH_SAID = "Start this path";

const StateSchema = z.object({ plan: z.string(), closedBindings: z.array(z.string()).describe("The inputs of a path whose fields a reader closed") });

/** One path as its card states it: the step it starts with and that step's arguments, each step with its line, and the inputs of the last. */
type TPathShown = {
	readonly start: { readonly method: TStepMethod; readonly args?: Record<string, unknown> };
	readonly steps: readonly { readonly method: TStepMethod; readonly said: string }[];
	readonly bindings: readonly TBinding[];
};

/** What the column shows: the criterion or goal by its name, the address of its row, its verdict, what its row states of how it is reached, its paths and their graph. */
type TPathsShown = {
	readonly name: string;
	readonly row: string;
	readonly verdict: string;
	readonly said: TemplateResult | typeof nothing;
	readonly paths: readonly TPathShown[];
	readonly graph: TGraph;
};

/** A plan of a goal as its card states it. The first step's form asks for what the plan can't state. */
function planShown({ steps, bindings }: TPlan): TPathShown {
	const named = steps.map(({ stepperName, stepName, gwta }) => ({ method: stepMethodName(stepperName, stepName), said: gwta ?? "" }));
	const [first] = named;
	if (first === undefined) throw new Error("a plan states the steps that reach its goal, and this one states none");
	return { start: { method: first.method }, steps: named, bindings };
}

export class ShuPathColumn extends ShuElement<typeof StateSchema> {
	static override persistFields = ["closedBindings"];

	readonly #unification = new UnificationController(this, () => undefined);

	/** What the column drew last, so a read that leaves the paths as they were leaves the graph. */
	#drawn: { readonly graph: TGraph; readonly stated: string } | undefined;

	summarizeForContext(): TLinkedData | null {
		const shown = this.#shown();
		if (shown === undefined) return null;
		return {
			"@id": `path:${this.state.plan}`,
			name: `the paths to ${shown.name}, which is ${shown.verdict}`,
			paths: shown.paths.map(({ steps }) => steps.map(({ method }) => method)),
		};
	}

	static override styles = [
		shuBaseStyles,
		css`
			:host { ${unsafeCSS(SHU_VIEWPORT_CSS)} }
			${unsafeCSS(SHU_BOUNDED_PARTS_CSS)}
			${unsafeCSS(STATED_ENTRY_CSS)}
			${unsafeCSS(SHU_SLOTTED_VIEW_CSS)}
			.bounded-head, .bounded-details { padding: var(--shu-space-3) var(--shu-space-4); }
			.graph { flex: 1 1 0; min-height: 40%; }
			:host([${unsafeCSS(FILLED)}]) > :not(.graph) { display: none; }
			button.start-path:not(:disabled) { ${unsafeCSS(SHU_ACCENT_CONTROL_CSS)} }
			.plan-steps, .composite-fields { margin: var(--shu-space-1) 0 var(--shu-space-1) var(--shu-space-6); padding: 0; }
			.binding-fact { color: var(--shu-success); }
			.binding-arg { color: var(--shu-warn); }
			.binding-composite { color: var(--shu-pred); }
			.composite-binding { margin: 0 var(--shu-space-4); }
			.composite-binding > .shu-disclosure { margin: 0; }
			.field-domain { color: var(--shu-pred); font-size: var(--shu-font-xs); }
		`,
	];

	constructor() {
		super(StateSchema, { plan: "", closedBindings: [] });
		provideGraphScope(this, {
			...persistingUnder(GRAPH.scope),
			layout: VIEW.lr,
			room: { enter: () => this.toggleAttribute(FILLED, true), leave: () => this.toggleAttribute(FILLED, false) },
		});
	}

	protected override onConnected(): void {
		this.autoListen(this, SHU_EVENT.GRAPH_NODE_CLICK, (e) => {
			const { nodeId } = (e as CustomEvent<TPresenterNodeClick>).detail;
			openGraphNode(this, nodeIn(this.#drawn?.graph, nodeId, `the graph of the paths to ${this.state.plan}`));
		});
	}

	/** Reads the unification and shows the paths to `plan`: a criterion's address, a goal's domain, or a record's typed CURIE. */
	open(plan: string): void {
		this.setState({ plan });
		this.#unification.open();
	}

	/** What the column shows of `plan`, or undefined where the unification isn't read or plans no path to it. */
	#shown(): TPathsShown | undefined {
		const u = this.#unification.page;
		const planned = u === undefined ? undefined : plannedAt(u, this.state.plan, persistedTypeOf);
		if (u === undefined || planned === undefined) return undefined;
		return "goal" in planned ? this.#goalShown(planned.goal, u) : this.#criterionShown(planned.criterion, u);
	}

	#goalShown(goal: TUnification["goals"][number], { goals }: TUnification): TPathsShown {
		const links = nodeLinks(new Set(goals.map(({ domain }) => domain)), chainLinks());
		return {
			name: goal.domain,
			row: unificationHref(UNIFICATION_PARAM.GOAL, goal.domain),
			verdict: goal.resolution.verdict,
			said: resolutionTpl(goal),
			paths: goal.resolution.plans.map(planShown),
			graph: projectGoalPaths(goal.resolution, links),
		};
	}

	#criterionShown(criterion: TCriterion, u: TUnification): TPathsShown {
		const sources = runSourcesOf(u);
		const runs = runsToward(criterion, sources, heldStepsOf());
		const links = nodeLinks(new Set(u.goals.map(({ domain }) => domain)), chainLinks());
		return {
			name: criterion.name,
			row: unificationHref(UNIFICATION_PARAM.CRITERION, criterion.address),
			verdict: criterion.verdict,
			said: runs.length === 0 ? html`<div>${noRunSaid(criterion.name)}</div>` : nothing,
			paths: runs.map(({ method: stated, args, named, shows }) => {
				const method = StepMethodSchema.parse(stated);
				return { start: { method, args }, steps: [{ method, said: named ?? shows }], bindings: [] };
			}),
			graph: projectCriterionPath(criterion, sources.criteria, runs, links),
		};
	}

	override render(): TemplateResult {
		return loadTpl(this.#unification, html`Reading the paths to ${this.state.plan}`, () => this.#pathsTpl(this.#shown()));
	}

	#pathsTpl(shown: TPathsShown | undefined): TemplateResult {
		if (shown === undefined) return html`<div class="bounded-head">${this.#unplannedTpl()}</div>`;
		const { name, row, verdict, said, paths } = shown;
		return html`<div class="bounded-head">
				${pageWindowSaid() === undefined ? nothing : scopeNoticeTpl(SCOPE_NOTICE.current, html`${PATHS_OF_NOW_SAID}: ${pageWindowSaid()?.said}.`)}
				<div data-concern=${SHU_CONCERNS["path-row"]}>${linkTpl(row, name)} is ${verdict}</div>${said}
			</div>
			<div class="graph" data-concern=${SHU_CONCERNS["path-graph"]}><slot name=${GRAPH.slot}></slot></div>
			${paths.length === 0 ? nothing : html`<div class="bounded-details">${paths.map((path, i) => this.#cardTpl(path, i, name))}</div>`}`;
	}

	/** What the column states of a record it plans no path to: the steps that each produce a record of its type, where the page may call one,
	 *  or that it may call none. */
	#unplannedTpl(): TemplateResult {
		const { plan } = this.state;
		const producers = producersOf(this.#unification.page?.forward ?? [], plan, persistedTypeOf);
		const said = producers.length === 0 ? noPathSaid(plan) : html`${producedDirectlySaid(plan)} ${joined(producers.map((method) => stepRef(method)))}`;
		return html`<p data-concern=${SHU_CONCERNS["path-unplanned"]}>${said}</p>`;
	}

	#cardTpl({ start, steps, bindings }: TPathShown, index: number, name: string): TemplateResult {
		const { plan } = this.state;
		const key = `${plan}-${index}`;
		const press = (): void => chooseStep(this, start);
		return statedEntryTpl({
			concern: pageConcern("path-card", key),
			subject: html`Path ${index + 1}: ${name} ${PROGRAM_SYMBOL.neck} <button type="button" class="start-path" data-concern=${SHU_CONCERNS["start-path"]} data-concern-key=${key} title=${`Open ${start.method} in the actions bar`} @click=${press}>${START_PATH_SAID}</button>`,
			detail: html`<ol class="plan-steps">${steps.map(({ method, said }) => html`<li>${stepRef(method)}${said === "" ? "" : html`, ${said}`}</li>`)}</ol>
				${bindings.length === 0 ? nothing : this.#bindingsTpl(bindings, [plan, JSON.stringify(steps.map(({ method }) => method))])}`,
			preview: { of: JSON.stringify([plan, steps, bindings]), show: (pointed) => this.#preview(pointed ? index : undefined) },
		});
	}

	/** Lights the nodes the path at `index` runs through and dims the rest; an undefined path ends the preview. */
	#preview(index: number | undefined): void {
		if (this.#drawn === undefined) return;
		presenterIn(this, GRAPH.slot)?.previewNodes(index === undefined ? null : pathNodeIds(this.#drawn.graph, index));
	}

	#bindingsTpl(bindings: readonly TBinding[], path: readonly string[]): TemplateResult {
		const bindingTpl = (binding: TBinding, i: number): TemplateResult => {
			if (binding.kind === "fact") return html`<span class="binding-fact">${domainRef(binding.domain)}#${safeHTML(factIdRef(binding.factId))}</span>`;
			if (binding.kind === "composite") return this.#compositeTpl(binding.domain, binding.fields, [...path, String(i)]);
			return html`<span class="binding-arg">${domainRef(binding.domain)} (you supply)</span>`;
		};
		return html`<div>inputs: ${joined(bindings.map(bindingTpl))}</div>`;
	}

	/** A composite binding as a tree of its fields, each a fact that fills it, a composite of its own, or a value the reader supplies. */
	#compositeTpl(domain: TDomainKey, fields: readonly TFieldBinding[], path: readonly string[]): TemplateResult {
		const key = JSON.stringify([...path, domain]);
		const { closedBindings } = this.state;
		const valueTpl = (field: TFieldBinding): TemplateResult => {
			if (field.kind === "fact") return html`${safeHTML(factIdRef(field.factId))}`;
			if (field.kind === "composite") return this.#compositeTpl(field.fieldDomain || domain, field.fields, [...path, domain, field.fieldName]);
			return html`<code class="binding-arg">(you supply)</code>`;
		};
		// U-DECISION: a field's domain is a resource of its own, so it links its view through domainRef; a primitive field's type stays text.
		const typeSaid = ({ fieldDomain, fieldType }: TFieldBinding): TemplateResult | string => (fieldDomain === "" ? fieldType || "value" : domainRef(fieldDomain));
		const rows = fields.map(
			(field) =>
				html`<li><span class="field-name">${field.fieldName}</span><span class="field-domain">: ${typeSaid(field)}${field.optional ? "?" : ""}</span> ${valueTpl(field)}</li>`,
		);
		return html`<div class="composite-binding">${disclosure(
			html`<span class="binding-composite">${domainRef(domain)}</span>`,
			html`<ul class="composite-fields">${rows}</ul>`,
			!closedBindings.includes(key),
			{
				count: fields.length,
				concern: pageConcern("path-binding"),
				onToggle: (open) => this.setState({ closedBindings: open ? closedBindings.filter((closed) => closed !== key) : [...closedBindings, key] }),
			},
		)}</div>`;
	}

	/** Titles the pane by what the paths lead to, and draws them in the site's graph presenter, again only where they changed. */
	protected override updated(_changed: PropertyValues): void {
		const shown = this.#unification.completed ? this.#shown() : undefined;
		if (shown === undefined) return;
		const { graph, name } = shown;
		const stated = JSON.stringify(graph);
		if (stated === this.#drawn?.stated) return;
		this.#drawn = { graph, stated };
		this.titlePane(() => pathPaneLabel(name));
		const presenter = presenterIn(this, GRAPH.slot);
		if (presenter) this.#feed(presenter);
		else void mountGraphPresenter(this, GRAPH.slot).then((mounted) => mounted && this.#feed(mounted));
	}

	#feed(presenter: TGraphPresenter): void {
		if (this.#drawn === undefined) return;
		const { quads, clusters } = graphToQuads(this.#drawn.graph);
		presenter.setQuads(quads, clusters);
	}
}

defineElement(SHU_TAG.PATH_COLUMN, ShuPathColumn);
