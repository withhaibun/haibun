/**
 * shu-polymorphic-settings: the controls of ONE settings group (`group`: layout or scenes), rendered inside the
 * head's open settings row. The head's group icons select which group is open; this element renders that group's
 * controls. The surface is a property of the polymorphic view component, not of one embedding: every instance gets the same
 * options in the same place because they come from the same element.
 *
 * It does NOT own state. The host owns the options (a Zod schema + setState + persistFields) and pushes them to the scene;
 * this element renders what it is given and reports the reader's intent back through `onChange`. Data it needs to render
 * an option (the group-by axes) arrives as a property: a component never reaches the RPC for it.
 *
 * `fit` and `copy graph` are NOT here: they are actions, not options, and stay directly reachable on the view head.
 * The orientation group holds only actions (the two head-on aims), so the host renders it directly.
 */
import { SHU_CONCERNS, SHU_TARGETS } from "../../../domains/concern-targets.js";
import { SHU_TAG } from "../../../domains/elements.js";
import { defineElement } from "../../controllers/element-controller.js";
import { html, type TemplateResult } from "lit";
import * as z from "zod";
import { ShuElement, type TLinkedData, EmptyStateSchema } from "../../components/shu-element.js";
import { BORDER_CHOICES, BORDER_LABELS, type TBorderChoice } from "../domains/borders.js";
import {
	DRAG_SCOPE_LABELS,
	DRAG_SCOPES,
	EDGE_STYLE_LABELS,
	EDGE_STYLES,
	LAYERED_PLACEMENT_LABELS,
	LAYERED_PLACEMENTS,
	LAYOUT_SPACING_LABELS,
	LAYOUT_SPACINGS,
	RADIAL_COMPACTION_LABELS,
	RADIAL_COMPACTIONS,
	TREE_DIRECTION_LABELS,
	TREE_DIRECTIONS,
	type TDragScope,
	type TEdgeStyle,
	type TLayeredPlacement,
	type TLayoutSpacing,
	type TRadialCompaction,
	type TTreeDirection,
} from "../domains/layout-options.js";
import { MAP_PROJECTIONS, PROJECTION_LABELS, type TMapProjection } from "../domains/projections.js";
import { VIEW_LABELS, type ViewType } from "../domains/views.js";
import type { GraphSceneConfig } from "../domains/scene-model.js";
import type { TViewForces } from "../domains/scene-mode.js";
import { BUILT_IN_AXES } from "../derivations/grouping.js";
import { offeredScenes } from "../controllers/scenes-controller.js";
import type { TScene } from "../derivations/scenes.js";
import { predicateTerm } from "../../../domains/filter-terms.js";
import { catalog } from "../../controllers/catalog-controller.js";
import "../../components/shu-field.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { optionTpl } from "../../components/option.js";
import { stepControl } from "../../components/step-control.js";
import { OfferedSteps } from "../../controllers/pane-access-controller.js";
import { CREATES_A_RECORD } from "../../domains/entity.js";
import { SHU_SYMBOLS } from "../../../domains/symbols.js";

/** What a reader reads of each measure that places a record in depth. */
const DEPTH_LABELS: Record<GraphSceneConfig["zBasis"], string> = { valid: "valid time", indexed: "indexed time", connections: "# connections" };

/** Reported when a control changes: the one option the reader touched, for the host to merge into its own state. */
export type TPolymorphicOptionChange = Partial<GraphSceneConfig>;

class ShuPolymorphicSettings extends ShuElement<z.ZodObject> {
	/** A control doesn't contribute to a conversation's context, since it isn't a view of data. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	/** Reactive, so the host re-rendering with new options re-renders these controls: a plain field would leave the
	 *  first render standing (a lane view's group/group-by would keep showing). Never attributes: they are objects and a
	 *  callback, handed down by property binding. */
	static properties = {
		group: { attribute: false },
		options: { attribute: false },
		choices: { attribute: false },
		groupByAxes: { attribute: false },
		forces: { attribute: false },
		offersGrouping: { attribute: false },
		offersBorders: { attribute: false },
		offersProjection: { attribute: false },
		offersEdgeStyle: { attribute: false },
		offersSpacing: { attribute: false },
		offersDragScope: { attribute: false },
		offersLayeredPlacement: { attribute: false },
		offersTreeDirection: { attribute: false },
		offersRadialCompaction: { attribute: false },
		saved: { attribute: false },
		activeScene: { attribute: false },
		onChange: { attribute: false },
		onApplyScene: { attribute: false },
		onSaveScene: { attribute: false },
	};

