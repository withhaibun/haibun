/**
 * shu-class-browser: the type pane, the view a #Type reference's column embeds. It opens on the type's declaration (its
 *  id, keys, access levels, properties and edges), and the other views are choices beside it: the type's individuals, and the schema
 *  (T-Box) as a live 3D graph for <shu-graph-scene>, the class/property vocabulary. A second, minimal host beside
 * shu-polymorphic-graph-view over the same scene:
 *
 *  - The choice of view: `declaration` = the type's declaration, the default; `individuals` = the type's records;
 *    `type only` = the focus type's OWN vocabulary (its class, properties,
 *    superclass: scopeSchemaToType); `all types` = every class and property, where the focus type stays
 *    highlighted (its own focus, independent of the app-wide selection) while the rest dims; `context` = the focus type's
 *    JSON-LD @context, dereferenced from the served context document; `step domains` = the domains the steps take and return, with
 *    what the unification's lint found, as the domain chain draws them. The schema chips (Class, Property: each toggleable)
 *    stay behind the pane's view-settings control, persisted under an independent scope. It never reads or writes the
 *    main graph's choices, over a fixed layout (force view, grouped into the Class and Property containers).
 *  - Clicking a Class node opens its type column (its CLASS view); a Property node opens the windowed instances of a type
 *    that declares it (the scene's node-open-pane output).
 *
 * The data pathway is inherited from ShuClusteredGraphView (snapshot + live SSE + selection + time cursor); the scene
 * carries the schema because getClusteredQuads includes it (withOntologySchema), pruned to the terms the data uses.
 * Light DOM: the scene resolves its A-Frame camera through document.querySelector, and its chrome positions against
 * this host.
 */
import "../../components/shu-field.js";
import { RELATION_NAME_CSS } from "../../components/declaration-styles.js";
import { ShownNameSchema } from "../../../domains/schemas.js";
import { pageConcern, SHU_CONCERNS, type TShuConcern } from "../../../domains/concern-targets.js";
import { DECLARATION_SAID, SHU_TAG, STEP_DOMAINS_SAID } from "../../../domains/elements.js";
import { defineElement } from "../../controllers/element-controller.js";
import { html, type TemplateResult } from "lit";
import { SHOW_CONTROLS_FIELD, type TLinkedData } from "../../components/shu-element.js";
import * as z from "zod";
import { ShuClusteredGraphView, clusteredGraphInitialState, clusteredGraphStateShape } from "./shu-clustered-graph-view.js";
import { jsonTpl } from "../../components/json-disclosure.js";
import { scopeSchemaToType, scopeSchemaToConnected } from "../../../derivations/ontology-projection.js";
import { contextOfType } from "../controllers/context-controller.js";
import type { TQuad } from "@haibun/core/lib/quad-types.js";
import { VIEW } from "../domains/views.js";
import { viewHeadCss, viewActions } from "./view-head.js";
import { JSON_DISCLOSURE_CSS, SHU_METADATA_CSS, SHU_PANEL_HEADING_CSS } from "../../components/styles.js";
import type { ShuGraphScene } from "./scene.js";
import type { GraphSceneModel } from "../domains/scene-model.js";
import { GRAPH_SCENE_EVENT } from "../domains/graph-types.js";
import { idOf, recordOf } from "../../controllers/record-controller.js";
import { TypeRecordsController } from "../../controllers/type-records-controller.js";
import "./shu-graph-filter.js";
import "./scene.js";
import { safeHTML, styleHtml } from "../../derivations/safe-html.js";
import { provideGraphScope, type TGraphScope } from "../controllers/graph-scope.js";
import { LoadController } from "../../controllers/load-controller.js";
import { readOutcome } from "../../controllers/read-controller.js";
import { loadTpl } from "../../components/load-renders.js";
import { emptyState } from "../../components/empty-state.js";
import { recordRef, declaredTermRef, typeRef } from "../../components/shu-ref.js";
import { LOAD_STATUS } from "../../domains/load.js";
import { catalog } from "../../controllers/catalog-controller.js";
import { typeDeclarationOf, type TTypeDeclaration } from "../derivations/type-declaration.js";
import { StepDomainsController } from "../controllers/step-domains-controller.js";
import { openGraphNode } from "../../components/graph-node-link.js";
import { stepDomainsTpl } from "../../components/step-domains.js";
import { STATED_ENTRY_CSS } from "../../components/stated-entry.js";
import { optionTpl } from "../../components/option.js";

