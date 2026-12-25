/**
 * <shu-path-column>: the column of one entry of the unification, which the entry's name in a list opens, or `Plan a path` in the actions of a record's
 * pane, so Back, Reload and a shared link restore it. It states the same parts in the same order for each entry: its verdict and why, what the entry states,
 * what it relates to, and how to reach it. A graph from left to right draws the paths to the entry together, and a card for each states its steps and its inputs, and
 * starts it. A reader who points at a card sees its path lit in the graph. The graph's own control gives it the whole pane.
 */
import { css, html, nothing, unsafeCSS, type PropertyValues, type TemplateResult } from "lit";
import * as z from "zod";
import type { TAction } from "@haibun/core/lib/domains/actions.js";
import { recordCriterionAddress, type TBinding, type TFieldBinding } from "@haibun/core/lib/domains/goal-resolution.js";
import { BADGE_STATE } from "@haibun/core/lib/domains/state-badge.js";
import type { TDomainKey } from "@haibun/core/lib/domains/domains.js";
import { pageConcern, SHU_CONCERNS } from "../../domains/concern-targets.js";
import { SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { pageLacksFor } from "../controllers/authority-controller.js";
import { defineElement } from "../controllers/element-controller.js";
import { pageWindowSaid } from "../controllers/page-window-controller.js";
import { mountGraphPresenter, presenterIn } from "../controllers/presenter-controller.js";
import { findStep, persistedTypeOf } from "../controllers/registry-controller.js";
import { chooseStep } from "../controllers/step-choice.js";
import { UnificationController } from "../controllers/unification-controller.js";
import { graphToQuads } from "../derivations/graph-quads.js";
import { entryHref, nodeLinks } from "../derivations/project-domain-chain.js";
import { pathNodeIds } from "../derivations/project-goal-paths.js";
import { safeHTML } from "../derivations/safe-html.js";
import type { TEntry, TEntryPath, TEntryReach, TEntryRelation, TEntryStatement, TRelated } from "../derivations/unification-entries.js";
import { needsSaid, NO_PATH_SAID, noPathSaid, pathSaid, PICK_ONE_SAID, producedDirectlySaid, producersOf, RUN_AGAIN_SAID, waysToReach } from "../derivations/unification-plan.js";
import { nodeIn, type TGraph } from "../domains/graph.js";
import { persistingUnder, provideGraphScope } from "../graph/controllers/graph-scope.js";
import { chainLinks } from "../graph/controllers/step-domains-controller.js";
import { layeredLayout } from "../graph/derivations/layered-layout.js";
import { VIEW } from "../graph/domains/views.js";
import type { TGraphPresenter, TPresenterNodeClick } from "../ports.js";
import { openGraphNode } from "./graph-node-link.js";
import { joined } from "./joined.js";
import { loadTpl } from "./load-renders.js";
import { linkTpl } from "./ref-navigation.js";
import { ShuElement, type TLinkedData } from "./shu-element.js";
import { describedTpl } from "./shu-markdown.js";
import { domainRef, factIdRef, recordRef, requestRef, sourceRef, stepRef, termRef, typeRef } from "./shu-ref.js";
import { SCOPE_NOTICE, scopeNoticeTpl } from "./shu-scope-notice.js";
import { statementTpl } from "./statement.js";
import { stateBadgeTpl } from "./state-badge.js";
import { STATED_ENTRY_CSS, statedEntryTpl } from "./stated-entry.js";
import { disclosure, GRAPH_CONTENT_H, SHU_ACCENT_CONTROL_CSS, SHU_GRAPH_AMONG_TEXT_CSS, SHU_SLOTTED_VIEW_CSS, SHU_PANE_HEIGHT_CSS, shuBaseStyles } from "./styles.js";

/** The parts of an entry's column in their order, each with its heading, and what the column states where an entry has nothing to state in one. */
export const ENTRY_PART = {
	verdict: { heading: "Verdict", none: "" },
	states: { heading: "What it states", none: "It states nothing beyond its name." },
	relations: { heading: "What it relates to", none: "It relates to nothing the page may read." },
	reach: { heading: "How to reach it", none: NO_PATH_SAID },
} as const;
type TEntryPart = keyof typeof ENTRY_PART;

/** The slot the paths' graph is shown in, and the store its settings persist under. */
const GRAPH = { slot: "path-graph", scope: "path-graph" } as const;

/** The attribute the column carries while the graph fills it. */
const FILLED = "data-graph-fills";

/** What the column states where the page states a window of time, which the reasoner doesn't plan in. */
export const PATHS_OF_NOW_SAID = "These paths are of what actuality holds now, and not of the window of time the page shows";

/** The label of the control that starts the path at `index`. */
export const startPathSaid = (index: number): string => `Start path ${index + 1}`;

const StateSchema = z.object({ plan: z.string(), closedBindings: z.array(z.string()).describe("The inputs of a path whose fields a reader closed") });

/** The action the page lacks to call a path's first step, or undefined where it may call the step or doesn't hold its declaration. */
function lacksToStart({ start }: TEntryPath): TAction | undefined {
	const step = findStep(start.method);
	return step === undefined || step.callable ? undefined : pageLacksFor(step);
}

/** Whether a graph draws more than its entry alone, which the column already states. */
const drawsPaths = ({ edges }: TGraph): boolean => edges.length > 0;

/** How high a graph draws, in px: its nodes in layers from left to right, each a line of text apart from the next in its layer. */
const contentHeight = (graph: TGraph): number => layeredLayout(graph, { node: (_id, label) => ({ w: label.length, h: 40 }), layerGap: 40, siblingGap: 40 }).height;

/** What the column shows: the entry its address names, and the ways to reach it. */
type TShown = { readonly entry: TEntry; readonly reach: TEntryReach };

export class ShuPathColumn extends ShuElement<typeof StateSchema> {
	static override persistFields = ["closedBindings"];

	readonly #unification = new UnificationController(this, () => undefined);

	/** What the column drew last, so a read that leaves the paths as they were leaves the graph. */
	#drawn: { readonly graph: TGraph; readonly stated: string } | undefined;

	summarizeForContext(): TLinkedData | null {
		const shown = this.#shown();
		if (shown === undefined) return null;
		const { entry, reach } = shown;
		return {
			"@id": `path:${this.state.plan}`,
			name: `${entry.name}, which is ${entry.state}: ${entry.why}`,
			states: entry.states,
			relations: entry.relations,
			paths: reach.paths.map(({ steps }) => steps.map(({ method }) => method)),
		};
	}

	static override styles = [
		shuBaseStyles,
		css`
			:host { ${unsafeCSS(SHU_PANE_HEIGHT_CSS)} }
			${unsafeCSS(SHU_GRAPH_AMONG_TEXT_CSS)}
			${unsafeCSS(STATED_ENTRY_CSS)}
			${unsafeCSS(SHU_SLOTTED_VIEW_CSS)}
			.text-part { padding: var(--shu-space-2) var(--shu-space-4); }
			h3 { margin: var(--shu-space-2) 0 var(--shu-space-1); font-size: var(--shu-font-md); }
			ul.stated { margin: 0; padding: 0; list-style: none; }
			ul.stated > li { overflow-wrap: anywhere; }
			.none, .term { color: var(--shu-fg-muted); font-size: var(--shu-font-sm); }
			:host([${unsafeCSS(FILLED)}]) > :not(.graph-part) { display: none; }
			:host([${unsafeCSS(FILLED)}]) > .graph-part { flex: 1 1 0; }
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

	/** Reads the unification and shows the entry `plan` names: a criterion's address, a goal's domain, or a record's typed CURIE. */
	open(plan: string): void {
		this.setState({ plan });
		this.#unification.open();
	}

	/** What the column shows of `plan`, or undefined where the unification isn't read or holds no entry it names. */
	#shown(): TShown | undefined {
		const entry = this.#unification.entryAt(this.state.plan);
		if (entry === undefined) return undefined;
		const goals = new Set((this.#unification.page?.goals ?? []).map(({ domain }) => domain));
		return { entry, reach: entry.reach(nodeLinks(goals, chainLinks())) };
	}

	override render(): TemplateResult {
		return loadTpl(this.#unification, html`Reading ${this.state.plan}`, () => this.#entryTpl(this.#shown()));
	}

	#entryTpl(shown: TShown | undefined): TemplateResult {
		if (shown === undefined) return html`<div class="text-part">${this.#unplannedTpl()}</div>`;
		const { address, name, state, why, derivation, about, states, relations } = shown.entry;
		const { paths } = shown.reach;
		const badge = stateBadgeTpl({ badge: { state, derivation }, concern: pageConcern("path-state", address), sentence: `${name}: ${why}`, about });
		return html`<div class="text-part">
				${this.#partTpl("verdict", html`<div>${badge} ${why}</div>`)}
				${this.#partTpl("states", ...states.map((stated) => this.#statementTpl(stated)))}
				${this.#partTpl("relations", ...relations.map((relation) => this.#relationTpl(relation)))}
			</div>
			<div class="text-part">
				${pageWindowSaid() === undefined ? nothing : scopeNoticeTpl(SCOPE_NOTICE.current, html`${PATHS_OF_NOW_SAID}: ${pageWindowSaid()?.said}.`)}
				${this.#partTpl("reach", ...(paths.length === 0 ? [] : [html`${waysToReach(paths.length)}. ${this.#startsSaid(paths, state === BADGE_STATE.proved ? RUN_AGAIN_SAID : PICK_ONE_SAID)}`]))}
			</div>
			${drawsPaths(shown.reach.graph) ? html`<div class="graph-part" data-concern=${SHU_CONCERNS["path-graph"]}><slot name=${GRAPH.slot}></slot></div>` : nothing}
			${paths.length === 0 ? nothing : html`<div class="text-part">${paths.map((path, i) => this.#cardTpl(path, i))}</div>`}`;
	}

	/** What a reader does with `paths`: `next` where the page may start one, and each action it lacks to start the others, once, with the link that requests it. */
	#startsSaid(paths: readonly TEntryPath[], next: string): TemplateResult {
		const lacked = paths.map(lacksToStart);
		const needs = [...new Set(lacked.filter((action) => action !== undefined))].map((action) => {
			const indexes = lacked.flatMap((one, index) => (one === action ? [index] : []));
			return html` ${needsSaid(indexes, paths.length)} ${requestRef(action, pageConcern("path-lacks", action))}.`;
		});
		return html`${lacked.includes(undefined) ? next : nothing}${needs}`;
	}

	/** A part of the entry under its heading: each thing it states, or that it has nothing to state, so the column of each entry holds the same parts. */
	#partTpl(part: TEntryPart, ...stated: readonly TemplateResult[]): TemplateResult {
		const { heading, none } = ENTRY_PART[part];
		const { concern, key } = pageConcern("path-part", part);
		return html`<section data-concern=${concern} data-concern-key=${key}><h3>${heading}</h3>${
			stated.length === 0 ? html`<div class="none">${none}</div>` : html`<ul class="stated">${stated.map((said) => html`<li>${said}</li>`)}</ul>`
		}</section>`;
	}

	#statementTpl(stated: TEntryStatement): TemplateResult {
		if ("to" in stated) return this.#relationTpl(stated);
		return "line" in stated ? statementTpl(stated) : describedTpl({ description: stated.text, descriptionMedia: stated.media });
	}

	/** A relation of the entry: its name, its term, and each thing it relates the entry to. */
	#relationTpl({ relation, term, to }: TEntryRelation): TemplateResult {
		const { concern, key } = pageConcern("path-relation", relation);
		const termSaid = term === undefined ? nothing : html` <span class="term">(${termRef(term)})</span>`;
		return html`<span data-concern=${concern} data-concern-key=${key}>${relation}${termSaid}: ${joined(to.map((related) => this.#relatedTpl(related)))}</span>`;
	}

	#relatedTpl(related: TRelated): TemplateResult {
		if ("entry" in related) return linkTpl(entryHref(related.entry), related.name, { concern: pageConcern("path-related", related.entry) });
		if ("record" in related) return recordRef(related.record, related.name, pageConcern("path-related", recordCriterionAddress(related.record)));
		if ("source" in related) return sourceRef(related.source, pageConcern("path-related", related.source.href), related.name);
		return "type" in related ? typeRef(related.type, pageConcern("path-related", related.name), related.name) : html`${safeHTML(factIdRef(related.fact))}`;
	}

	/** What the column states of a record it plans no path to: the steps that each produce a record of its type, where the page may call one,
	 *  or that it may call none. */
	#unplannedTpl(): TemplateResult {
		const { plan } = this.state;
		const producers = producersOf(this.#unification.page?.forward ?? [], plan, persistedTypeOf);
		const said = producers.length === 0 ? noPathSaid(plan) : html`${producedDirectlySaid(plan)} ${joined(producers.map((method) => stepRef(method)))}`;
		return html`<p data-concern=${SHU_CONCERNS["path-unplanned"]}>${said}</p>`;
	}

	/** A path: the control that starts it, or its name where the page may not call its first step, each step with what it does, and its inputs. */
	#cardTpl(path: TEntryPath, index: number): TemplateResult {
		const { start, steps, bindings } = path;
		const { plan } = this.state;
		const key = `${plan}-${index}`;
		const press = (): void => chooseStep(this, start);
		const subject =
			lacksToStart(path) !== undefined
				? pathSaid(index)
				: html`<button type="button" class="start-path" data-concern=${SHU_CONCERNS["start-path"]} data-concern-key=${key} title=${`Open ${start.method} in the actions bar`} @click=${press}>${startPathSaid(index)}</button>`;
		return statedEntryTpl({
			concern: pageConcern("path-card", key),
			subject,
			detail: html`<ol class="plan-steps">${steps.map(({ method, said }) => html`<li>${stepRef(method)}${said === undefined ? nothing : html`, ${"line" in said ? statementTpl(said) : said.text}`}</li>`)}</ol>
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
				concern: pageConcern("path-binding", key),
				onToggle: (open) => this.setState({ closedBindings: open ? closedBindings.filter((closed) => closed !== key) : [...closedBindings, key] }),
			},
		)}</div>`;
	}

	/** Titles the pane by the entry's name, and draws the paths to it in the site's graph presenter, again only where they changed. */
	protected override updated(_changed: PropertyValues): void {
		const shown = this.#unification.completed ? this.#shown() : undefined;
		if (shown === undefined) return;
		const { graph } = shown.reach;
		const stated = JSON.stringify(graph);
		if (stated === this.#drawn?.stated) return;
		this.#drawn = { graph, stated };
		this.titlePane(() => shown.entry.name);
		if (!drawsPaths(graph)) return;
		this.style.setProperty(GRAPH_CONTENT_H, String(contentHeight(graph)));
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