	// `declare`, never a class field: a field would define an own property that shadows lit's reactive accessor, so the
	// host handing down new options would never re-render these controls (lit.dev/msg/class-field-shadowing).
	/** Which settings group this instance renders. */
	declare group: "layout" | "scenes";
	/** The host's current options, rendered, never stored. Set by the host that owns them. */
	declare options: GraphSceneConfig;
	/** What the graph can draw, which the view control offers: a host's own graph draws its records alone. */
	declare choices: readonly ViewType[];
	/** The axes the scene derives from its data, handed down by the host. */
	declare groupByAxes: string[];
	/** What the active view FORCES: an option it settles is not offered here, since a control that cannot act is a
	 *  control that lies. A lane view forces grouping, flatten and label-as-depth, so its rows carry only what applies. */
	declare forces: TViewForces;
	/** Whether the active view groups by the reader's choice. */
	declare offersGrouping: boolean;
	/** Whether the active view draws borders. */
	declare offersBorders: boolean;
	/** Whether the active view draws a flat map. */
	declare offersProjection: boolean;
	/** Whether the active view honours edge style choices. */
	declare offersEdgeStyle: boolean;
	/** Whether the active view honours layout spacing choices. */
	declare offersSpacing: boolean;
	/** Whether the active view honours drag-scope choices. */
	declare offersDragScope: boolean;
	/** Whether the active view honours layered node placement choices. */
	declare offersLayeredPlacement: boolean;
	/** Whether the active view honours tree flow direction choices. */
	declare offersTreeDirection: boolean;
	/** Whether the active view honours radial ring compaction choices. */
	declare offersRadialCompaction: boolean;
	/** Reports the reader's intent. The host defines what it means. */
	declare onChange: (change: TPolymorphicOptionChange) => void;
	/** The scenes saved here, for a reader to return to one. Undefined before the host reads them and where the read is refused. */
	declare saved: readonly TScene[] | undefined;
	/** The scene currently applied to the view, or empty when modified away from any scene. */
	declare activeScene: string;
	/** Reports that the reader picked a saved scene, to return the view to it. */
	declare onApplyScene: (name: string) => void;
	/** Reports that the reader named this view and saved it. */
	declare onSaveScene: (name: string) => void;

	readonly #offered = new OfferedSteps(this, () => this.pane);

	constructor() {
		super(EmptyStateSchema);
		this.group = "layout";
		this.choices = [];
		this.groupByAxes = ["type", "role"];
		this.forces = {};
		this.offersGrouping = true;
		this.offersBorders = false;
		this.offersProjection = false;
		this.offersEdgeStyle = true;
		this.offersSpacing = true;
		this.offersDragScope = true;
		this.offersLayeredPlacement = false;
		this.offersTreeDirection = false;
		this.offersRadialCompaction = false;
		this.activeScene = "";
		this.onChange = () => {
			throw new Error("<shu-polymorphic-settings> has no onChange handler. Its host must set .onChange.");
		};
		this.onApplyScene = () => {
			throw new Error("<shu-polymorphic-settings> has no onApplyScene handler. Its host must set .onApplyScene.");
		};
		this.onSaveScene = () => {
			throw new Error("<shu-polymorphic-settings> has no onSaveScene handler. Its host must set .onSaveScene.");
		};
	}

	/** Light DOM, as the host: the settings are slotted into the host's filter, and a shadow root would break the slot. */
	createRenderRoot(): HTMLElement {
		return this;
	}

	override render(): TemplateResult {
		// One group holds how the graph is laid out: what it reads as and how it gathers, what places its depth, and its labels.
		if (this.group === "layout") return html`${this.renderLayout()}${this.renderDepth()}${this.renderLabels()}`;
		return this.renderScenes();
	}