/** The product an embedding view hands the class browser: the type it fits the schema around, where it names one. */
const FocusProductsSchema = z.looseObject({ focusType: ShownNameSchema });

const MODES = ["declaration", "individuals", "type", "connected", "all", "context", "steps"] as const;
type ViewMode = (typeof MODES)[number];

const BrowserStateSchema = z.object({
	...clusteredGraphStateShape,
	/** Which view: `declaration` = the focus type's declaration; `type` = the focus type's own schema graph; `all` = every class and property; `context` = the focus
	 *  type's JSON-LD @context (dereferenced from the served context document, the standard way a context is fetched). */
	viewMode: z.enum(MODES),
	showControls: z.boolean(),
	/** Whether the step domains show what the unification's lint found. */
	findingsOpen: z.boolean(),
});

/** The browser before a reader picks a view: the focus type's declaration. */
const BROWSER_INITIAL_STATE: z.input<typeof BrowserStateSchema> = { ...clusteredGraphInitialState, viewMode: "declaration", showControls: false, findingsOpen: true };
const MODE_LABELS: Record<ViewMode, string> = {
	declaration: DECLARATION_SAID,
	individuals: "individuals",
	type: "type only",
	connected: "connected",
	all: "all types",
	context: "vocabulary",
	steps: STEP_DOMAINS_SAID,
};
/** The views the browser's scene isn't mounted for: those that state text, and the step domains, whose chain the site's graph presenter draws. */
const SCENELESS_MODES: readonly ViewMode[] = ["declaration", "individuals", "context", "steps"];
type VertexData = Record<string, unknown>;

/** What a view of one type states where the browser was opened without one. */
export const NO_TYPE_CHOSEN_SAID = "No type is chosen.";
/** An empty state that offers each type the catalog declares, for the reader to choose. */
const typeChoiceTpl = (message: string): TemplateResult =>
	html`<div class="declaration-view">${emptyState({ message, next: html`The types the catalog declares: ${catalog().labels.map((type) => html`${typeRef(type)} `)}` })}</div>`;

/** The browser's fixed layout: the schema is a small, timeless graph: one force layout, grouped by @type so the
 *  vocabulary reads as its two containers. It doesn't persist layout choices; the only persisted state is the chip scope. */
const BROWSER_CONFIG = {
	viewType: VIEW.force,
	flatten: false,
	grouped: true,
	groupBy: "type",
	zBasis: "valid",
	labelAsZ: false,
	nodeLabels: true,
	edgeLabels: true,
	monochrome: false,
} as const;

const FILTER_SCOPE = "class-browser";
/** The class browser's graph scope: its own filter store and its own snapshot. */
const BROWSER_SCOPE: TGraphScope = { persist: FILTER_SCOPE, snapshot: FILTER_SCOPE };

