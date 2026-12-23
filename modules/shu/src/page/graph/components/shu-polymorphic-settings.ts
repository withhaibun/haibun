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
import type { TPageRefusal } from "../../domains/refusal.js";
import "../../components/shu-refusal.js";
import { SHU_CONCERNS, SHU_TARGETS } from "../../../domains/concern-targets.js";
import { GROUP_MARK, SHU_TAG } from "../../../domains/elements.js";
import { defineElement } from "../../controllers/element-controller.js";
import { html, nothing, type TemplateResult } from "lit";
import * as z from "zod";
import { ShuElement, type TLinkedData, EmptyStateSchema } from "../../components/shu-element.js";
// The view catalog itself, never the render-type module that re-exports it: that pulls the whole 3D layout chain in
// behind a name this element only reads.
import { VIEW_LABELS, type ViewType } from "../domains/views.js";
import type { GraphSceneConfig } from "../domains/scene-model.js";
import type { TViewForces } from "./render-type.js";
import { BUILT_IN_AXES } from "../derivations/grouping.js";
import { predicateTerm } from "../../../domains/filter-terms.js";
import { predicateIri } from "../../controllers/catalog-controller.js";
import "@haibun/shu/page/components/shu-field.js";
import "../../components/shu-field.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { isEntered } from "../../domains/keys.js";

/** The options a reader sets: the scene's own config, with what the graph draws in place of the scene's view type. */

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
		scenes: { attribute: false },
		activeScene: { attribute: false },
		sceneError: { attribute: false },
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
	/** Reports the reader's intent. The host defines what it means. */
	declare onChange: (change: TPolymorphicOptionChange) => void;
	/** The scenes saved here, for a reader to return to one. Handed down; a component never reaches the RPC itself. */
	declare scenes: string[];
	/** The scene currently applied to the view, or empty when modified away from any scene. */
	declare activeScene: string;
	/** What went wrong with the last scene requested, shown beside the controls. Null when the last one succeeded. */
	declare sceneError: TPageRefusal | null;
	/** Reports that the reader picked a saved scene, to return the view to it. */
	declare onApplyScene: (name: string) => void;
	/** Reports that the reader named this view and saved it. */
	declare onSaveScene: (name: string) => void;

	constructor() {
		super(EmptyStateSchema);
		this.group = "layout";
		this.choices = [];
		this.groupByAxes = ["type", "role"];
		this.forces = {};
		this.offersGrouping = true;
		this.scenes = [];
		this.activeScene = "";
		this.sceneError = null;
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
				<select data-concern=${SHU_CONCERNS["polymorphic-view-type"]} .value=${o.viewType} @change=${(e: Event) => this.onChange({ viewType: (e.target as HTMLSelectElement).value as ViewType })}>
					${this.choices.map((v) => html`<option value=${v} ?selected=${o.viewType === v}>${VIEW_LABELS[v]}</option>`)}
				</select>
			</shu-field>
			${
				!this.offersGrouping
					? html``
					: html`<shu-field label=${`${GROUP_MARK} group`} trailing>
							<input type="checkbox" data-concern=${SHU_CONCERNS["polymorphic-grouped"]} .checked=${o.grouped} @change=${(e: Event) => this.onChange({ grouped: (e.target as HTMLInputElement).checked })}>
						</shu-field>
						<shu-field label="by">
							<select data-concern=${SHU_CONCERNS["polymorphic-group-by"]} .value=${o.groupBy} @change=${(e: Event) => this.onChange({ groupBy: (e.target as HTMLSelectElement).value })}>
								${this.groupByAxes.map((axis) => this.renderAxis(axis))}
							</select>
						</shu-field>`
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
				<select data-concern=${SHU_CONCERNS["polymorphic-z-time"]} .value=${o.zBasis} @change=${(e: Event) => this.onChange({ zBasis: (e.target as HTMLSelectElement).value as GraphSceneConfig["zBasis"] })}>
					<option value="valid">valid time</option>
					<option value="indexed">indexed time</option>
					<option value="connections"># connections</option>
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

	/** Whether the active view leaves this option to the reader. A view that FORCES a value settles it, so offering the
	 *  control would offer a choice that cannot be made: one test, used by every option that a view can settle. */
	/** Returns the option of one grouping axis, an edge by its standard term and that term's IRI. */
	private renderAxis(axis: string): TemplateResult {
		const { label, iri } = BUILT_IN_AXES.includes(axis) ? { label: axis, iri: undefined } : predicateTerm(axis, predicateIri);
		return html`<option value=${axis} title=${iri ?? nothing} ?selected=${this.options.groupBy === axis}>${label}</option>`;
	}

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
				<select data-concern=${SHU_CONCERNS["polymorphic-scene-picker"]} .value=${this.activeScene} @change=${(e: Event) => this.onApplyScene((e.target as HTMLSelectElement).value)}>
					<option value="" ?selected=${this.activeScene === ""}>scene</option>
					${this.scenes.map((name) => html`<option value=${name} ?selected=${this.activeScene === name}>${name}</option>`)}
				</select>
			</shu-field>
			<shu-field label="save as">
				<input type="text" data-concern=${SHU_CONCERNS["polymorphic-scene-name"]} @keydown=${(e: KeyboardEvent) => isEntered(e) && this.saveNamed()}>
				<button type="button" data-concern=${SHU_CONCERNS["polymorphic-scene-save"]} @click=${() => this.saveNamed()}>save</button>
			</shu-field>
			${this.sceneError ? html`<shu-refusal data-concern=${SHU_CONCERNS["polymorphic-scene-error"]} .refusal=${this.sceneError}></shu-refusal>` : ""}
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