	/** ∠ layout: what the graph reads as, and how it gathers. Its depth controls follow, and the head-on aims come from
	 *  the host, so the row reads as one choice about how the graph stands. */
	private renderLayout(): TemplateResult {
		if (this.choices.length === 0) throw new Error("<shu-polymorphic-settings> has no views to offer. Its host must set .choices to the views its graph can show.");
		const o = this.options;
		return html`
			<shu-field label="view">
				<select data-concern=${SHU_CONCERNS["polymorphic-view-type"]} @change=${(e: Event) => this.onChange({ viewType: (e.target as HTMLSelectElement).value as ViewType })}>
					${this.choices.map((v) => optionTpl(v, o.viewType, VIEW_LABELS[v]))}
				</select>
			</shu-field>
			${
				this.offersBorders
					? html`<shu-field label="borders">
							<select data-concern=${SHU_CONCERNS["polymorphic-borders"]} @change=${(e: Event) => this.onChange({ borders: (e.target as HTMLSelectElement).value as TBorderChoice })}>
								${BORDER_CHOICES.map((choice) => optionTpl(choice, o.borders, BORDER_LABELS[choice]))}
							</select>
						</shu-field>`
					: html``
			}
			${
				this.offersProjection
					? html`<shu-field label="projection">
							<select data-concern=${SHU_CONCERNS["polymorphic-projection"]} @change=${(e: Event) => this.onChange({ projection: (e.target as HTMLSelectElement).value as TMapProjection })}>
								${MAP_PROJECTIONS.map((projection) => optionTpl(projection, o.projection, PROJECTION_LABELS[projection]))}
							</select>
						</shu-field>`
					: html``
			}
			${
				this.offersLayeredPlacement
					? html`<shu-field label="placement">
							<select data-concern=${SHU_CONCERNS["polymorphic-layered-placement"]} @change=${(e: Event) => this.onChange({ layeredPlacement: (e.target as HTMLSelectElement).value as TLayeredPlacement })}>
								${LAYERED_PLACEMENTS.map((choice) => optionTpl(choice, o.layeredPlacement, LAYERED_PLACEMENT_LABELS[choice]))}
							</select>
						</shu-field>`
					: html``
			}
			${
				this.offersTreeDirection
					? html`<shu-field label="direction">
							<select data-concern=${SHU_CONCERNS["polymorphic-tree-direction"]} @change=${(e: Event) => this.onChange({ treeDirection: (e.target as HTMLSelectElement).value as TTreeDirection })}>
								${TREE_DIRECTIONS.map((choice) => optionTpl(choice, o.treeDirection, TREE_DIRECTION_LABELS[choice]))}
							</select>
						</shu-field>`
					: html``
			}
			${
				this.offersRadialCompaction
					? html`<shu-field label="compaction">
							<select data-concern=${SHU_CONCERNS["polymorphic-radial-compaction"]} @change=${(e: Event) => this.onChange({ radialCompaction: (e.target as HTMLSelectElement).value as TRadialCompaction })}>
								${RADIAL_COMPACTIONS.map((choice) => optionTpl(choice, o.radialCompaction, RADIAL_COMPACTION_LABELS[choice]))}
							</select>
						</shu-field>`
					: html``
			}
			${
				!this.offersGrouping
					? html``
					: html`<shu-field label=${`${SHU_SYMBOLS.group.glyph} group`} trailing>
							<input type="checkbox" data-concern=${SHU_CONCERNS["polymorphic-grouped"]} .checked=${o.grouped} @change=${(e: Event) => this.onChange({ grouped: (e.target as HTMLInputElement).checked })}>
						</shu-field>
						<shu-field label="by">
							<select data-concern=${SHU_CONCERNS["polymorphic-group-by"]} @change=${(e: Event) => this.onChange({ groupBy: (e.target as HTMLSelectElement).value })}>
								${this.groupByAxes.map((axis) => this.renderAxis(axis))}
							</select>
						</shu-field>`
			}
			${
				this.offersEdgeStyle
					? html`<shu-field label="edges">
							<select data-concern=${SHU_CONCERNS["polymorphic-edge-style"]} @change=${(e: Event) => this.onChange({ edgeStyle: (e.target as HTMLSelectElement).value as TEdgeStyle })}>
								${EDGE_STYLES.map((choice) => optionTpl(choice, o.edgeStyle, EDGE_STYLE_LABELS[choice]))}
							</select>
						</shu-field>`
					: html``
			}
			${
				this.offersSpacing
					? html`<shu-field label="spacing">
							<select data-concern=${SHU_CONCERNS["polymorphic-spacing"]} @change=${(e: Event) => this.onChange({ spacing: (e.target as HTMLSelectElement).value as TLayoutSpacing })}>
								${LAYOUT_SPACINGS.map((choice) => optionTpl(choice, o.spacing, LAYOUT_SPACING_LABELS[choice]))}
							</select>
						</shu-field>`
					: html``
			}
			${
				this.offersDragScope
					? html`<shu-field label="drag">
							<select data-concern=${SHU_CONCERNS["polymorphic-drag-scope"]} @change=${(e: Event) => this.onChange({ dragScope: (e.target as HTMLSelectElement).value as TDragScope })}>
								${DRAG_SCOPES.map((choice) => optionTpl(choice, o.dragScope, DRAG_SCOPE_LABELS[choice]))}
							</select>
						</shu-field>`
					: html``
			}
		`;
	}