// Composed statically and rendered through styleHtml: lit leaves bindings inside a <style> element uninterpolated,
// so the shared view-head rules cannot be interpolated in the template itself.
const BROWSER_CSS = `
	shu-class-browser { display: block; height: 100%; background: var(--shu-bg); }
	${viewHeadCss("shu-class-browser")}
	shu-class-browser shu-graph-filter { flex: 0 0 auto; }
	shu-class-browser .context-view { flex: 1 1 auto; min-height: 0; margin: 0; overflow: auto; padding: var(--shu-space-4); font-size: var(--shu-font-sm); color: var(--shu-fg); background: var(--shu-bg); }
	shu-class-browser .declaration-view { flex: 1 1 auto; min-height: 0; overflow: auto; padding: var(--shu-space-3) var(--shu-space-4); display: flex; flex-direction: column; gap: var(--shu-space-3); font-family: var(--shu-font-reading); color: var(--shu-fg); }
	shu-class-browser .declaration-view h3 { ${SHU_PANEL_HEADING_CSS} }
	shu-class-browser .declaration-view p { margin: 0; max-width: var(--shu-reading-w); }
	shu-class-browser .declaration-view dl { display: grid; grid-template-columns: max-content 1fr; gap: var(--shu-space-1) var(--shu-space-4); margin: 0; }
	${RELATION_NAME_CSS}
	shu-class-browser .declaration-view dd { margin: 0; overflow-wrap: anywhere; font-family: var(--shu-font-family); font-size: var(--shu-font-sm); }
	shu-class-browser .declaration-view table { border-collapse: collapse; font-size: var(--shu-font-sm); }
	shu-class-browser .declaration-view th { ${SHU_METADATA_CSS} text-align: left; font-weight: normal; }
	shu-class-browser .declaration-view :is(th, td) { padding: var(--shu-space-1) var(--shu-space-3) var(--shu-space-1) 0; vertical-align: baseline; }
	shu-class-browser .declaration-view td.code { font-family: var(--shu-font-family); }
	shu-class-browser .declaration-view a { color: var(--shu-link); text-decoration: none; }
	shu-class-browser .declaration-view a:hover { text-decoration: underline; }
	shu-class-browser .step-domains { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; }
	shu-class-browser .step-domains .findings { flex: none; max-height: 40%; overflow: auto; padding: 0 var(--shu-space-3); }
	shu-class-browser .step-domains .chain-graph { flex: 1; min-height: 0; overflow: hidden; }
	shu-class-browser .step-domains .chain-graph > [data-external] { display: block; height: 100%; }
	${STATED_ENTRY_CSS}
	shu-class-browser .individuals-view { flex: 1 1 auto; min-height: 0; overflow: auto; padding: var(--shu-space-3) var(--shu-space-4); }
	shu-class-browser .individuals-view ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--shu-space-1); }
	shu-class-browser .individuals-view .empty { ${SHU_METADATA_CSS} }
	shu-class-browser .hidden { display: none; }
	${JSON_DISCLOSURE_CSS}
`;

/** The markup of a type's declaration. */
const declarationTpl = ({
	idField,
	identity,
	accessLevels,
	properties,
	edges,
}: TTypeDeclaration): TemplateResult => html`<div class="declaration-view" data-concern=${SHU_CONCERNS["class-browser-declaration"]}>
	<dl>
		<dt class="relation-cell"><span>id</span></dt><dd>${idField}</dd>
		<dt class="relation-cell"><span>identified by</span></dt><dd>${identity}</dd>
		<dt class="relation-cell"><span>access levels</span></dt><dd>${accessLevels.join(", ")}</dd>
	</dl>
	<h3>Properties (${properties.length})</h3>
	<table><thead><tr><th>field</th><th>term</th><th>relation</th></tr></thead>
		<tbody>${properties.map(({ field, term, rel }) => html`<tr><td class="relation-cell"><span>${field}</span></td><td class="code">${declaredTermRef(term, pageConcern("class-browser-term", field))}</td><td>${rel}</td></tr>`)}</tbody></table>
	<h3>Edges (${edges.length})</h3>
	<table><thead><tr><th>field</th><th>term</th><th>relation</th><th>points at</th></tr></thead>
		<tbody>${edges.map(({ field, term, rel, targets }) => html`<tr><td class="relation-cell"><span>${field}</span></td><td class="code">${declaredTermRef(term, pageConcern("class-browser-term", field))}</td><td>${rel}</td><td>${targets.map((target) => html`${typeRef(target, pageConcern("class-browser-edge-target", target))} `)}</td></tr>`)}</tbody></table>
</div>`;

