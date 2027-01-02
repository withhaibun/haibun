/**
 * `ShuElement<T>`: base for every Shu web component. Extends `LitElement`
 * so each component gets DOM diffing, focus preservation, and batched
 * update scheduling natively. The Zod schema acts as both the wire
 * contract and the runtime guard for `setState`.
 *
 * Pattern every subclass follows:
 *
 *   class Foo extends ShuElement<typeof FooSchema> {
 *     constructor() { super(FooSchema, FooDefaults); }
 *     render() { return html`<div>${this.state.label}</div>`; }
 *   }
 *
 * `render()` returns a lit-html `TemplateResult`; Lit reconciles it against
 * the prior tree, preserving focus on inputs whose identity hasn't changed
 * and skipping work on unchanged subtrees. Components don't write to
 * `innerHTML` directly.
 *
 * `setState(partial)` validates the merged state against the schema and
 * assigns it to the reactive `state` property, Lit batches the re-render
 * into the next microtask. State mutations are whole-object replacements
 * so Lit's change detection (===) fires correctly.
 *
 * A view that shows actuality at the time cursor holds a `TimelineViewController`, and a view that stores fields across
 * reloads names them in `persistFields`, which `PreferencesController` stores.
 *
 * A view subscribes through the event-stream controller and registers its returned
 * unsubscribe with `autoTeardown`. Standalone controls don't load the transport.
 *
 * Light DOM: components that render into the host's light DOM (e.g.
 * embedded 3D scenes whose `document.querySelector` lookups need to
 * resolve their children) override `createRenderRoot()` to return `this`.
 */