	/** ⧗ depth: everything about the z axis, whether it exists (flatten), what places it, whether chips are labelled by it. */
	private renderDepth(): TemplateResult {
		const o = this.options;
		return html`
			${
				this.offers("flatten")
					? html`<shu-field label="flatten" trailing>
						<input type="checkbox" data-concern=${SHU_CONCERNS["polymorphic-flatten"]} .checked=${o.flatten} @change=${(e: Event) => this.onChange({ flatten: (e.target as HTMLInputElement).checked })}>
					</shu-field>`
					: ""
			}
			<shu-field label="depth by">
				<select data-concern=${SHU_CONCERNS["polymorphic-z-time"]} @change=${(e: Event) => this.onChange({ zBasis: (e.target as HTMLSelectElement).value as GraphSceneConfig["zBasis"] })}>
					${Object.entries(DEPTH_LABELS).map(([basis, label]) => optionTpl(basis, o.zBasis, label))}
				</select>
			</shu-field>
			${
				this.offers("labelAsZ")
					? html`<shu-field label="label as depth" trailing>
						<input type="checkbox" data-concern=${SHU_CONCERNS["polymorphic-label-z"]} .checked=${o.labelAsZ} @change=${(e: Event) => this.onChange({ labelAsZ: (e.target as HTMLInputElement).checked })}>
					</shu-field>`
					: ""
			}
		`;
	}

	/** Returns the option of one grouping axis, an edge by its standard term and that term's IRI. */
	private renderAxis(axis: string): TemplateResult {
		const { label, iri } = BUILT_IN_AXES.includes(axis) ? { label: axis, iri: undefined } : predicateTerm(axis, (predicate) => catalog().predicateIri(predicate));
		return optionTpl(axis, this.options.groupBy, label, iri);
	}

	/** Whether the active view leaves this option to the reader. A view that forces a value offers no control of it. */
	private offers(option: keyof TViewForces): boolean {
		return this.forces[option] === undefined;
	}

	/** Labels: whether node chips and edge predicates show text on the canvas, and whether the graph is drawn in monochrome so they read. */
	private renderLabels(): TemplateResult {
		const o = this.options;
		return html`
			<shu-field label="node labels" trailing>
				<input type="checkbox" data-concern=${SHU_CONCERNS["polymorphic-node-labels"]} .checked=${o.nodeLabels} @change=${(e: Event) => this.onChange({ nodeLabels: (e.target as HTMLInputElement).checked })}>
			</shu-field>
			<shu-field label="edge labels" trailing>
				<input type="checkbox" data-concern=${SHU_CONCERNS["polymorphic-edge-labels"]} .checked=${o.edgeLabels} @change=${(e: Event) => this.onChange({ edgeLabels: (e.target as HTMLInputElement).checked })}>
			</shu-field>
			<shu-field label="monochrome" trailing>
				<input type="checkbox" data-concern=${SHU_CONCERNS["polymorphic-monochrome"]} .checked=${o.monochrome} @change=${(e: Event) => this.onChange({ monochrome: (e.target as HTMLInputElement).checked })}>
			</shu-field>
		`;
	}

	/** ☆ scenes: return to a saved way of looking, or name and save this one. */
	private renderScenes(): TemplateResult {
		return html`
			<shu-field label="go to">
				<select data-concern=${SHU_CONCERNS["polymorphic-scene-picker"]} @change=${(e: Event) => this.onApplyScene((e.target as HTMLSelectElement).value)}>
					${optionTpl("", this.activeScene, "scene")}
					${offeredScenes(this.saved ?? []).map(({ id }) => optionTpl(id, this.activeScene))}
				</select>
			</shu-field>
			<form><shu-field label="save as">
				<input type="text" data-concern=${SHU_CONCERNS["polymorphic-scene-name"]}>
				<button type="submit" data-concern=${SHU_CONCERNS["polymorphic-scene-save"]} ${stepControl(this.#offered.named(CREATES_A_RECORD), { title: "Save this view as a scene under the name" }, () => this.saveNamed())}>save</button>
			</shu-field></form>
		`;
	}

	/** Save this view under the name the reader typed. A reader couldn't return to an unnamed scene, so it isn't saved. */
	private saveNamed(): void {
		const input = this.querySelector<HTMLInputElement>(targetSelector(SHU_TARGETS["polymorphic-scene-name"]));
		const name = input?.value.trim();
		if (!name) return;
		this.onSaveScene(name);
	}
}

defineElement(SHU_TAG.POLYMORPHIC_SETTINGS, ShuPolymorphicSettings);