class ShuClassBrowser extends ShuClusteredGraphView<typeof BrowserStateSchema> {
	static attributeFields = SHOW_CONTROLS_FIELD;
	/** The chosen view mode persists across reloads, like every persisted view option. */
	static persistFields = ["viewMode", "showControls", "findingsOpen"] as const;

	/** The schema as the scene states it, in the order a reader is reading it. A copy keeps every statement. */
	summarizeForContext(): TLinkedData | null {
		return this.scene?.summarizeForContext() ?? null;
	}

	/** The focus type's JSON-LD @context, read from the served context document for the context view. */
	readonly #context = new LoadController<unknown>(this, () => readOutcome(() => contextOfType(this.#chosenType)));

	/** The focus type's individuals for the individuals view: the same bounded slice the type column lists. */
	readonly #individuals = new TypeRecordsController(this, () => [this.#chosenType], "the class browser's individuals");
	/** The type the read of each view of one type was last started for, by the view's mode. */
	readonly #readFor = new Map<ViewMode, string>();
	/** Each view of one type, by its mode. */
	readonly #typeViews: Partial<Record<ViewMode, (type: string) => TemplateResult>> = {
		declaration: (type) => this.renderDeclaration(type),
		individuals: (type) => this.renderIndividuals(type),
		context: () => html`<div class="context-view" data-concern=${SHU_CONCERNS["class-browser-context"]}>${loadTpl(this.#context, html`Reading the context`, jsonTpl)}</div>`,
	};
	/** The step domains: the unification's lint findings and the domain chain, read while the browser shows them. */
	readonly #steps = new StepDomainsController(
		this,
		() => this.state.viewMode === "steps",
		(node) => openGraphNode(this, node),
	);

	/** The scene is only in the DOM on a graph tab; this tracks the mounted element so each fresh mount is configured once. */
	private configuredSceneEl: ShuGraphScene | null = null;

	/** The focus type last applied to the scene, re-scope when it changes (focus arrives after the scene first mounts). */
	private configuredFocus: string | undefined;

	/** The type this embed was opened for: the single-schema scope and the camera fit centre. Undefined where it was opened for none. */
	private focusType: string | undefined;

	/** The type this embed was opened for, for a read of one type, which starts only where there is one. */
	get #chosenType(): string {
		if (this.focusType === undefined) throw new Error(NO_TYPE_CHOSEN_SAID);
		return this.focusType;
	}

	constructor() {
		super(BrowserStateSchema, BROWSER_INITIAL_STATE);
		provideGraphScope(this, BROWSER_SCOPE);
	}

	/** The browser's scope: its chip choices persist under their own store, never the main graph's, and its snapshot is its own, so
	 *  the browser's fetches and chip choices never replace the main graph's data, and the main view's refetches never replace the
	 *  schema shown here. Live observations still extend both. Its filter reads it from the browser, which provides it. */
	protected override graphScope(): TGraphScope {
		return BROWSER_SCOPE;
	}
	/** The schema and the evidence it is pruned against have no time, so the browser reads the records of every time. */
	protected override get takesWindow(): boolean {
		return false;
	}

	/** Always fetch the full set (the schema is small): visibility is client-side, and a full request keeps the served
	 *  schema pruned against complete evidence. */
	protected override get narrowsRefetchToVisible(): boolean {
		return false;
	}

	/** Embedded mount (shu-product-view hands the product here): fit the schema around the focus type's Class node, or, for
	 *  the ontology a read returns, which doesn't name a focus type, around the whole schema. The scene stages it: it emits
	 *  graph-scope-revealed once it holds the clusters (showing only the schema chips), then fits. */
	openProducts(products: Record<string, unknown>): void {
		const { focusType } = this.productsAs(FocusProductsSchema, products);
		if (focusType !== undefined) this.focusType = focusType;
		void this.scopeWhenReady();
	}

	/** Callable at any time relative to this element's own lifecycle: a caller that mounts and opens in the same task
	 *  arrives before the first render, so this waits for updateComplete. The scene (a graph tab) configures itself on
	 *  mount via updated(); a context or individuals tab loads its own content. */
	private async scopeWhenReady(): Promise<void> {
		this.requestUpdate();
		await this.updateComplete;
		this.readWhatShows(this.state.viewMode);
	}

	private setMode(mode: ViewMode): void {
		if (mode === this.state.viewMode) return;
		this.setState({ viewMode: mode });
		this.readWhatShows(mode);
		if (!SCENELESS_MODES.includes(mode)) this.pushSceneModel(); // type/all change the scene's scope
	}

	/** Reads what the view `mode` shows: the step domains, or the chosen type's context or individuals where they weren't read for it or their
	 *  read failed. A browser without a type reads nothing of one. */
	private readWhatShows(mode: ViewMode): void {
		if (mode === "steps") this.#steps.load();
		const read = mode === "context" ? this.#context : mode === "individuals" ? this.#individuals.read : undefined;
		if (read === undefined || this.focusType === undefined || (this.#readFor.get(mode) === this.focusType && read.state.status !== LOAD_STATUS.FAILED)) return;
		this.#readFor.set(mode, this.focusType);
		void read.run();
	}

	override render(): TemplateResult {
		const mode = this.state.viewMode;
		const graphHidden = SCENELESS_MODES.includes(mode);
		const typeView = this.#typeViews[mode];
		return html`
			${safeHTML(styleHtml(BROWSER_CSS))}
			<div class="view-root">
			<div class="view-head">
				<div class="view-controls">
					<shu-field label="show"><select data-concern=${SHU_CONCERNS["class-browser-mode"]} @change=${(e: Event) => this.setMode((e.target as HTMLSelectElement).value as ViewMode)}>
							${MODES.map((m) => optionTpl(m, mode, MODE_LABELS[m]))}
						</select></shu-field>
					${
						// The browser's layout is fixed (BROWSER_CONFIG), so it doesn't have options to settle behind the ⚙, only the
						// two actions every graph host offers, and only while a graph is on screen.
						graphHidden
							? html``
							: viewActions({
									fitConcern: pageConcern("class-browser-fit"),
									onFit: () => this.scene?.fitGraph(),
									rotate: { xyConcern: pageConcern("class-browser-rotate-xy"), zConcern: pageConcern("class-browser-rotate-z"), onRotate: (aim) => this.scene?.rotateTo(aim) },
								})
					}
				</div>
			</div>
			<shu-graph-filter class=${graphHidden ? "hidden" : ""} ?data-show-controls=${this.showControls} data-schema-only></shu-graph-filter>
			<!-- The scene is mounted only on a graph tab (not CSS-hidden) so its render loop never runs on a text tab. -->
			${graphHidden ? "" : this.readStatesTpl()}
			${!graphHidden ? this.sceneTpl() : ""}
			${typeView === undefined ? "" : this.focusType === undefined ? typeChoiceTpl(NO_TYPE_CHOSEN_SAID) : typeView(this.focusType)}
			${mode === "steps" ? stepDomainsTpl(this.#steps, { open: this.state.findingsOpen, toggle: (opened) => this.setState({ findingsOpen: opened }) }) : ""}
			</div>
		`;
	}

	/** The type's declaration, read from the catalog the page holds: what the type is, how its records are named and shared, and the
	 *  properties and edges each record states, with each edge's target types as links. A type the catalog doesn't declare lists the types
	 *  it does. */
	private renderDeclaration(type: string): TemplateResult {
		const concern = catalog().type(type)?.declared;
		return concern === undefined ? typeChoiceTpl(`The catalog doesn't declare the type ${type}.`) : declarationTpl(typeDeclarationOf(concern));
	}

	// U-DECISION: the individuals read states what it reads while it reads, a refusal with the control that reads again where it was
	// refused, and an empty type through the one empty-state pathway, with the type's own view as its next operation, so a failed read
	// never reads as an empty list.
	private renderIndividuals(type: string): TemplateResult {
		const listTpl = (list: VertexData[]): TemplateResult => html`<div data-concern=${SHU_CONCERNS["class-browser-individuals"]}>
				${
					list.length
						? html`<ul>${list.map((v) => html`<li>${recordRef({ persistedAs: type, id: idOf(v) }, recordOf(v).titled(), pageConcern("class-browser-individual", idOf(v)))}</li>`)}</ul>`
						: emptyState({ message: "The store has no individual of this type.", next: html`The type's declaration: ${typeRef(type)}.` })
				}
			</div>`;
		return html`<div class="individuals-view">${loadTpl(this.#individuals.read, html`Reading the ${type} records`, ({ records }) => listTpl(records.map(({ row }) => row)))}</div>`;
	}

	/** The scene is only in the DOM on a graph tab; configure it on each mount. */
	protected updated(): void {
		const scene = this.scene;
		if (!scene) {
			this.configuredSceneEl = null;
			return;
		}
		const freshMount = scene !== this.configuredSceneEl;
		if (freshMount) {
			this.configuredSceneEl = scene;
			scene.setConfig(BROWSER_CONFIG);
		}
		// Re-scope on a fresh mount OR when the focus type arrives after the scene (openProducts runs after first render).
		if (freshMount || this.focusType !== this.configuredFocus) {
			this.configuredFocus = this.focusType;
			scene.scopeToType(this.focusType);
			if (this.focusType !== undefined) scene.setSelectedSubject(this.focusType);
			this.pushSceneModel();
		}
	}

	/** The browser's own root, which its feature waits on before driving it. */
	protected override get rootConcern(): TShuConcern {
		return SHU_CONCERNS["class-browser-root"];
	}

	protected override onGraphConnected(): void {
		super.onGraphConnected();
		// The scene stages the schema: it reports which types it revealed, and the filter's chips report that set.
		this.autoListen(this, GRAPH_SCENE_EVENT.SCOPE_REVEALED, ((e: CustomEvent<{ types: string[] }>) => {
			this.filterEl?.setVisibleTypes(e.detail.types);
		}) as EventListener);
	}

	/** The browser's data slice: the full vocabulary, or, in single-type scope, the focus type's own schema. */
	private scopedQuads(quads: TQuad[]): TQuad[] {
		if (this.state.viewMode === "all" || this.focusType === undefined) return quads;
		if (this.state.viewMode === "connected") return scopeSchemaToConnected(quads, this.focusType);
		return scopeSchemaToType(quads, this.focusType);
	}

	protected override buildSceneModel(): GraphSceneModel {
		return {
			quads: this.scopedQuads(this.cgState.quads),
			visibleQuads: this.scopedQuads(this.visibleQuads),
			clusters: this.cgState.clusters,
			knownClusters: this.knownClusters,
			hiddenPredicates: this.cgState.hiddenPredicates,
			hiddenGraphs: this.cgState.hiddenGraphs,
			site: this.cgState.site,
			perTypeLimit: this.cgState.perTypeLimit,
			timeCursor: this.timeline.cursor,
			window: undefined,
			// The class browser draws the schema's types, not task records, so it reads no task states and has no reference to a record the store doesn't hold.
			taskStates: new Map(),
			references: [],
			about: undefined,
			edgeNotes: new Map(),
			nodeNotes: new Map(),
		};
	}

	/** Each type view highlights ITS OWN focus type: its Class, with its properties and superclass lit through the focus
	 *  policy, pinned so a selection made elsewhere cannot move it. Only a scope without a focus follows the shared selection. */
	protected override onGraphSelection(subject: string | null): void {
		this.scene?.setSelectedSubject(this.focusType ?? subject);
	}
}

defineElement(SHU_TAG.CLASS_BROWSER, ShuClassBrowser);
