/**
 * <shu-record-steps>: the steps offered on a record. A compact view, such as a record's card or row, renders them: its kaname
 * steps as primary controls, and a "more" disclosure grouping remaining acts and reads. A record's column offers them through
 * `offers()`, which the column actions drawer lists. Steps that require authority the page doesn't hold carry a lock mark and
 * the authority they require; pressing one runs it, and the site's refusal shows what it needs. Reads whose inputs are all bound run immediately in place, and the pane their products name presents them; any
 * act or step with remaining inputs expands into <shu-step-caller> in place, which shows its own refusal. What a press or a form came
 * to remains beside the record until dismissed or replaced.
 */
import { ICON_LOCKED } from "@haibun/core/lib/domains/protocol.js";
import { pageConcern, SHU_CONCERNS } from "../../domains/concern-targets.js";
import { ARIA_PARTS } from "../../domains/aria.js";
import { controlState, descriptionOf, labelledAs, decorative } from "./accessible-attributes.js";
import { html, css, nothing, unsafeCSS, type TemplateResult } from "lit";
import { property, state } from "lit/decorators.js";
import { assertFragmentReads, type TFragment } from "@haibun/core/lib/domains/media-fragments.js";
import { ShuElement, type TColumnAction, type TLinkedData } from "./shu-element.js";
import { RecordStepsStateSchema } from "../../domains/schemas.js";
import { SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { recordSteps } from "../controllers/registry-controller.js";
import { pageLacks } from "../controllers/authority-controller.js";
import type { TAction } from "@haibun/core/lib/domains/actions.js";
import { StepCallController } from "../controllers/step-call-controller.js";
import type { TCallOutcome } from "../pipelines/call-step.js";
import { CALL_INVOKE } from "@haibun/core/lib/domains/resources.js";
import { passedStatementTpl } from "./shu-ref.js";
import { normalizeStepKey } from "../derivations/steps.js";
import { lockedStepTitle, operationLabel, pressedParams } from "../derivations/record-steps.js";
import { lacksActionCallRefused, REMEDY } from "@haibun/core/lib/rpc-wire.js";
import { refusalOf } from "../derivations/refusal.js";
import { curieOf } from "@haibun/core/lib/records/domains/unit.js";
import { unaddressedRecord } from "../controllers/pane-controller.js";
import type { TPageRefusal } from "../domains/refusal.js";
import { disclosure, SHU_SOFT_SELECTION_CSS, shuBaseStyles } from "./styles.js";
import { SentFileSchema, fileDataBlob } from "@haibun/core/lib/domains/media-object.js";
import { viewedInBrowser } from "@haibun/core/lib/domains/media-types.js";
import { saveFile, showFile } from "../controllers/file-controller.js";
import { STEP_ASKS, type TCallLink, type TRecordStep } from "@haibun/core/lib/domains/hypermedia.js";
import { onStepsChanged } from "../controllers/registry-controller.js";
import { dispatchAffordanceFromResponse } from "../controllers/affordance-dispatch.js";
import "./shu-step-caller.js";
import { callRefusalTpl, refusalTpl } from "./load-renders.js";

const MAX_PRIMARY = 3;

// U-DECISION: a step the record's links offer is keyed by its rel, so the calls of several waypoints through `ensure` open, run and show
// their state apart.
/** Returns the key of a step a record offers: the rel of the link it follows, since several links follow one step, such as the calls of
 *  waypoints through `ensure`, else its method. */
const stepKeyOf = (step: TRecordStep): string => (step.rel === undefined ? step.method : step.rel);

const seqPathOf = (res: unknown): number[] | undefined =>
	typeof res === "object" && res !== null && "_seqPath" in res && Array.isArray((res as { _seqPath: unknown })._seqPath) ? (res as { _seqPath: number[] })._seqPath : undefined;

/** The refusal for a record address that lacks the type or the id its steps are looked up by. */
export const unaddressedStepsRefusal = (missing: string): string =>
	`this record's steps can't be offered, because the record has no ${missing}. A record's steps are looked up by its type and its id.`;

/** What a press or a form of a record's step came to: the call the press made, which holds its own refusal, the path of the step's record
 *  where its act returned one, or why a press made no call or didn't open the file its read returned. */
type TStepOutcome = { step: TRecordStep; call?: StepCallController; path?: number[] | undefined; refusal?: TPageRefusal | undefined };

/** What an element holds of the steps of the record `of`: the step whose form is open, by the link it follows where it follows one, else by its
 *  method (`stepKeyOf`), and what the last press or form came to, which shows beside the record. */
type TStepsHeld = { of: string; activeStep?: string | undefined; outcome?: TStepOutcome | undefined };

export class ShuRecordSteps extends ShuElement<typeof RecordStepsStateSchema> {
	static domainSelector = SHU_TAG.RECORD_STEPS;
	static schema = RecordStepsStateSchema;
	static attributeFields = { label: "label", "record-id": "recordId", compact: "compact" };
	static override persistFields = ["moreOpen"];

	protected override get persistKey(): string | null {
		return this.state.label && this.state.recordId ? JSON.stringify([this.state.label, this.state.recordId]) : null;
	}

	static styles = [
		shuBaseStyles,
		css`
			:host { display: block; margin: var(--shu-space-2) 0; }
			.record-steps-bar { display: flex; flex-wrap: wrap; align-items: center; gap: var(--shu-space-2); }
			.record-step-btn {
				display: inline-flex; align-items: center; gap: var(--shu-space-2); padding: var(--shu-space-1) var(--shu-space-4); font-size: var(--shu-font-sm);
				background: var(--shu-bg-input); color: var(--shu-fg); border: var(--shu-border-w) solid var(--shu-border-strong);
				border-radius: var(--shu-radius); cursor: pointer; text-decoration: none;
			}
			.record-step-btn:hover { background: var(--shu-bg-hover); }
			.record-step-btn.act { border-color: var(--shu-accent); font-weight: 500; }
			.record-step-btn.active { ${unsafeCSS(SHU_SOFT_SELECTION_CSS)} }
			.lock-mark { font-size: var(--shu-font-xs); }
			.record-steps-bar > .shu-disclosure { border: 0; padding: 0; margin: 0; }
			.record-steps-bar > .shu-disclosure[open] { flex-basis: 100%; }
			.more-popup { display: flex; flex-direction: column; gap: var(--shu-space-1); padding-block-start: var(--shu-space-2); }
			.group-title { font-size: var(--shu-font-xs); text-transform: uppercase; color: var(--shu-fg-muted); }
			.group-btns { display: flex; flex-wrap: wrap; gap: var(--shu-space-2); }
			.record-step-caller-box { margin-top: var(--shu-space-3); padding: var(--shu-space-3); background: var(--shu-bg-soft); border: var(--shu-border-w) solid var(--shu-border); border-radius: var(--shu-radius); }
			.record-step-outcome {
				display: flex; align-items: center; justify-content: space-between; gap: var(--shu-space-4); margin-top: var(--shu-space-2);
				padding: var(--shu-space-1) var(--shu-space-4); font-size: var(--shu-font-sm); background: var(--shu-bg-info-soft); border: var(--shu-border-w) solid var(--shu-border-info);
				border-radius: var(--shu-radius);
			}
			.outcome-body { display: flex; align-items: center; gap: var(--shu-space-3); flex: 1; }
			.outcome-dismiss { background: none; border: none; font-size: var(--shu-font-lg); cursor: pointer; color: var(--shu-fg-muted); line-height: 1; }
			.outcome-dismiss:hover { color: var(--shu-fg); }
		`,
	];

	#unfollowRegistry?: () => void;
	#links?: Record<string, TCallLink>;
	/** The part of the record a reference named. A link the record offers states that it opens the file there. */
	@property({ attribute: false }) accessor fragment: TFragment | null = null;
	/** The part of a file of a media type at which a link the record offers opens it: the named part, or the page of a revealed passage. */
	@property({ attribute: false }) accessor fileAt: ((mediaType: string) => TFragment | undefined) | undefined = undefined;

	/** What a person opened or pressed, with the record they did so on. */
	@state() private accessor held: TStepsHeld = { of: "" };

	/** What the element holds of the record it shows: nothing where the record it was given since is another. */
	get #shown(): Omit<TStepsHeld, "of"> {
		return this.held.of === this.#recordKey() ? this.held : {};
	}

	/** Holds `change` of the record `of`. A record the element no longer shows changes nothing, as where its call ends after the element was given another. */
	#hold(change: Omit<TStepsHeld, "of">, of = this.#recordKey()): void {
		if (of === this.#recordKey()) this.held = { ...this.#shown, ...change, of };
	}

	set links(value: Record<string, TCallLink> | undefined) {
		this.#links = value;
		this.requestUpdate();
	}

	get links(): Record<string, TCallLink> | undefined {
		return this.#links;
	}

	constructor() {
		super(RecordStepsStateSchema, { label: "", recordId: "", compact: false, moreOpen: false });
	}

	protected override onConnected(): void {
		this.#unfollowRegistry = onStepsChanged(() => this.requestUpdate());
	}

	protected override onDisconnected(): void {
		this.#unfollowRegistry?.();
		this.#unfollowRegistry = undefined;
	}

	summarizeForContext(): TLinkedData | null {
		return null;
	}

	/** The refusal of an address that lacks the record's type or id, which a record's steps are offered by; undefined where it has both. */
	#unaddressed(): TPageRefusal | undefined {
		const { label, recordId } = this.#address();
		return label && recordId ? undefined : unaddressedRecord(unaddressedStepsRefusal(label ? "id" : "type"));
	}

	/** What names the record the element shows, as text. */
	#recordKey(): string {
		const { label, recordId } = this.#address();
		return curieOf({ label, id: recordId });
	}

	#address(): { label: string; recordId: string } {
		return { label: this.getAttribute("label") || this.state.label, recordId: this.getAttribute("record-id") || this.state.recordId };
	}

	/** The steps the record offers, none where its address is refused. */
	#steps(): TRecordStep[] {
		const { label, recordId } = this.#address();
		return this.#unaddressed() === undefined ? recordSteps(label, recordId, this.#links) : [];
	}

	/** The record's steps as its column offers them: each by the link it follows where it follows one, else by its step. */
	offers(): TColumnAction[] {
		return this.#steps().map((step) => {
			const lacks = pageLacks(step);
			const stepKey = normalizeStepKey(step.method);
			const concern = step.rel === undefined ? pageConcern("record-step", stepKey) : pageConcern("entity-offer", step.rel);
			return { concern, label: this.#labelOf(step), title: this.#titleOf(step, lacks), asks: step.asks, locked: lacks !== undefined, press: () => this.#choose(step) };
		});
	}

	render(): TemplateResult {
		const unaddressed = this.#unaddressed();
		if (unaddressed !== undefined) return refusalTpl(unaddressed);
		const steps = this.#steps();
		if (steps.length === 0) return html``;
		if (!this.state.compact) return html`${this.#renderCaller(steps)}${this.#renderOutcome()}`;

		const primary = steps.slice(0, MAX_PRIMARY);
		const more = steps.slice(MAX_PRIMARY);
		const acts = more.filter((s) => s.asks === STEP_ASKS.act);
		const reads = more.filter((s) => s.asks === STEP_ASKS.read);

		return html`
			<div class="record-steps-bar">
				${primary.map((step) => this.#renderStepButton(step))}
				${more.length > 0 ? this.#renderMore(acts, reads) : nothing}
			</div>
			${this.#renderCaller(steps)}
			${this.#renderOutcome()}
		`;
	}

	/** A step's control label: the operation it declares with the record it binds (`operationLabel`), and where it opens a file at a part
	 *  the record names, that part. */
	#labelOf(step: TRecordStep): string {
		const label = operationLabel(step.verb);
		return step.rel !== undefined && this.fragment !== null ? `${label} at ${this.fragment.value}` : label;
	}

	#titleOf(step: TRecordStep, lacks: TAction | undefined): string {
		return lacks === undefined ? step.summary : lockedStepTitle(step.summary, lacks);
	}

	#renderStepButton(step: TRecordStep): TemplateResult {
		const lacks = pageLacks(step);
		const key = stepKeyOf(step);
		const active = this.#shown.activeStep === key;
		const tooltip = this.#titleOf(step, lacks);
		const normalized = normalizeStepKey(key);
		return html`
			<button
				type="button"
				class="record-step-btn entity-step ${step.asks} ${active ? "active" : ""}"
				data-concern=${SHU_CONCERNS["record-step"]}
				data-concern-key=${normalized}
				data-step=${normalized}
				${controlState(ARIA_PARTS.busy, this.#runs(key))}
				title=${tooltip}
				${labelledAs(this.#labelOf(step))}
				${descriptionOf(tooltip)}
				@click=${() => this.#choose(step)}
			>
				${lacks === undefined ? nothing : html`<span class="lock-mark" ${decorative()}>${ICON_LOCKED}</span>`}
				<span class="btn-text">${this.#labelOf(step)}</span>
			</button>
		`;
	}

	#renderMore(acts: TRecordStep[], reads: TRecordStep[]): TemplateResult {
		return disclosure(
			"More actions",
			html`<div class="more-popup">
					${
						acts.length > 0
							? html`
							<div class="group-title">acts</div>
							<div class="group-btns">${acts.map((step) => this.#renderStepButton(step))}</div>
						`
							: nothing
					}
					${
						reads.length > 0
							? html`
							<div class="group-title">reads</div>
							<div class="group-btns">${reads.map((step) => this.#renderStepButton(step))}</div>
						`
							: nothing
					}
				</div>`,
			this.state.moreOpen,
			{ count: acts.length + reads.length, onToggle: (moreOpen) => this.setState({ moreOpen }), concern: pageConcern("record-steps-more") },
		);
	}

	/** The call of each step a press runs at once, by its record and the step's key, whose control is busy until the call ends, so a second press is refused where
	 *  it would run a step twice. */
	readonly #calls = new Map<string, StepCallController>();

	#callKey(stepKey: string): string {
		return JSON.stringify([this.#recordKey(), stepKey]);
	}

	#runs(stepKey: string): boolean {
		return this.#calls.get(this.#callKey(stepKey))?.calling === true;
	}

	#choose(step: TRecordStep): void {
		const key = stepKeyOf(step);
		if (this.#runs(key)) {
			// X-DECISION: a press while the step runs is refused with the step's own call as its remedy, since the step is what the person
			// presses again once it ends, and the step's pane states what it takes.
			this.#hold({ outcome: { step, refusal: { error: `${step.verb} is still running`, remedy: { do: REMEDY.call, step: step.method } } } });
			return;
		}

		// A step that runs at once on a press: a read the record fills, or a call that states it runs at once.
		if (step.invoke === CALL_INVOKE.direct) {
			const of = this.#recordKey();
			const call = new StepCallController(this, (outcome) => this.#pressEnded(step, call, outcome, of));
			this.#calls.set(this.#callKey(key), call);
			void call.call(step.method, pressedParams(step, {}, `${step.verb}, run at once,`), pageConcern("record-step", normalizeStepKey(key)));
			return;
		}

		// A step the page may not call takes no form: its press states the action it lacks, with the request of that action as its remedy.
		const lacks = pageLacks(step);
		if (lacks !== undefined) {
			this.#hold({ activeStep: undefined, outcome: { step, refusal: lacksActionCallRefused(step.method, lacks) } });
			return;
		}

		this.#hold({ outcome: undefined, activeStep: this.#shown.activeStep === key ? undefined : key });
	}

	/** Shows what the call of a press returned, or why it was refused, and opens the file or the pane a result names. */
	#pressEnded(step: TRecordStep, call: StepCallController, outcome: TCallOutcome<unknown>, of: string): void {
		this.#hold({ outcome: { step, call } }, of);
		if (!outcome.ok) return;
		dispatchAffordanceFromResponse(outcome.value);
		if (step.asks === STEP_ASKS.act) return this.#onStepSuccess(step, outcome.value, of);
		try {
			this.#openFile(outcome.value);
		} catch (err) {
			this.#hold({ outcome: { step, refusal: refusalOf(err) } }, of);
		}
	}

	/** Opens the file `result` sends, where it sends one. A file a browser shows as it is opens in a tab of its own at the part the record names; a file
	 *  of another type is saved under its name, since a browser runs a page of that type with this page's origin. */
	#openFile(result: unknown): void {
		const parsedFile = SentFileSchema.safeParse(result);
		if (!parsedFile.success) return;
		const { name, file } = parsedFile.data;
		const blob = fileDataBlob(file);
		if (!viewedInBrowser(blob.type)) return saveFile(blob, name);
		const at = this.fileAt?.(blob.type);
		if (at) assertFragmentReads(at, blob.type);
		showFile(blob, name, at?.value);
	}

	#renderCaller(steps: TRecordStep[]): TemplateResult | typeof nothing {
		const { activeStep } = this.#shown;
		if (!activeStep) return nothing;

		const step = steps.find((s) => stepKeyOf(s) === activeStep);
		if (!step) return nothing;

		const params = step.params === undefined ? {} : step.params;
		const of = this.#recordKey();
		return html`
			<div class="record-step-caller-box">
				<shu-step-caller
					step=${step.method}
					params=${JSON.stringify(params)}
					?inline=${step.invoke === CALL_INVOKE.inline}
					verb=${step.verb}
					.fills=${step.waypointFills}
					@step-success=${(e: CustomEvent<unknown>) => {
						// The record's steps report each success once, in their own event, whether a form or a press made the call.
						e.stopPropagation();
						this.#hold({ activeStep: undefined }, of);
						this.#onStepSuccess(step, e.detail, of);
					}}
					@step-cancel=${() => this.#hold({ activeStep: undefined }, of)}
				></shu-step-caller>
			</div>
		`;
	}

	#onStepSuccess(step: TRecordStep, result: unknown, of: string): void {
		this.#hold({ outcome: { step, path: step.asks === STEP_ASKS.read ? undefined : seqPathOf(result) } }, of);
		this.dispatchEvent(new CustomEvent(SHU_EVENT.STEP_SUCCESS, { bubbles: true, composed: true, detail: result }));
	}

	#renderOutcome(): TemplateResult | typeof nothing {
		const { outcome } = this.#shown;
		if (outcome === undefined || outcome.call?.calling === true) return nothing;
		const { step, call, path, refusal } = outcome;
		const refused = refusal !== undefined ? refusalTpl(refusal) : call === undefined ? nothing : callRefusalTpl(call);
		return html`
			<div class="record-step-outcome" data-concern=${SHU_CONCERNS["record-step-outcome"]}>
				<div class="outcome-body">${refused === nothing ? passedStatementTpl(step.verb, { method: step.method, path }) : refused}</div>
				<button type="button" class="outcome-dismiss" title="Dismiss" @click=${this.#dismissOutcome}>×</button>
			</div>
		`;
	}

	#dismissOutcome = (): void => {
		this.#hold({ outcome: undefined });
	};
}

defineElement(SHU_TAG.RECORD_STEPS, ShuRecordSteps);