import { Access, type AccessQueryLevel } from "@haibun/core/lib/domains/access-levels.js";
import { ARIA_PARTS } from "../../domains/aria.js";
import { controlState, labelledAs } from "./accessible-attributes.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import type { TPageRefusal } from "../domains/refusal.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { RELOAD } from "@haibun/core/lib/domains/refusal-terms.js";
import { html, nothing, render, LitElement, type PropertyValues, type ReactiveController, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import { SignalWatcher } from "@lit-labs/signals";
import * as z from "zod";
import { SHU_TAG, SHU_ATTR, SHU_EVENT, SPINE_SLOT, SHU_TAP_ACTIONS, TapActionSchema, logicViewLabel, tapUndoLabel, tapUndoTitle, type TTapAction } from "../../domains/elements.js";
import type { TCopied } from "../ports.js";
import type { TShownRecords } from "../controllers/record-controller.js";
import { copyToClipboard, getPageTapAction, TAP_ACTION_EVENT, type TTapActionState } from "../controllers/tap-action-controller.js";
import { SHU_CONCERNS, type TPageConcern } from "../../domains/concern-targets.js";
import type { ICell } from "@haibun/core/lib/machines/cell.js";
import { counted, type TLinkedData, type TRecordStep } from "@haibun/core/lib/domains/hypermedia.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { openAxiomsPane } from "./axioms-pane.js";
import { graphOfRecord, graphOfTypes } from "../controllers/catalog-controller.js";
import { showInGraph, type TGraphShown } from "./graph-shown.js";
import { unwrap as unwrapWrappers } from "@haibun/core/lib/domains/zod-unwrap.js";
// Re-exported so every view can annotate its summarizeForContext as `TLinkedData | null` from the same import it already
// takes for ShuElement, instead of each reaching into core for the node-object type.
/** The state of a component that doesn't hold any of its own. */
export const EmptyStateSchema = z.object({});
/** The state of a view that holds only whether it shows its settings. */
export const ShowControlsSchema = z.object({ showControls: z.boolean() });
/** The state field that holds whether a view's settings are open. */
const SETTINGS_OPEN = "showControls";
/** The binding of the settings attribute to `showControls`, which each view that holds the field declares. */
export const SHOW_CONTROLS_FIELD: Record<string, string> = { [SHU_ATTR.SHOW_CONTROLS]: SETTINGS_OPEN };

export type { TLinkedData };

/** Sets the WAI-ARIA flag `attribute` on `element` to "true" where `on` holds, and removes it otherwise, since an empty value
 *  reads as false. */
export function ariaFlag(element: Element, attribute: string, on: boolean): void {
	if (on) element.setAttribute(attribute, BOOLEAN_TEXT.TRUE);
	else element.removeAttribute(attribute);
}
/** A tap action an element takes: whether it stands applied, and the change that applies it or reverses it. */
export type TTapActions = Partial<Record<TTapAction, { applied: () => boolean; apply: () => void }>>;
/** A step a view offers on what it shows, which the column actions drawer lists beside the tap actions: its control's page target,
 *  verb and title, whether it acts or reads, whether the page lacks the authority it requires, whether it can't be pressed now,
 *  and its press. */
import type { OfferedStep } from "../controllers/pane-access-controller.js";
export type TColumnAction = { concern: TPageConcern; label: string; title: string; asks: TRecordStep["asks"]; offered: OfferedStep; act: () => void };
import { watchColumn } from "../controllers/column-watch.js";
import { PreferencesController } from "../controllers/preferences-controller.js";
import { discardStoredFields } from "../controllers/setting-controller.js";
import { onStepsHeld, StepsChangedController } from "../controllers/registry-controller.js";
import type { TContextPattern } from "@haibun/core/lib/conversation/domains/context-patterns.js";
import { jsonScriptHtml, type TSafeHtml } from "../derivations/safe-html.js";
import { closestComposed } from "../domains/element-shapes.js";
import { concernOfElement, concernSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { ElementScroll } from "../controllers/element-scroll.js";
import type { TScrolledPart } from "../domains/entry-places.js";
import { consumeColumnPane, relabelColumnPane, type TColumnPane } from "../controllers/column-pane-context.js";
import { ariaBindings, controlAria, fieldLabel, optionAria } from "../../domains/aria.js";
import { accessibleAttributes } from "./accessible-attributes.js";
import type { DirectiveResult } from "lit/directive.js";
import { indexAfterKey } from "../derivations/item-steps.js";
import { segmentedGroup, type TSegmentedChoice } from "./segmented-group.js";
import { isEntered } from "../domains/keys.js";
import { SHU_SYMBOLS } from "../../domains/symbols.js";

const ARIA_ATTRIBUTE_PREFIX = "aria-";
const BOOLEAN_TEXT = { TRUE: "true", FALSE: "false" } as const;

/** The refusal for a scene that sets an option the view doesn't persist, so the view can't apply it. */
export const unknownSceneOptionRefusal = (tag: string, option: string): string =>
	`<${tag}>: a scene sets the option "${option}", which isn't one of this view's persistFields, so the view can't apply it`;

/** The refusal for a scene that sets an option to a value the view's schema doesn't take, as `cause` states it. */
export const sceneOptionRefusal = (tag: string, cause: string): string => `<${tag}>: a scene sets an option to a value the view doesn't take: ${cause}`;

/** The start of the refusal for products a host gives an element that don't match the schema the element expects, named by the element's tag. */
export const productsMismatchPrefix = (tag: string): string => `<${tag}> was given products that don't match the schema it expects:`;

export abstract class ShuElement<T extends z.ZodObject> extends SignalWatcher(LitElement) {
	/** Extra HTML attributes a subclass declares as observed, beyond lit's reactive-property attributes. Declare this static array instead of overriding `observedAttributes` directly: lit computes `elementStyles` lazily inside its `observedAttributes` getter, so a raw override that skips `super` never triggers `finalize()` and the component silently inherits the base's empty styles: every `static styles` rule is dropped from the shadow root. */
	static observedHtmlAttributes: string[] = [];

	/** Map of observed attribute → state field. An attribute change updates the field through its schema, and setState reflects it.
	 * HTML Boolean attributes retain presence semantics; Boolean ARIA attributes use "true" or "false". Declared ARIA attributes
	 * initialize when the element connects. Use onAttributeChanged for effects beyond state. */
	static attributeFields: Record<string, string> = {};

	static get observedAttributes(): string[] {
		return [...super.observedAttributes, ...Object.keys(this.attributeFields), ...this.observedHtmlAttributes];
	}

	/** State fields kept across reloads: THE mechanism for any persisted UI option, declared like
	 * `attributeFields` and wired by the base: `setState` write-through-persists them (debounced, via
	 * element-prefs) and the sealed connect path restores them before `onConnected`. A field set explicitly
	 * via setState earlier in this element's lifetime (e.g. a URL-hash flag applied before attach) is never
	 * overwritten by the kept value. Declare the field here rather than storing it in the component. */
	static persistFields: readonly string[] = [];

	/** Set by a column whose spine is a narrow form of ITSELF rather than a separate view the pane mounts. The pane keeps
	 *  rendering such a column while it is collapsed and marks it as serving as the spine; the column renders only what
	 *  fits the strip. This is for a column whose strip is a part it already owns: the log's own scroll rail, which is
	 *  already the right shape and already drives the scroll. A separate copy would have to be kept in step with that scroll. */
	static rendersOwnSpine = false;

	/** Whether a reader acting in this view's pane makes that pane the active pane. A view the reader uses to act on another
	 *  view, as the actions bar is, doesn't, so the pane the page reads as active stays the view on which the reader acts. */
	static activates = true;

	/**
	 * A spine view stays attached while its column is open, so it keeps receiving what it needs to be current the moment
	 * the column collapses. Attached is not shown, though: until the pane's spine slot takes it, the page doesn't show what it
	 * renders, and rendering it anyway takes the same work as rendering it for a reader. So it holds off, and the pane
	 * requests its update when the spine slot takes it.
	 */
	protected override shouldUpdate(changed: Map<PropertyKey, unknown>): boolean {
		// Only a view MOUNTED into the pane's spine slot holds off: a view that isn't assigned to a slot is the one the pane is not
		// showing. A column rendering its own spine is marked `spine` without being slotted at all, and it is on screen,
		// so it renders. This check reads the slot rather than whether the view serves as a spine.
		if (this.getAttribute("slot") === SPINE_SLOT && !this.assignedSlot) return false;
		return super.shouldUpdate(changed);
	}

	/** Identity under which `persistFields` store: "" (default) is a per-tag singleton; a multi-instance
	 * component overrides this with its instance identity (e.g. a column key); null means "the identity isn't set yet,
	 * don't persist". */
	protected get persistKey(): string | null {
		return "";
	}

	/** Reactive state. Subclasses read via `this.state`; mutations call `setState`. The Zod schema is the runtime contract. */
	@property({ attribute: false })
	accessor state!: z.infer<T>;

	private readonly _schema: T;
	#teardowns: Array<() => void> = [];
	#dirtyFields = new Set<string>();
	#restoring = false;
	readonly #preferences = new PreferencesController(this, this.#storedFields());
	/** Renders the view again as the page holds actuality's steps anew, by which a badge offers its Discuss control and a link's control names its call. */
	readonly #steps = new StepsChangedController(this, () => this.requestUpdate(), onStepsHeld);

	#collapsedColumn = false;
	#activeColumn = true;
	/** Whether the view draws by its column being the active pane, or by its column being collapsed, so a view that draws by neither, as a reference does, isn't drawn again as they change. */
	#drawsByColumn = false;

	/**
	 * Whether the column hosting this view is collapsed to its strip, rather than open.
	 *
	 * Ambient, and true at any depth: a view nested inside another view's shadow root reads the same value as the column
	 * itself, without each layer between passing it down. It replaces that threading: the pane set it on the column,
	 * the column set it on the scroller, and a view below that couldn't receive it at all.
	 *
	 * Distinct from the `spine` attribute, which is an INSTRUCTION to one column ("you are the strip now, render
	 * narrow"). This is a fact about the surroundings that anything may read: a scroll rail doesn't draw a thumb in a strip,
	 * since the strip doesn't show content for a thumb to measure.
	 */
	protected get columnCollapsed(): boolean {
		this.#drawsByColumn = true;
		return this.#collapsedColumn;
	}

	/** Whether this view shows its own controls, such as its settings: where the pane hosting it, at any depth, is the active pane,
	 *  where that pane never takes activation, as the actions bar's doesn't, or where a pane doesn't host it. */
	protected get columnActive(): boolean {
		this.#drawsByColumn = true;
		return this.#activeColumn;
	}

	/** The column-pane hosting this view, across shadow boundaries, `closest` stops at the first shadow root, and most
	 *  views are nested inside one. */
	#hostingColumn(): Element | null {
		return closestComposed(this, SHU_TAG.COLUMN_PANE);
	}

	/** Follow the hosting column's collapsed and active states. Watched on the pane's own attributes, which the pane alone
	 *  writes, so a copy doesn't need to be kept in step, and an event doesn't route down through the views between. */
	#installColumnDisplay(): void {
		const pane = this.#hostingColumn();
		if (!pane) return;
		const read = (): void => {
			const active = (pane as HTMLElement & { activates?: boolean }).activates === false || pane.hasAttribute(SHU_ATTR.ACTIVE);
			if (active !== this.#activeColumn) {
				this.#activeColumn = active;
				if (this.#drawsByColumn) this.requestUpdate();
			}
			const collapsed = pane.hasAttribute(SHU_ATTR.COLLAPSED);
			if (collapsed !== this.#collapsedColumn) {
				this.#collapsedColumn = collapsed;
				// The view takes its column's closing here, before any render: a collapsed pane may unassign the view's slot,
				// so the unassigned spine view's render may come only late, which would otherwise eat the change of state.
				this.onColumnCollapse(collapsed);
				if (this.#drawsByColumn) this.requestUpdate();
			}
		};
		read();
		this.#teardowns.push(watchColumn(pane, read));
	}

	/** The context patterns of what this view shows, where it shows a record or a type: what the reader is on while this
	 *  is the active pane, and the subject of an ask from here. A view without a subject of its own (a log, a document, a
	 *  conversation) doesn't state one, so activating it doesn't move the reader. */
	paneSubject(): TContextPattern[] | null {
		return null;
	}

	/** What the view states of its record beyond its declaration, which the pane's shared Details view shows beside it: null for a view
	 *  that states none. */
	inspectionStates(): TemplateResult | null {
		return null;
	}

	/** A view that acts on its column collapsing takes it here, at the moment the pane's attribute changes, before any
	 *  render: the actions bar closes its scope of the active record this way, which a later render may otherwise drop. */
	protected onColumnCollapse(_collapsed: boolean): void {
		// Default: an empty body. The actions bar overrides.
	}

	// A view states its initial state here, as a machine states its own (CA4D7). An element whose state is empty passes its
	// schema alone, which parses the empty object.
	constructor(schema: T, defaults?: z.input<T>) {
		super();
		this._schema = schema;
		this.state = schema.parse(defaults ?? {});
		this.#initial = this.state;
		// Fail fast on a typo'd persistFields entry: a name absent from the schema would otherwise silently never persist.
		const persisted = (this.constructor as typeof ShuElement).persistFields;
		for (const f of persisted) if (!schema.shape[f]) throw new Error(persistFieldUnknownRefusal(this.localName, f));
		this.#assertSealedLifecycle();
	}

	// Fail fast: a subclass that overrides a sealed lifecycle method (instead of the onX hook) would silently
	// bypass the base's super-call chain (SignalWatcher cleanup, lit attribute reflection). Throw at construction.
	#assertSealedLifecycle(): void {
		for (const m of ["connectedCallback", "disconnectedCallback", "attributeChangedCallback"] as const) {
			if (this[m] !== ShuElement.prototype[m]) {
				const hook = m === "connectedCallback" ? "onConnected" : m === "disconnectedCallback" ? "onDisconnected" : "onAttributeChanged";
				throw new Error(sealedOverrideRefusal(this.localName, m, hook));
			}
		}
	}

	get schema(): T {
		return this._schema;
	}

	/** The state the element starts in, which an absent bound attribute reads as. */
	#initial: z.infer<T>;

	/** The state read by field name, as the base reads the fields a subclass names in persistFields and attributeFields. */
	get #fields(): Record<string, unknown> {
		return this.state;
	}

	/** Returns the products a host gives the element, parsed by `schema`. Throws a refusal that names the element and each
	 *  field `schema` refuses, so a host that gives products of another shape fails where it gives them. */
	protected productsAs<S extends z.ZodType>(schema: S, products: unknown): z.output<S> {
		const parsed = schema.safeParse(products);
		if (parsed.success) return parsed.data;
		throw new Error(`${productsMismatchPrefix(this.tagName.toLowerCase())}\n${z.prettifyError(parsed.error)}`);
	}

	/** The accessible attributes of the control that sets the state field `field`, which its schema states on a control
	 *  (`ariaOnControl(part)`): its label from the field's description and its state from the element's. The control of one
	 *  `option` among several states whether the field holds that option, and its own text names it. */
	protected controlOf<K extends keyof z.infer<T> & string>(field: K, option?: z.infer<T>[K]): DirectiveResult {
		const schema = this._schema.shape[field];
		return accessibleAttributes(option === undefined ? controlAria(schema, this.state[field]) : optionAria(schema, this.state[field], option));
	}

	/** The segmented choice of the state field `field` among `options`, labelled by the field's description in the element's schema,
	 *  with the chosen value's button pressed and a press setting the field. */
	protected segmentedChoice<K extends keyof z.infer<T> & string>(field: K, options: readonly TSegmentedChoice<z.infer<T>[K] & string>[], concern?: TPageConcern): TemplateResult {
		const pick = (value: z.infer<T>[K] & string): void => this.setState({ [field]: value } as Partial<z.infer<T>>);
		const chosen = options.find((option) => option.value === this.state[field])?.value;
		return segmentedGroup(fieldLabel(this._schema.shape[field]), options, chosen, pick, concern);
	}

	/** Shallow-merge a partial into state, validate against the schema, and assign it. The `@property accessor state` setter schedules the re-render off the new (Zod-parsed) reference; this also emits `SHU_EVENT.STATE_CHANGE` so external listeners (e.g. test harnesses) observe transitions. Throws if the merged shape fails schema validation, by contract a caller error. Merge is shallow by design (state is treated as a whole-object replacement so `===` change detection fires); pass the full sub-object to update a nested field. */
	protected setState(partial: Partial<z.infer<T>>): void {
		try {
			this.state = this._schema.parse({ ...(this.state as object), ...partial });
		} catch (error) {
			// A raw ZodError names only the field, not which element, which write, or what value. setState is
			// re-entrant (state → attribute → attributeChangedCallback → setState), so the stack alone does not show either.
			throw new Error(stateWriteRefusal(this.tagName.toLowerCase(), describeStateWrite(partial), error instanceof z.ZodError ? z.prettifyError(error) : String(error)), {
				cause: error,
			});
		}
		if (!this.#restoring) {
			for (const k of Object.keys(partial)) this.#dirtyFields.add(k);
			if (this.#storesChoices) this.#preferences.changed(Object.keys(partial));
		}
		// Reflect any changed attributeFields back onto their attributes (inverse of #reflectAttribute), including during
		// a restore, so a bound attribute a subclass declared (e.g. a pane's `pinned`) stays in sync without per-caller code.
		this.#reflectFieldsToAttributes(Object.keys(partial));
		const primed = this.getAttribute(SHU_ATTR.TAP_ACTION);
		if (primed !== null) this.toggleAttribute(SHU_ATTR.TAP_TARGET, this.acceptsTapAction(TapActionSchema.parse(primed)));
		this.dispatchEvent(new CustomEvent(SHU_EVENT.STATE_CHANGE, { detail: this.state, bubbles: true, composed: true }));
	}

	/**
	 * The options this element would carry across a reload, as a scene records them: exactly its `persistFields`, read
	 * off the live state. A saved view is therefore the same set of choices the element already treats as durable: the
	 * element doesn't keep a second list in step with this one. Whether its settings are open isn't such a choice: a person opens and closes them, and a scene doesn't.
	 */
	captureSceneState(): Record<string, unknown> {
		const state = this.#fields;
		const out: Record<string, unknown> = {};
		for (const field of (this.constructor as typeof ShuElement).persistFields) if (field !== SETTINGS_OPEN && state[field] !== undefined) out[field] = state[field];
		return out;
	}

	/**
	 * Set the options a scene recorded, through the ordinary `setState`, so the element validates them against its own
	 * schema, re-renders, and keeps them exactly as if a reader had chosen them. Each option the element keeps that the scene
	 * doesn't state returns to its initial value, so a scene replaces every option and keeps none of the scene before it. A
	 * scene naming an option this element doesn't keep is a scene for a different view: it fails rather than half-applying.
	 */
	applySceneState(fields: Record<string, unknown>): void {
		this.setState(this.#sceneFields(fields));
	}

	/** Throws the refusal of the options a scene recorded where `applySceneState` can't set them, and sets none. */
	checkSceneState(fields: Record<string, unknown>): void {
		const parsed = this._schema.safeParse({ ...(this.state as object), ...this.#sceneFields(fields) });
		if (!parsed.success) throw new Error(sceneOptionRefusal(this.tagName.toLowerCase(), z.prettifyError(parsed.error)));
	}

	/** Every option the element keeps, as the scene's `fields` state it or as its initial value. Its settings stay open or closed, as the person left them. */
	#sceneFields(fields: Record<string, unknown>): Partial<z.infer<T>> {
		const declared = (this.constructor as typeof ShuElement).persistFields;
		for (const name of Object.keys(fields)) {
			if (!declared.includes(name)) throw new Error(unknownSceneOptionRefusal(this.tagName.toLowerCase(), name));
		}
		const initial = this.#initial as Record<string, unknown>;
		const unstated = Object.fromEntries(declared.filter((name) => !(name in fields)).map((name) => [name, initial[name]]));
		return Object.fromEntries(Object.entries({ ...unstated, ...fields }).filter(([name]) => name !== SETTINGS_OPEN)) as Partial<z.infer<T>>;
	}

	/** Whether the element stores its `persistFields` as they change. */
	#storesChoices = true;

	// C-DECISION: a view that opens a scene its reader didn't choose shows the scene's options without storing them, so what the page stores is
	// always what a reader chose, and the way back to it is the stored fields rather than a second copy of them.
	/** States whether what the element shows is its reader's choice, which it stores: a view states that it isn't as it opens a scene itself, and
	 *  that it is as the reader chooses a scene, which stores the options the element shows. */
	showsChoices(chosen: boolean): void {
		const resumed = chosen && !this.#storesChoices;
		this.#storesChoices = chosen;
		if (resumed) this.#preferences.changed((this.constructor as typeof ShuElement).persistFields);
	}

	/** The reader's stored choices, by field: each field of `persistFields` as they left it, else its initial value. */
	savedChoices(): Record<string, unknown> {
		const initial = this.#initial as Record<string, unknown>;
		const names = (this.constructor as typeof ShuElement).persistFields;
		return { ...Object.fromEntries(names.map((name) => [name, initial[name]])), ...this.#preferences.saved() };
	}

	/** Opens the view with `fields` in place of their initial values, as the host that embeds it states: a field the reader stored a choice of keeps it. */
	protected opensWith(fields: Partial<z.infer<T>>): void {
		this.#initial = { ...this.#initial, ...fields };
		const saved = this.#preferences.saved();
		this.#restoring = true;
		try {
			this.setState(Object.fromEntries(Object.entries(fields).filter(([name]) => !(name in saved))) as Partial<z.infer<T>>);
		} finally {
			this.#restoring = false;
		}
	}

	/** Shows the reader's stored choices again, after options the element showed without storing them. */
	returnToChoices(): void {
		this.applySceneState(this.savedChoices());
		this.#storesChoices = true;
	}

	/** Removes this instance's stored `persistFields`. A view the reader closes calls it, so the next instance under the same
	 *  key opens with its initial state. A view that is removed and returns, as on a reload, doesn't call it. */
	protected forgetPersisted(): void {
		this.#preferences.forget();
	}

	/** The fields `PreferencesController` stores: the `persistFields`, under this element's tag and `persistKey`. On the
	 *  first connection, a field that this element set before it connected stays as set. Stored fields the schema refuses, as an
	 *  earlier version of the view stored them, are removed, the element keeps the state it holds, and the page reports what it
	 *  removed. */
	#storedFields(): ConstructorParameters<typeof PreferencesController>[1] {
		const element = this;
		const names = (this.constructor as typeof ShuElement).persistFields;
		return {
			get tag() {
				return element.tagName.toLowerCase();
			},
			key: () => this.persistKey,
			names,
			fields: () => Object.fromEntries(names.filter((name) => this.#fields[name] !== undefined).map((name) => [name, this.#fields[name]])),
			restore: (saved, initial) => {
				if (!this.#storesChoices) return;
				const patch = Object.fromEntries(Object.entries(saved).filter(([name]) => !initial || !this.#dirtyFields.has(name)));
				if (Object.keys(patch).length === 0) return;
				const parsed = this._schema.safeParse({ ...(this.state as object), ...patch });
				if (!parsed.success) return discardStoredFields(element.tagName.toLowerCase(), this.persistKey, parsed.error);
				this.#restoring = true;
				try {
					this.setState(patch as Partial<z.infer<T>>);
				} finally {
					this.#restoring = false;
				}
			},
		};
	}

	protected validate(data: unknown): z.infer<T> {
		return this._schema.parse(data);
	}

	// SEALED: do not override in a subclass. Override the protected onConnected/onDisconnected/onAttributeChanged
	// hooks instead; the base owns the super-call chain so SignalWatcher cleanup and lit attribute reflection
	// can never be silently skipped. A subclass that overrides any of these throws at construction (see #assertSealed).
	connectedCallback(): void {
		super.connectedCallback();
		// The element's concern, by which a feature and an agent name it: the page target its template states on it, or else the
		// CURIE its name states.
		this.dataset.concern ??= concernOfElement(this.localName);
		this.#preferences.connect();
		this.#reflectFieldsToAttributes(this.#bindings().flatMap(([attr, field]) => (attr.startsWith(ARIA_ATTRIBUTE_PREFIX) ? [field] : [])));
		this.#installColumnDisplay();
		this.#installTapAction();
		this.onConnected();
		const part = this.scrolledPart();
		if (part !== undefined && this.pane !== undefined) this.autoTeardown(this.pane.scrolls(this.dataset.concern, part));
		const left = new AbortController();
		// A controller hears of an update that rendered, so a render that fails is reported by the update alone.
		const rendered: ReactiveController = {
			hostUpdated: () => {
				this.removeController(rendered);
				queueMicrotask(() => {
					if (!left.signal.aborted) this.onRendered(left.signal);
				});
			},
		};
		this.addController(rendered);
		this.autoTeardown(() => {
			left.abort();
			this.removeController(rendered);
		});
	}

	/** Leaves an update that is due while the element is off the page, with what changed, until the element returns and draws. An update follows
	 *  each signal it reads, so one made off the page would have a view that left the page draw and read as the page changes. */
	protected override scheduleUpdate(): void | Promise<unknown> {
		if (this.isConnected) return super.scheduleUpdate();
		this.isUpdatePending = false;
	}

	disconnectedCallback(): void {
		this.onDisconnected();
		for (const teardown of this.#teardowns.splice(0)) teardown();
		super.disconnectedCallback();
	}

	attributeChangedCallback(name: string, oldValue: string | null, newValue: string | null): void {
		super.attributeChangedCallback(name, oldValue, newValue);
		this.#reflectAttribute(name, newValue);
		this.onAttributeChanged(name, oldValue, newValue);
	}

	/** Reflect a bound attribute (declared in static attributeFields) into state via the schema; setState validates (fail-fast). */
	#reflectAttribute(name: string, val: string | null): void {
		const field = (this.constructor as typeof ShuElement).attributeFields[name];
		if (!field) return;
		const fieldSchema = this._schema.shape[field];
		if (!fieldSchema) throw new Error(`<${this.localName}>: attributeFields maps "${name}" to the state field "${field}", which is absent from the schema`);
		try {
			// Removing a reflected unset value retains that value; other removals restore the initial state.
			if (val === null && (this.#fields[field] === null || this.#fields[field] === undefined)) return;
			const value = val === null ? (this.#initial as Record<string, unknown>)[field] : coerceAttribute(name, fieldSchema, val);
			// A reflected write already holds its value, including when the browser delivers another attribute's reaction during it.
			if (this.#fields[field] === value) return;
			this.setState({ [field]: value } as Partial<z.infer<T>>);
		} catch (error) {
			// Name the attribute that drove the write: setState reports the state it rejected, not the origin of that state.
			throw new Error(attributeWriteRefusal(this.tagName.toLowerCase(), field, name, val, errorDetail(error)), { cause: error });
		}
	}

	/** The attribute each state field is reflected to: the attributes the element binds (`attributeFields`), and the ARIA attribute
	 *  each field its schema marks states (`.meta(aria(part))`). */
	#bindings(): [string, string][] {
		return [...Object.entries((this.constructor as typeof ShuElement).attributeFields), ...ariaBindings(this._schema.shape)];
	}

	/** Reflect every changed attributeField state value back onto its bound attribute (inverse of #reflectAttribute). The
	 *  change each write reports reaches #reflectAttribute, which reads it as the state the element already holds. Fields
	 *  without a bound attribute are ignored. */
	#reflectFieldsToAttributes(changed: string[]): void {
		const bound = this.#bindings().filter(([, field]) => changed.includes(field));
		if (bound.length === 0) return;
		for (const [attr, field] of bound) reflectAttributeValue(this, attr, this._schema.shape[field], this.#fields[field], (this.#initial as Record<string, unknown>)[field]);
	}

	/** What draws a refusal, which `load-renders.ts` sets as it loads: a refusal's view extends this class, so this module can't import it. */
	static refusalTpl: ((refusal: TPageRefusal) => TemplateResult) | undefined;

	/** Draws the view. Where that fails, the view states why and what to do in place of what it drew before, which would otherwise stay as if it still waited, and the failure is thrown on to
	 *  the page's console. A refusal that fails to draw has nothing else to state it. */
	protected override update(changed: PropertyValues): void {
		try {
			super.update(changed);
		} catch (error) {
			if (this.localName !== SHU_TAG.REFUSAL) {
				const refusal = { error: undrawnRefusal(this.localName, errorDetail(error)), remedy: RELOAD.client };
				render(ShuElement.refusalTpl?.(refusal) ?? refusal.error, this.renderRoot, this.renderOptions);
			}
			throw error;
		}
	}

	/** Lit's render contract, return a TemplateResult. */
	abstract render(): TemplateResult;

	/**
	 * What this view presents, summarized for a conversation as linked data: a JSON-LD node (`@id`, `@type`, and the
	 * view's content or a faithful digest of it). Called ON DEMAND by the chat-context harvester when the person
	 * asks: never on render, so a large summary isn't computed until the ask is sent. A view on screen the
	 * model cannot read is a broken ask; return null only for a pure control that doesn't present data (a picker, a
	 * button strip): the decision is required of every view, never implicit.
	 */
	abstract summarizeForContext(): TLinkedData | null;

	// C-DECISION: a view's summary counts as confidential unless the view states the level it read what it shows at. A view can read at the level of the page's
	// key, or hold what it read before the reader lowered the page's level, and a question sent at a lower level can go to a model on another host.
	/** The level of what the summary states: the level its read was made at, held as the read completes. A question sent at a lower level leaves the
	 *  summary out. */
	get summaryLevel(): AccessQueryLevel {
		return Access.confidential;
	}

	/** The records this view draws, by type and id, whose axioms its explain opens. A view that draws records declares them; the
	 *  default is an empty list, which refuses explain. */
	presents(): readonly TRecordName[] {
		return [];
	}

	/** The records this view shows, as it holds them, which a copy of them takes: those its items view shows, else the one record it is on. A view that holds records of its own declares them. */
	shownRecords(): TShownRecords {
		const subject = this.subjectRecord();
		return (
			this.#loadedItemsView()?.shownRecords() ?? {
				of: counted(subject === undefined ? 0 : 1),
				label: this.presents()[0]?.label,
				rows: () => (subject === undefined ? [] : [subject]),
			}
		);
	}

	/** The element that shows this view's items, where it holds one, such as a type column's table; undefined by default. Its module may load after this view renders it. */
	protected itemsView(): Element | undefined {
		return undefined;
	}

	/** The items view once its module has loaded, which answers what it shows. */
	#loadedItemsView(): TAnyShuElement | undefined {
		const view = this.itemsView();
		return view instanceof ShuElement ? view : undefined;
	}

	/** The items this view shows, which a column's keys move among (review A3): each the link to one record's pane, rendered with
	 *  `tabindex="-1"` so the column takes one tab stop. A view that shows records declares them; the default is its items view's. */
	items(): readonly HTMLElement[] {
		const inner = this.#loadedItemsView();
		return inner === undefined ? [] : inner.items();
	}

	/** The item `key` moves the reader on `item` to, among `items()`: a step down or up, or to the first or the last. A view that
	 *  draws a window of its items overrides it, to draw the item reached. */
	itemAfterKey(item: HTMLElement, key: string): Promise<HTMLElement | undefined> {
		const inner = this.#loadedItemsView();
		if (inner !== undefined) return inner.itemAfterKey(item, key);
		const items = this.items();
		const at = indexAfterKey(items.indexOf(item), items.length, key);
		return Promise.resolve(at === undefined ? undefined : items[at]);
	}

	#ownScroll: ElementScroll | undefined;
	/** The part of its pane this element scrolls, to which the page returns a reader: a column's view scrolls itself. A view that scrolls a part it draws states
	 *  that part. */
	protected scrolledPart(): TScrolledPart | undefined {
		return this.#isHosted ? (this.#ownScroll ??= new ElementScroll(this, () => this)) : undefined;
	}

	/** Override instead of connectedCallback. Runs after super.connectedCallback() and the time-sync effect are installed. */
	protected onConnected(): void {
		// no-op default; subclasses override
	}

	/** Override for what a component starts once its template has rendered, so its parts exist: runs after `onConnected`, each time the element is put
	 *  on the page, unless it left the page first. `left` aborts as the element leaves the page, so a call that continues after an await doesn't
	 *  start for an element that left. */
	protected onRendered(_left: AbortSignal): void {
		// no-op default; subclasses override
	}

	/** Override instead of disconnectedCallback. Runs before super.disconnectedCallback() (SignalWatcher teardown). Side-effect-only cleanup. */
	protected onDisconnected(): void {
		// no-op default; subclasses override
	}

	/** Override instead of attributeChangedCallback. Runs after lit's attribute→property reflection. */
	protected onAttributeChanged(_name: string, _oldValue: string | null, _newValue: string | null): void {
		// no-op default; subclasses override
	}

	/** addEventListener that auto-removes on disconnect. Register in onConnected; the sealed disconnect path tears it
	 * down: so a component doesn't need an onDisconnected body and can never leak a forgotten removeEventListener. */
	protected autoListen(target: EventTarget, type: string, handler: EventListenerOrEventListenerObject, opts?: boolean | AddEventListenerOptions): void {
		target.addEventListener(type, handler, opts);
		this.#teardowns.push(() => target.removeEventListener(type, handler, opts));
	}

	/** Register an arbitrary cleanup (a subscribe() unsub, ResizeObserver.disconnect, clearTimeout, …) to run on disconnect. */
	protected autoTeardown(cleanup: () => void): void {
		this.#teardowns.push(cleanup);
	}

	/** React to a {@link ICell} for this element's lifetime: THE one way a component tracks shared reactive
	 * state RELIABLY regardless of the bundle that holds it. A SignalWatcher's auto-tracking does not cross an esbuild
	 * IIFE boundary, so an external view (a separately-bundled viewer) would silently never re-render on a `get()` read;
	 * the cell's subscribers this adds to does cross it. Auto-torn-down on disconnect. Default handler re-renders. The handler
	 * reads the cell's value at once and then each change, so a value the cell held before this element connected is applied. */
	protected watchSignal<V>(signal: ICell<V>, handler: (value: V) => void = () => this.requestUpdate()): void {
		handler(signal.get());
		this.autoTeardown(signal.subscribe(handler));
	}

	#installTapAction(): void {
		let addedTabStop = false;
		const restoreTabStop = (): void => {
			if (addedTabStop) {
				if (this.getAttribute(SHU_ATTR.TAB_INDEX) === "0") this.removeAttribute(SHU_ATTR.TAB_INDEX);
				addedTabStop = false;
			}
		};
		const update = ({ primed }: TTapActionState): void => {
			const target = primed !== null && this.acceptsTapAction(primed);
			this.toggleAttribute(SHU_ATTR.TAP_TARGET, target);
			if (target && !this.hasAttribute(SHU_ATTR.TAB_INDEX)) {
				this.tabIndex = 0;
				addedTabStop = true;
			} else if (!target) restoreTabStop();
			if (primed === null) this.removeAttribute(SHU_ATTR.TAP_ACTION);
			else this.setAttribute(SHU_ATTR.TAP_ACTION, primed);
		};
		this.watchSignal(getPageTapAction().state, update);
		this.autoTeardown(restoreTabStop);
		this.autoListen(this, "keydown", (event) => {
			if (!(event instanceof KeyboardEvent) || !isEntered(event) || event.altKey || event.ctrlKey || event.metaKey) return;
			const path = event.composedPath();
			if (path[0] !== this || withinTapToolbar(path)) return;
			const { primed } = getPageTapAction().state.get();
			if (primed === null || !this.acceptsTapAction(primed)) return;
			event.preventDefault();
			event.stopImmediatePropagation();
			if (event.repeat) return;
			getPageTapAction().dispatch({ type: TAP_ACTION_EVENT.APPLY, shiftKey: event.shiftKey });
			applyTapTarget(path, this, primed);
		});
	}

	/** The steps this view offers on what it shows, which the column actions drawer lists while its column is active, or undefined where the view leaves them
	 *  to its pane, which offers the steps of the one record the view's `paneSubject` names. */
	columnActions(): TColumnAction[] | undefined {
		return undefined;
	}

	/** The record as this view read it, where its `paneSubject` names one record: its links state the calls the record offers. */
	subjectRecord(): Readonly<Record<string, unknown>> | undefined {
		return undefined;
	}

	/** The graph this view shows what it shows in, which its graph tap action opens: the one record the view presents with what it links to, the types of
	 *  several, and none where it presents none. A view that knows more of its graph, such as a query or a layout, states it here, which is the one place a
	 *  view states it. */
	graphShown(): TGraphShown | undefined {
		const records = this.presents();
		const [record, another] = records;
		if (record === undefined) return undefined;
		return another === undefined ? graphOfRecord(record) : graphOfTypes(records.map(({ label }) => label));
	}

	/** The element's state schema as JSON Schema, which its inspection shows (review X6). */
	stateSchema(): Record<string, unknown> {
		return z.toJSONSchema(this._schema, { unrepresentable: "any" });
	}

	/** The view this element hosts, which takes an action pressed on this element's own parts before this element does (`findTapTarget`). A pane states its
	 *  view; the default is none. */
	get hostedView(): TAnyShuElement | undefined {
		return undefined;
	}

	/** Whether this element is the view its pane hosts, so its pane's actions reach it. */
	get #isHosted(): boolean {
		return this.pane?.columnView === this;
	}

	/** Shows this view's controls, or hides them. A pane that is collapsed opens as its view's controls show. */
	#toggleControls(): void {
		const showControls = !this.showControls;
		if (showControls) this.pane?.open();
		this.setState({ showControls } as unknown as Partial<z.infer<T>>);
	}

	// U-DECISION: a part of a summary names its setting by the page target of the setting's control, as the view drawer finds the control
	// it returns the focus to, so the summary and the settings don't hold a second name for one control.
	/** Shows this view's settings and moves the focus to the control `setting` names, which the part of the view's summary that states it opens. */
	protected openSetting = async (setting: TPageConcern): Promise<void> => {
		if (!this.showControls) this.#toggleControls();
		await this.updateComplete;
		const control = this.renderRoot.querySelector<HTMLElement>(concernSelector(setting));
		if (control === null)
			throw new Error(`the settings of <${this.localName}> have no control ${setting.concern} ${setting.key ?? ""}, which a press on its summary tried to open`);
		// A control that is an element of its own, such as a field of several choices, takes the focus once it has drawn.
		await (control as Partial<Pick<LitElement, "updateComplete">>).updateComplete;
		control.focus();
	};

	/** Opens the logic view that explains the records this view presents (review X6, L2). */
	explain(): void {
		openAxiomsPane(this, EXPLAIN_LABEL, { records: this.presents() });
	}

	// C-DECISION: the inspect of a pane's view is its pane's, which shows the view's declaration, its summary and the control that explains its records, so a press
	// on the view and the pane's own control give one result. A view inside another, such as a table's row, is explained in the logic view directly.
	/** The tap actions this element takes, each with whether it stands applied and the change that applies or reverses it. A view whose schema holds
	 *  `showControls` takes settings, a copyable view takes copy, a view inside its pane's view that presents records takes inspect, which explains them, and a
	 *  view that states its graph takes graph, which opens it. A view declares its others. */
	protected tapActions(): TTapActions {
		const settings = "showControls" in this._schema.shape ? { applied: () => this.showControls, apply: () => this.#toggleControls() } : undefined;
		const graph = this.graphShown();
		return {
			...(settings && { settings }),
			...(this.copyable && { copy: { applied: () => false, apply: () => copyToClipboard(this.copied()) } }),
			...(this.copyable && this.shownRecords().of.total > 0 && { jsonld: { applied: () => false, apply: () => copyToClipboard(this.copiedRecords()) } }),
			...(!this.#isHosted && this.presents().length > 0 && { inspect: { applied: () => false, apply: () => this.explain() } }),
			...(graph !== undefined && { graph: { applied: () => false, apply: () => showInGraph(this, graph) } }),
		};
	}

	/** Whether a copy reads text from this element: a pane's view copies what it shows. The text is computed only when the copy is
	 *  pressed. */
	protected get copyable(): boolean {
		return this.#isHosted;
	}

	/** The pane that hosts this element, through the shadow roots between them, undefined outside a pane. */
	readonly #pane = consumeColumnPane(this);
	protected get pane(): TColumnPane | undefined {
		return this.#pane.value;
	}

	/** Titles the pane that hosts this element by the label `labelOf` returns, as the element read it. An element outside a pane,
	 *  such as a report's, leaves its title alone, and its label isn't read. */
	protected titlePane(labelOf: () => string): void {
		const pane = this.pane;
		if (pane !== undefined) relabelColumnPane(pane, labelOf());
	}

	/** Whether this element accepts the tap action `action`. */
	acceptsTapAction(action: TTapAction): boolean {
		return this.tapActions()[action] !== undefined;
	}

	/** Applies the tap action `action` to this element, or reverses it where it stands applied. */
	applyTapAction(action: TTapAction): void {
		this.tapActions()[action]?.apply();
	}

	/** Returns what a copy of this view takes, or null when it doesn't hold any: a view that shows one record copies the record as the
	 *  view shows it, as markdown and HTML (`recordCopy`), a view of several copies them as JSON-LD, and a view of none copies its summary as JSON. */
	async copied(): Promise<TCopied | null> {
		const [record, another] = this.presents();
		if (record !== undefined && another === undefined) {
			const shown = this.subjectRecord() ?? this.shownRecords().rows()[0] ?? this.summarizeForContext();
			return shown === null ? null : (await import("./record-copy.js")).recordCopy(record, shown);
		}
		const records = await this.copiedRecords();
		if (records !== null) return records;
		const summary = this.summarizeForContext();
		return summary === null ? null : copiedData(summary);
	}

	/** Returns the records this view shows as one JSON-LD document (`recordsCopy`), or null where it holds none. */
	async copiedRecords(): Promise<TCopied | null> {
		const shown = this.shownRecords();
		return shown.of.total === 0 ? null : (await import("./record-copy.js")).recordsCopy(shown);
	}

	/** Returns the text a copy of the value this element marks `key` with `data-copy` takes. A key is its own text. */
	copyOf(key: string): string {
		return key;
	}

	/** Whether this component shows its toolbar and controls, as its `showControls` state holds. */
	protected get showControls(): boolean {
		return this.#fields.showControls === true;
	}

	/** Whether the pane this view is in shows its details, so the view adds what it states of its subject beyond its reading. */
	protected get detailsShown(): boolean {
		return this.hasAttribute(SHU_ATTR.SHOW_DETAILS);
	}

	/** Whether the tap action `action` stands applied on this element. */
	isTapActionApplied(action: TTapAction): boolean {
		return this.tapActions()[action]?.applied() === true;
	}

	/** Renders a highlighted button for each tap action applied to the view this element hosts or to this element, which reverses it. */
	renderTapUndoButtons(): TemplateResult | typeof nothing {
		const applied = SHU_TAP_ACTIONS.flatMap((action) => {
			const target = throughHostedViews([this]).find((node): node is TAnyShuElement => node instanceof ShuElement && node.isTapActionApplied(action));
			return target === undefined ? [] : [{ action, target }];
		});
		if (applied.length === 0) return nothing;
		return html`<span class="tap-undo-group">${applied.map(
			({
				action,
				target,
			}) => html`<button class="pane-icon tap-undo" type="button" ${controlState(ARIA_PARTS.pressed, true)} data-tap-undo=${action} data-concern=${SHU_CONCERNS["tap-undo"]} data-concern-key=${action}
				title=${tapUndoTitle(action)} ${labelledAs(tapUndoLabel(action))} @click=${(e: Event) => {
					e.stopPropagation();
					target.applyTapAction(action);
				}}>${SHU_SYMBOLS[action].glyph}</button>`,
		)}</span>`;
	}

	/** Force a re-render. Most callers should not need this, mutate state via `setState` instead. Kept as an explicit escape hatch for callers that need to refresh after side-channel state change. */
	refresh(): void {
		this.requestUpdate();
	}

	/** Wrap a view's hypermedia products as a W3C `<script type="application/ld+json">` block. Used when a view embeds its structured payload for the chat-context harvester / a downstream agent following `_links`. */
	protected emitHypermediaScript(products: unknown): TSafeHtml {
		if (products == null) throw new Error(`<${this.localName}>.emitHypermediaScript called with ${products === null ? "null" : "undefined"} products`);
		return jsonScriptHtml(MEDIA_TYPE.jsonld, products);
	}
}

/** Longest a single value runs in a state-write description before it is cut, enough to recognize, short of a whole graph. */
const DESCRIBE_VALUE_MAX = 60;

/** The mark that ends a value `describeStateWrite` cuts short. */
export const CUT_MARK = "…";

/** The start of the refusal of a field of an element's state that isn't a field of its schema, which a persisted field names. */
export const persistFieldUnknownRefusal = (tag: string, field: string): string =>
	`<${tag}>: persistFields lists "${field}", but the element's state schema has no field of that name`;

/** The refusal of a sealed lifecycle method that a subclass overrides, where the hook `hook` is the one it should override. */
export const sealedOverrideRefusal = (tag: string, method: string, hook: string): string =>
	`<${tag}> overrides sealed ShuElement.${method}(), override protected ${hook}() instead.`;

/** The start of the refusal of a state write the schema rejects: the element and the write, which the refusal's cause completes. */
export const stateWriteLead = (tag: string, write: string): string => `<${tag}> rejected the state update ${write}: `;

/** What a view that failed as it drew states: the view, why, and what a reader and a developer each do. */
export const undrawnRefusal = (tag: string, cause: string): string =>
	`This part of the page (${tag}) stopped as it was drawn: ${cause}${/[.!?]$/.test(cause) ? "" : "."} Reload the page. If it stops again, open the browser's console, which shows where in the page's code it stopped, and report both.`;

/** The refusal of a state write the schema rejects, naming the element, the write and the cause. */
export const stateWriteRefusal = (tag: string, write: string, cause: string): string => `${stateWriteLead(tag, write)}${cause}`;

/** The start of the refusal of an attribute write the state's field rejects, which the cause completes. */
export const attributeWriteLead = (tag: string, field: string, name: string, val: unknown): string =>
	`<${tag}> couldn't set state.${field} from its attribute ${name}=${JSON.stringify(val)}: `;

/** The refusal of an attribute write the state's field rejects, naming the element, the field, the attribute and its cause. */
export const attributeWriteRefusal = (tag: string, field: string, name: string, val: unknown, cause: string): string => `${attributeWriteLead(tag, field, name, val)}${cause}`;

/** The write a setState call requested, as `{field: value, …}`: the field names alone leave "received undefined"
 *  ambiguous between "the caller passed undefined" and "the caller omitted a field the merge needed". */
export function describeStateWrite(partial: object): string {
	const fields = Object.entries(partial).map(([field, value]) => {
		let shown: string;
		try {
			shown = value === undefined ? "undefined" : JSON.stringify(value);
		} catch {
			shown = String(value); // a value JSON cannot take (a cycle, a DOM node) still has to name itself
		}
		return `${field}: ${shown.length > DESCRIBE_VALUE_MAX ? `${shown.slice(0, DESCRIBE_VALUE_MAX - 1)}${CUT_MARK}` : shown}`;
	});
	return `{ ${fields.join(", ")} }`;
}

/** The label of the logic view an element's inspection opens, which explains the records it presents. */
const EXPLAIN_LABEL = logicViewLabel("what the view presents");

/** Coerce an attribute to its schema's type: explicit ARIA Boolean text, presence-based HTML Boolean, number or string. */
function coerceAttribute(attribute: string, fieldSchema: z.ZodTypeAny, val: string): unknown {
	const { inner } = unwrapWrappers(fieldSchema);
	if (inner instanceof z.ZodBoolean) {
		if (attribute.startsWith(ARIA_ATTRIBUTE_PREFIX) && val !== BOOLEAN_TEXT.TRUE && val !== BOOLEAN_TEXT.FALSE)
			throw new Error(`the Boolean ARIA attribute ${attribute} is ${JSON.stringify(val)}. Set it to "${BOOLEAN_TEXT.TRUE}" or "${BOOLEAN_TEXT.FALSE}".`);
		return val !== BOOLEAN_TEXT.FALSE;
	}
	if (inner instanceof z.ZodNumber) return Number(val);
	return val;
}

/** Serialize a state value onto its bound attribute: the inverse of coerceAttribute, so the attribute reads as the value
 * written. A boolean at its initial state removes the attribute, which reads as that state; otherwise it is present for
 * true and "false" for false. Boolean ARIA attributes retain explicit "true" and "false" values.
 * An undefined, null or empty value removes the attribute, so the attribute doesn't hold a value
 * the state doesn't hold; anything else writes its string form. An attribute that already holds the value is not written
 * again, since a write reports a change. */
function reflectAttributeValue(el: HTMLElement, attr: string, fieldSchema: z.ZodTypeAny | undefined, value: unknown, initial: unknown): void {
	const serialized = attributeValueOf(attr, fieldSchema, value, initial);
	if (el.getAttribute(attr) === serialized) return;
	if (serialized === null) el.removeAttribute(attr);
	else el.setAttribute(attr, serialized);
}

/** The attribute value a state value serializes to, or null where the attribute is absent. */
function attributeValueOf(attribute: string, fieldSchema: z.ZodTypeAny | undefined, value: unknown, initial: unknown): string | null {
	const inner = fieldSchema ? unwrapWrappers(fieldSchema).inner : undefined;
	if (fieldSchema && inner instanceof z.ZodBoolean) {
		if (attribute.startsWith(ARIA_ATTRIBUTE_PREFIX)) return value === undefined || value === null ? null : String(value);
		if (value === initial) return null;
		return value === true ? "" : BOOLEAN_TEXT.FALSE;
	}
	return value === undefined || value === null || value === "" ? null : String(value);
}

/** Whether the event path `path` passes through the tap actions' toolbar, whose own presses don't apply an action. */
export const withinTapToolbar = (path: readonly EventTarget[]): boolean => path.some((node) => node instanceof HTMLElement && node.hasAttribute(SHU_ATTR.TAP_TOOLBAR));

/** Returns the copy of the data `shown` that a view shows, as JSON. */
export const copiedData = (shown: TLinkedData): TCopied => ({ text: JSON.stringify(shown, null, 2) });

/** Returns the event path `path` with the view an element of it hosts before that element, where the press reached the element past its view: a press on a
 *  pane's title reaches the pane's view and then the pane, as a press on the view does. */
const throughHostedViews = (path: readonly EventTarget[]): readonly EventTarget[] =>
	path.flatMap((node) => {
		const view = node instanceof ShuElement ? node.hostedView : undefined;
		return view === undefined || path.includes(view) ? [node] : [view, node];
	});

/** Returns the finest element of the event path `path` that takes the tap action `action`: a value a view marks to copy, or a
 *  view that accepts the action, among them the view a pane on the path hosts. A path through the toolbar doesn't have one. */
export function findTapTarget(path: readonly EventTarget[], action: TTapAction): HTMLElement | null {
	if (withinTapToolbar(path)) return null;
	const takes = (node: EventTarget): node is HTMLElement =>
		(action === "copy" && node instanceof HTMLElement && Boolean(node.getAttribute(SHU_ATTR.DATA_COPY))) || (node instanceof ShuElement && node.acceptsTapAction(action));
	return throughHostedViews(path).find(takes) ?? null;
}

/** Applies the tap action `action` to `target` on the event path `path`. A marked value copies the text its view computes for
 *  its key. */
export function applyTapTarget(path: readonly EventTarget[], target: HTMLElement, action: TTapAction): void {
	const key = target.getAttribute(SHU_ATTR.DATA_COPY);
	if (action !== "copy" || !key) return target instanceof ShuElement ? target.applyTapAction(action) : undefined;
	const from = throughHostedViews(path);
	const view = from.slice(from.indexOf(target)).find((node): node is ShuElement<z.ZodObject> => node instanceof ShuElement);
	copyToClipboard(view === undefined ? key : view.copyOf(key));
}

/** A ShuElement of any state schema, as a caller that reads its contract sees it. */
export type TAnyShuElement = ShuElement<z.ZodObject>;
