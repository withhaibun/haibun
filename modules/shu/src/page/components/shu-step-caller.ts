/**
 * <shu-step-caller>: a step's form, its call, and what the call returned. The form reads the step's pattern as a sentence,
 * with an input for each parameter its input schema declares; a press of its run control validates the values against the
 * schema the server holds, calls the step, and shows the result by the step's output schema, or its refusal.
 *
 * Attributes:
 *   step: the method of the step the form calls
 *   call-index: the caller's number among the callers of its step, which the keys of its page targets carry
 *   auto: the form calls the step when it connects, without showing its inputs
 *   params: JSON of fixed parameters, which the form shows and merges with its values. A fixed statement that holds
 *     placeholders, such as a waypoint's outcome, shows as its sentence with an input for each placeholder, and the call
 *     states the statement with each input's term.
 *
 * A parameter whose domain declares a preview shows, under its input, the first `PREVIEW_BOUND` items the preview's read returns
 * for the term the input holds, read again once a reader stops typing. A parameter that takes a list of texts, such as the lines of a
 * declaration, takes one item a line. A value a schema lists is chosen from its list, and a record is picked by its title from the records of its
 * type, whichever parameter, field or relation takes it (`derivations/form-schema.ts`, `value-picker.ts`). The data of a record takes the fields its
 * type's schema states, and the relations its type declares beside them as a reader adds each. A refusal whose remedy is an edit of one of the
 * form's inputs marks that input and focuses it.
 */
import { instructed } from "@haibun/core/lib/domains/refusal-terms.js";
import { pageConcern, SHU_CONCERNS, stepCallKey } from "../../domains/concern-targets.js";
import { ARIA_PARTS } from "../../domains/aria.js";
import { controlState, liveStatus, descriptionOf, labelledAs, roleOf } from "./accessible-attributes.js";
import { describedWithContract } from "@haibun/core/lib/contract.js";
import { html, css, nothing, unsafeCSS, type TemplateResult } from "lit";
import * as z from "zod";
import { property, state } from "lit/decorators.js";
import type { TStepDefinition } from "@haibun/core/lib/step-discovery.js";
import type { TEntailment } from "@haibun/core/lib/records/domains/claim.js";
import { JsonObjectTextSchema, RecordSchema, RecordsSchema } from "@haibun/core/lib/domains/json-text.js";
import { itemAt, valueAt } from "@haibun/core/lib/domains/item-at.js";
import { takesOneStatement } from "@haibun/core/lib/domains/domains.js";
import { phraseParts } from "@haibun/core/lib/steps/domains/phrase.js";
import { lineOfCall } from "@haibun/core/lib/steps/derivations/named-vars.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { refusalOf } from "../derivations/refusal.js";
import { TRACE_SEQ_PATH, TracedSchema, VERDICT } from "@haibun/core/lib/domains/protocol.js";
import {
	ADD_RELATION_LABEL,
	ADD_ROW_LABEL,
	CALL_OUTCOME,
	CANCEL_LABEL,
	DISMISS_LABEL,
	REMOVE_ROW_LABEL,
	RERUN_LABEL,
	RUN_LABEL,
	SHU_ATTR,
	SHU_EVENT,
	SHU_TAG,
} from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { catalog } from "../controllers/catalog-controller.js";
import { RecordOptionsController } from "../controllers/record-options-controller.js";
import { StepCallController } from "../controllers/step-call-controller.js";
import { FIELD_REQUIRED, invalidInput, invalidInputSaid, unfilledSaid, validateStepInput, type TFieldError } from "../derivations/step-input.js";
import {
	INPUT_KIND,
	PAIR,
	PATH_SEPARATOR,
	choicesOf,
	inputKindOf,
	itemsOf,
	onlyRecordType,
	paramsFromValues,
	pathBelow,
	propertiesOf,
	recordKeys,
	resolved,
	rowsShown,
	splitPath,
	startValues,
	takesJson,
	textOf,
	anyValueType,
	unchosenTypes,
	valuesOfRecord,
	withoutRow,
	fixedAs,
	type TInputProperty,
	type TInputSchema,
} from "../derivations/step-form.js";
import { formSchemaOf, type TFormStated, type TFormStep } from "../derivations/form-schema.js";
import { normalizeStepKey } from "../derivations/steps.js";
import { prettifyGwta } from "@haibun/core/lib/step-discovery.js";
import { dispatchAffordanceFromResponse } from "../controllers/affordance-dispatch.js";
import { revealInDocument } from "./reveal.js";
import type { TPageRefusal } from "../domains/refusal.js";
import { ariaFlag, ShuElement, EmptyStateSchema, type TLinkedData } from "./shu-element.js";
import { jsonTpl } from "./json-disclosure.js";
import { SHU_METADATA_CSS, disclosure, shuBaseStyles } from "./styles.js";
import { stateBadgeTpl } from "./state-badge.js";
import { fieldRef, recordRef, typeRef } from "./shu-ref.js";
import { productsViewOf } from "../derivations/step-products.js";
import { individualRemedy } from "@haibun/core/lib/domains/references.js";
import { REMEDY } from "@haibun/core/lib/rpc-wire.js";
import { ShuCombobox } from "./shu-combobox.js";
import { choiceTpl, recordTpl, type TPickerControl } from "./value-picker.js";
import "./shu-field.js";
import { whyOfPathTpl } from "./why.js";
import { callRefusalTpl, refusalTpl } from "./load-renders.js";
import { waitingInLineTpl } from "./empty-state.js";
import "./shu-record-steps.js";
import { DOMAIN_TEXT } from "@haibun/core/lib/domains/domains.js";
import { PREVIEW_BOUND, type TDomainPreview } from "@haibun/core/lib/domains/domain-preview.js";
import { LIMITED_TO_METHOD } from "@haibun/core/lib/step-discovery.js";
import { findDomain, findStep } from "../controllers/registry-controller.js";
import { followLink } from "../controllers/read-controller.js";
import { ClockController } from "../controllers/clock-controller.js";
import { OfferedSteps } from "../controllers/pane-access-controller.js";
import { stepControl } from "./step-control.js";
import { reads } from "../domains/links.js";
import type { TCallOutcome } from "../pipelines/call-step.js";
import { filledCall, oneOpenInput } from "../derivations/record-steps.js";
import type { TCallLink, TWaypointFills } from "@haibun/core/lib/domains/call-links.js";
import { isEntered } from "../domains/keys.js";
import { optionTpl } from "./option.js";
import { keyed } from "lit/directives/keyed.js";
import { ifDefined } from "lit/directives/if-defined.js";
import { SHU_SYMBOLS } from "../../domains/symbols.js";

/** A parameter of a pattern: `{name}` or `{name: domain}`. */
const PARAM = /\{(\w+)(?::\s*[^}]*)?\}/g;

/** The milliseconds after a reader's last keystroke in an input at which the form reads the input's preview. */
const PREVIEW_AFTER_MS = 300;

/** What an empty input shows: what its schema describes the field as, or `named` where the schema doesn't describe it. */
const describedAs = (prop: TInputProperty | undefined, named: string): string => prop?.description ?? named;

/** Whether the input `name` states the field at `path`, holds it, as the lines of a list hold each item, or is one of the inputs that state it. */
const statesField = (name: string, path: string): boolean => name === path || path.startsWith(pathBelow(name, "")) || name.startsWith(pathBelow(path, ""));

/** Returns the refused fields' causes, by field. */
function collectFieldErrors(errs: TFieldError[]): Record<string, string> {
	const out: Record<string, string> = {};
	for (const e of errs) out[e.field] = out[e.field] === undefined ? e.message : `${out[e.field]}; ${e.message}`;
	return out;
}

/** The steps of the record a value states by its type and its id, where the value states both. Any other value renders an empty template. */
function recordStepsOf(data: unknown): TemplateResult | typeof nothing {
	if (typeof data !== "object" || data === null || Array.isArray(data)) return nothing;
	const obj = data as Record<string, unknown>;
	const label = typeof obj["@type"] === "string" ? obj["@type"] : obj._type;
	const id = typeof obj.id === "string" ? obj.id : obj["@id"];
	if (typeof label !== "string" || label === "" || typeof id !== "string" || id === "") return nothing;
	return html`<shu-record-steps compact label=${label} record-id=${id} .links=${obj._links as Record<string, TCallLink> | undefined}></shu-record-steps>`;
}

/** Products by their domain, as the step form presents them: the summary as the heading with the domain and the records the call
 *  is of and about as links, the verdict the call states, the fields that hold one value, and the structures, which a disclosure
 *  holds. A call that returned proved its statement, so the verdict is proved where the products don't state another. A field whose
 *  declared media is markdown, and the products' description where the domain declares it so, render through `<shu-markdown>`. */
export const productsTpl = (step: string, key: string, result: unknown): TemplateResult => {
	const view = productsViewOf(result);
	const { domain, summary, description, record, about, fields, structures } = view;
	const verdict = view.verdict ?? VERDICT.proved;
	const badge = stateBadgeTpl({
		badge: { state: verdict, derivation: record === undefined ? { do: REMEDY.call, step } : individualRemedy(record) },
		concern: { concern: SHU_CONCERNS["step-verdict"], key },
		sentence: summary === undefined ? `${step} returned` : `${step} returned ${summary}`,
		about: record ?? null,
	});
	const related = [
		domain === undefined ? nothing : typeRef(domain),
		about === undefined ? nothing : recordRef(about, `about ${about.id}`),
		record === undefined ? nothing : recordRef(record, "the step's record"),
	];
	return html`<div class="products" data-concern=${SHU_CONCERNS["step-success"]} data-concern-key=${key}>
		<h4 class="products-heading">${summary === undefined ? step : summary}</h4>
		<div class="products-about">${badge}${related}</div>
		${description === undefined ? nothing : html`<p class="description">${domain === undefined ? description : fieldRef(domain, "description", description)}</p>`}
		${fields.length === 0 ? nothing : html`<dl>${fields.map(({ name, value }) => html`<dt>${name}</dt><dd>${domain === undefined ? value : fieldRef(domain, name, value)}</dd>`)}</dl>`}
		${Object.keys(structures).length === 0 ? nothing : disclosure("Details", jsonTpl(structures), false, { concern: { concern: SHU_CONCERNS["step-details"], key } })}
	</div>`;
};

export class ShuStepCaller extends ShuElement<typeof EmptyStateSchema> {
	/** A form doesn't contribute to a conversation's context; what its call returned does, through the step's products. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	static styles = [
		shuBaseStyles,
		css`
			.products { display: grid; gap: var(--shu-space-2); }
			.description { margin: 0; ${unsafeCSS(SHU_METADATA_CSS)} }
			.products-heading { margin: 0; font-size: var(--shu-font-md); color: var(--shu-fg); }
			.products-about { ${unsafeCSS(SHU_METADATA_CSS)} display: flex; flex-wrap: wrap; gap: var(--shu-space-3); align-items: center; }
			.rows-input, .row-input, .composite-input { display: inline-flex; flex-wrap: wrap; gap: var(--shu-space-2); align-items: center; }
			table { width: 100%; border-collapse: collapse; font-size: var(--shu-font-md); }
			th, td { text-align: left; padding: var(--shu-space-2) var(--shu-space-4); border-bottom: var(--shu-border-w) solid var(--shu-border); }
			th { font-weight: normal; color: var(--shu-fg-muted); border-bottom-width: 2px; border-bottom-color: var(--shu-border-strong); }
			ul { list-style: none; padding: 0; }
			ul li { padding: var(--shu-space-1) 0; border-bottom: var(--shu-border-w) solid var(--shu-border); }
			.step-sentence { display: flex; flex-wrap: wrap; align-items: center; gap: var(--shu-space-2) var(--shu-space-3); line-height: 1.6; padding: var(--shu-space-1) 0; }
			.step-text { color: var(--shu-fg-muted); white-space: nowrap; }
			.step-fixed { font-weight: 500; white-space: nowrap; }
			.inline-input, .inline-select { font: inherit; width: auto; }
			.dismiss-btn { float: right; }
			.entailment { ${unsafeCSS(SHU_METADATA_CSS)} }
			form.inline { display: flex; flex-direction: column; gap: var(--shu-space-2); }
			form.inline textarea, form.inline input { font: inherit; width: 100%; box-sizing: border-box; }
			.inline-controls { display: flex; justify-content: flex-end; gap: var(--shu-space-2); }
			.field-error { display: inline-block; color: var(--shu-error); font-size: var(--shu-font-sm); margin-left: var(--shu-space-1); }
			.value-type { ${unsafeCSS(SHU_METADATA_CSS)} margin-left: var(--shu-space-1); }
			.lines-input { font: inherit; flex-basis: 100%; box-sizing: border-box; }
			.step-sentence > shu-field:has(.lines-input) { flex-basis: 100%; }
			.preview { flex-basis: 100%; ${unsafeCSS(SHU_METADATA_CSS)} }
			[aria-invalid="true"] { outline: var(--shu-border-w) solid var(--shu-error); }
		`,
	];

	@property() accessor step = "";
	@property({ attribute: "call-index" }) accessor callIndex = "0";
	@property({ type: Boolean }) accessor auto = false;
	@property() accessor params = "";
	/** Whether the form is the step's one open input in place, sent by a control that names `verb`, as a record's step a reader fills
	 *  where the record shows. */
	@property({ type: Boolean }) accessor inline = false;
	/** The step's verb, which names an inline form's send control. */
	@property() accessor verb = "";
	/** Where the fixed parameters state a waypoint's call, the placeholders of the call the inline form and the press fill. */
	@property({ attribute: false }) accessor fills: TWaypointFills | undefined = undefined;
	/** The calls of the same step that the form makes after its own, each with the input a reader filled, as where several records are tagged at once. */
	@property({ attribute: false }) accessor others: ReadonlyArray<Pick<TCallLink, "params" | "waypointFills">> = [];
	/** The calls the form has yet to make, the one under way or refused first. */
	#left: ReadonlyArray<Record<string, unknown>> = [];
	/** The calls made before one was refused, each as its JSON text. Sent again, the form makes the others alone. */
	readonly #made = new Set<string>();
	/** The fields of a record's data that the call can state, where the link the form follows lists them. */
	@property({ attribute: false }) accessor fields: readonly string[] | undefined = undefined;
	/** The values its inputs start with, by parameter, each a term a statement gave it, which a reader changes before the call. */
	@property({ attribute: false }) accessor values: Record<string, string> = {};
	/** What the claim a reader typed checks, as the instance states it: its reasoning task, the entailment K ⊨ axiom, its
	 *  Manchester frame where one states it, and the entailment in DL notation. */
	@property({ attribute: false }) accessor entailment: TEntailment | undefined = undefined;

	readonly #call = new StepCallController(this, (outcome) => void this.#ended(outcome));
	readonly #clock = new ClockController(this);
	readonly #offered = new OfferedSteps(this, () => this.pane);
	@state() private accessor definition: TStepDefinition | undefined = undefined;
	/** Why the form doesn't show, where the page refused its step or its fixed parameters. */
	@state() private accessor unshown: TPageRefusal | undefined = undefined;
	/** The values the form last held, by input name, so a form drawn again keeps them. */
	@state() private accessor formValues: Record<string, string> = {};
	/** The number of rows each list of objects, and each record, holds, by the path of its input. */
	@state() private accessor rows: Record<string, number> = {};
	/** The records the form's pickers offer, by their type. */
	readonly #records = new RecordOptionsController(this);
	/** The count of rows removed, which draws the rows of every list again, so each input holds the value of the row it now states. */
	#removals = 0;
	/** What each preview's read returned for the term it read, by parameter. */
	@state() private accessor previews: Record<string, { term: string; outcome: TCallOutcome<unknown> }> = {};
	/** The term each parameter's preview reads last, by parameter, so a read that returns after a later one isn't shown. */
	readonly #previewTerms = new Map<string, string>();

	constructor() {
		super(EmptyStateSchema);
	}

	/** Whether the form has called its step, or refused its values. */
	get executed(): boolean {
		return this.#call.executed;
	}

	/** Whether the form neither called its step nor refused its values, so removing it loses no call or result. */
	get uncalled(): boolean {
		return !this.#call.executed && !this.#call.calling;
	}

	/** The step's definition, which `what` reads. Throws before the form reads it. */
	#definitionFor(what: string): TStepDefinition {
		if (this.definition === undefined) throw new Error(`<shu-step-caller> can't handle ${what} of ${this.step} yet: the step's definition hasn't loaded`);
		return this.definition;
	}

	/** The fixed parameters the `params` attribute states. Throws for text that isn't a JSON object. */
	get #fixed(): Record<string, unknown> {
		if (this.params === "") return {};
		const parsed = JsonObjectTextSchema.safeParse(this.params);
		if (!parsed.success) throw new Error(`the params attribute of <shu-step-caller> isn't a JSON object: ${this.params}`);
		return parsed.data;
	}

	/** The fixed statements that hold placeholders, by parameter. The form fills each placeholder before the call. */
	#phrases(desc: TStepDefinition): Map<string, string> {
		const phrases = new Map<string, string>();
		for (const [param, value] of Object.entries(this.#fixed))
			if (takesOneStatement(desc.paramDomains[param]) && typeof value === "string" && phraseParts(value).length > 0) phrases.set(param, value);
		return phrases;
	}

	protected override onConnected(): void {
		if (this.definition !== undefined) return;
		void this.#open();
	}

	async #open(): Promise<void> {
		if (this.step === "") throw new Error("<shu-step-caller> has no step to call. Set its step attribute to the step's method.");
		try {
			const definition = await this.#call.definitionOf(this.step);
			this.#startWith(definition);
			this.definition = definition;
			for (const [param, term] of Object.entries(this.formValues)) void this.#readPreview(definition, param, term);
		} catch (err) {
			this.unshown = refusalOf(err);
			return;
		}
		if (this.auto) await this.callStep({});
	}

	/** Starts the form's inputs with its `values`, each parameter's by what its schema states (`startValues`). Throws for a value that isn't what the
	 *  parameter takes. */
	#startWith(desc: TStepDefinition): void {
		// The type a parameter states settles what the parameters that follow from it take, so the form holds it before it reads their values.
		const typeParams = [...Object.values(desc.recordData ?? {}), ...Object.values(desc.recordIds ?? {})];
		this.formValues = { ...this.formValues, ...Object.fromEntries(Object.entries(this.values).filter(([param]) => typeParams.includes(param))) };
		const { properties } = this.#schemaOf(desc);
		const starts = Object.entries(this.values).map(([param, value]) => startValues(param, properties?.[param], value));
		this.formValues = Object.assign({}, this.formValues, ...starts.map(({ values }) => values));
		this.rows = Object.assign({}, this.rows, ...starts.map(({ rows }) => rows));
	}

	/** The schema of the step's form, by the types the fixed parameters and the form's values state, and the fields of the data it starts with, while the
	 *  form states the type that data is of. */
	#schemaOf(desc: TStepDefinition): TInputSchema {
		const fixed = this.#fixed;
		const typeOf = (param: string): string | undefined => {
			const type = param in fixed ? fixed[param] : this.formValues[param];
			return typeof type === "string" && type !== "" ? type : undefined;
		};
		const fieldsOf = (param: string): string[] => {
			const [typeParam, data] = [desc.recordData?.[param], this.values[param]];
			const started = typeParam !== undefined && data !== undefined && (this.values[typeParam] ?? typeOf(typeParam)) === typeOf(typeParam);
			return started ? Object.keys(JsonObjectTextSchema.parse(data)) : [];
		};
		const { fields } = this;
		const stepNamed = (method: unknown): TFormStep | undefined => {
			const named = typeof method === "string" ? findStep(method) : undefined;
			return named === undefined ? undefined : { ...named, inputSchema: named.inputSchema as TInputSchema };
		};
		/** What the form states of the arguments at `path`: the type a fixed argument or an input of them names, and no data they start with. */
		const below = (path: string): TFormStated => ({
			typeOf: (param) => {
				const type = param in this.#fixedAt(path) ? this.#fixedAt(path)[param] : this.formValues[pathBelow(path, param)];
				return typeof type === "string" && type !== "" ? type : undefined;
			},
			fieldsOf: () => [],
			fields,
			stepOf: (param) => stepNamed(this.#fixedAt(path)[param]),
			below: (param) => below(pathBelow(path, param)),
		});
		return formSchemaOf({ ...desc, inputSchema: desc.inputSchema as TInputSchema }, catalog().concerns, {
			typeOf,
			fieldsOf,
			fields,
			stepOf: (param) => stepNamed(fixed[param]),
			below,
		});
	}

	/** The fixed parameters of the object at `path`: those the form shows and doesn't ask for. */
	#fixedAt(path: string): Record<string, unknown> {
		const held = path.split(PATH_SEPARATOR).reduce<unknown>((within, segment) => RecordSchema.safeParse(within).data?.[segment], this.#fixed);
		return RecordSchema.safeParse(held).data ?? {};
	}

	/** Assembles the step's parameters from the form's values, validates them against its input schema, and calls the
	 *  step. A value that doesn't parse, or a field the schema refuses, refuses the form's values without a call. */
	async callStep(values: Record<string, string>): Promise<void> {
		const desc = this.#definitionFor("a call");
		this.formValues = { ...values };
		const schema = this.#schemaOf(desc);
		const params = RecordSchema.parse(fixedAs({ type: "object", ...schema }, this.#fixed));
		const phrases = this.#phrases(desc);
		const terms = new Map<string, Record<string, string>>([...phrases.keys()].map((param) => [param, {}]));
		const entered: Record<string, string> = {};
		for (const [key, value] of Object.entries(values)) {
			const [parent, sub] = splitPath(key);
			const phraseTerms = terms.get(parent);
			if (phraseTerms === undefined) entered[key] = value;
			else phraseTerms[sub] = value;
		}
		try {
			// An input a fixed parameter also states adds its fields to the fixed parameter's.
			for (const [param, built] of Object.entries(paramsFromValues(entered, schema))) {
				const fixed = RecordSchema.safeParse(params[param]);
				const fields = RecordSchema.safeParse(built);
				params[param] = fixed.success && fields.success ? { ...fixed.data, ...fields.data } : built;
			}
		} catch (err) {
			return this.#refuseInput(desc.method, invalidInput(errorDetail(err)), {});
		}
		const unfilled: Record<string, string> = {};
		for (const [param, phrase] of phrases) {
			const phraseTerms = valueAt(terms, param, "the terms of a fixed statement");
			for (const { name } of phraseParts(phrase)) if (phraseTerms[name] === undefined) unfilled[`${param}.${name}`] = FIELD_REQUIRED;
			params[param] = lineOfCall(phrase, phraseTerms);
		}
		for (const path of unchosenTypes(entered, schema)) unfilled[path] = FIELD_REQUIRED;
		if (Object.keys(unfilled).length > 0) return this.#refuseInput(desc.method, unfilledSaid(Object.keys(unfilled)), unfilled);
		// The schema is the one the server exposes through the step's definition, so the form states each field's cause before a call.
		const fieldErrors = validateStepInput(params, schema as Parameters<typeof validateStepInput>[1]);
		if (fieldErrors.length > 0) return this.#refuseInput(desc.method, invalidInputSaid(fieldErrors), collectFieldErrors(fieldErrors));
		await this.#send(desc.method, params);
	}

	/** Calls `method` with `params`, unless a call is under way. */
	#send(method: string, params: Record<string, unknown>): Promise<void> {
		return this.#call.call(method, params, pageConcern("step-call", this.#concernKey()));
	}

	/** Makes the next of the calls the form holds. After the last of them, and where one is refused, states what the call returned or why it was refused, and reveals the form where it stays on the page. */
	async #ended(outcome: TCallOutcome<unknown>): Promise<void> {
		if (outcome.ok) {
			const [made, next] = this.#left;
			this.#left = this.#left.slice(1);
			if (next !== undefined) {
				this.#made.add(JSON.stringify(made));
				return this.#send(this.step, next);
			}
			this.#made.clear();
		}
		if (outcome.ok) dispatchAffordanceFromResponse(outcome.value, this);
		// U-DECISION: the event carries the whole refusal, so a view that shows it in place of the form offers the same remedy.
		const [said, detail] = outcome.ok ? [SHU_EVENT.STEP_SUCCESS, outcome.value] : [SHU_EVENT.STEP_ERROR, outcome.refusal];
		this.dispatchEvent(new CustomEvent(said, { bubbles: true, composed: true, detail }));
		await this.updateComplete;
		[...this.renderRoot.querySelectorAll<HTMLElement>("[name]")].find((input) => this.#corrects(input.getAttribute("name") ?? ""))?.focus();
		// A view that closes the form at the call's end, as a record's steps do, has removed it from the page, so it reveals itself only while connected.
		if (this.isConnected && this.closest(SHU_TAG.ACTIVITY_HISTORY) === null) {
			revealInDocument(this, { behavior: "smooth", block: "nearest", inline: "nearest" });
		}
	}

	#refuseInput(method: string, error: string, fieldErrors: Record<string, string>): void {
		if (this.#call.calling) return;
		const refusal: TPageRefusal = { error, remedy: instructed("correct the values of the form, and call the step again") };
		this.#call.refuseInput(method, pageConcern("step-call", this.#concernKey()), refusal, fieldErrors);
		this.dispatchEvent(new CustomEvent(SHU_EVENT.STEP_ERROR, { bubbles: true, composed: true, detail: refusal }));
	}

	/** The form's values, by input name. */
	#valuesOf(form: HTMLFormElement): Record<string, string> {
		const values: Record<string, string> = {};
		for (const input of form.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | ShuCombobox>("[name]")) {
			const value = input instanceof ShuCombobox ? input.entered : input.value;
			if (value !== "") values[input.getAttribute("name") ?? ""] = value;
		}
		return values;
	}

	/** The form that holds the control of an event. */
	#formOf({ currentTarget }: Event): HTMLFormElement {
		const form = (currentTarget as HTMLElement).closest("form");
		if (form === null) throw new Error("a control in <shu-step-caller> isn't inside its form");
		return form;
	}

	/** A choice draws what follows from it, such as the fields of the type it states. The input it leaves empty, where it names one, held the id of a
	 *  record of the type chosen before. */
	#onChosen =
		(leaves?: string) =>
		(e: Event): void => {
			const values = this.#valuesOf(this.#formOf(e));
			this.formValues = Object.fromEntries(Object.entries(values).filter(([name]) => name !== leaves));
		};

	/** An inline input grows as a reader types. */
	#resize = (e: Event): void => {
		const input = e.target as HTMLInputElement;
		input.size = Math.max(input.value.length, input.placeholder.length, 4) + 1;
	};

	/** The preview the domain of `param` declares, where it declares one. */
	#previewOf(desc: TStepDefinition, param: string): TDomainPreview | undefined {
		const domain = desc.paramDomains[param];
		return domain === undefined ? undefined : findDomain(domain)?.ui?.preview;
	}

	/** Reads the preview of `param` for the term its input holds, once a reader stops typing. */
	#onPreviewed =
		(param: string) =>
		(e: Event): void => {
			this.#resize(e);
			const term = (e.target as HTMLInputElement).value;
			this.#clock.trailing(`preview-${param}`, PREVIEW_AFTER_MS, () => void this.#readPreview(this.#definitionFor("a preview"), param, term));
		};

	/** Reads the first `PREVIEW_BOUND` items the preview of `param` returns for `term`, where its domain declares one. An empty term
	 *  removes the preview. A read that returns after a read of a later term isn't shown. */
	async #readPreview(desc: TStepDefinition, param: string, term: string): Promise<void> {
		const preview = this.#previewOf(desc, param);
		if (preview === undefined) return;
		this.#previewTerms.set(param, term);
		if (term.trim() === "") {
			const { [param]: _removed, ...kept } = this.previews;
			this.previews = kept;
			return;
		}
		const read = { method: preview.method, params: { [preview.param]: term } };
		const outcome = await followLink(reads(LIMITED_TO_METHOD, { count: PREVIEW_BOUND, statement: read }), `the preview of ${param} in ${this.step}`, z.unknown());
		if (this.#previewTerms.get(param) === term) this.previews = { ...this.previews, [param]: { term, outcome } };
	}

	/** What the preview of `param` read, by the output schema of its read, or its refusal. */
	#previewTpl(desc: TStepDefinition, param: string): TemplateResult | typeof nothing {
		const preview = this.#previewOf(desc, param);
		const shown = this.previews[param];
		if (preview === undefined || shown === undefined) return nothing;
		const { outcome } = shown;
		const outputSchema = findStep(preview.method)?.outputSchema;
		const body = !outcome.ok ? refusalTpl(outcome.refusal) : outputSchema === undefined ? jsonTpl(outcome.value) : this.#bySchema(outcome.value, outputSchema);
		return html`<div class="preview" ${liveStatus(`The first ${PREVIEW_BOUND} of ${shown.term}`)} data-concern=${SHU_CONCERNS["step-preview"]} data-concern-key=${this.#concernKey(param)}>${body}</div>`;
	}

	/** Whether an edit remedy of the call's refusal names what the input `name` states, which the reader corrects. A step that takes a record's data
	 *  refuses one of the record's fields by the field's own name. */
	#corrects(name: string): boolean {
		const remedy = this.#call.refusal?.remedy;
		if (remedy?.do !== REMEDY.edit) return false;
		const { field } = remedy;
		return [field, ...Object.keys(this.definition?.recordData ?? {}).map((data) => pathBelow(data, field))].some((path) => statesField(name, path));
	}

	/** The key of this form's part as its page target states it: the call's prefix, and `part` after a hyphen where it states one. A part
	 *  of a path states it with hyphens, since haibun's variable resolver reads `foo.bar` as a path. */
	#concernKey(part?: string): string {
		const prefix = stepCallKey(normalizeStepKey(this.step), this.callIndex);
		return part === undefined ? prefix : `${prefix}-${part.replaceAll(PATH_SEPARATOR, "-")}`;
	}

	/** The error of what the input `name` states, or of an item it holds. */
	#fieldError(name: string): TemplateResult | typeof nothing {
		const errors = Object.entries(this.#call.fieldErrors).flatMap(([field, error]) => (statesField(name, field) ? [error] : []));
		return errors.length === 0
			? nothing
			: html`<span class="field-error" data-concern=${SHU_CONCERNS["field-error"]} data-concern-key=${this.#concernKey(name)}>${errors.join("; ")}</span>`;
	}

	#textInput(name: string, testName: string, placeholder: string, type: "text" | "number", onInput: (e: Event) => void = this.#resize): TemplateResult {
		const saved = this.formValues[name] ?? "";
		return html`<input type=${type} name=${name} class="inline-input" placeholder=${placeholder} .value=${saved} size=${Math.max(saved.length, placeholder.length, 4)} ${controlState("invalid", this.#corrects(name))} data-concern=${SHU_CONCERNS["step-input"]} data-concern-key=${this.#concernKey(testName)} @input=${onInput} />${this.#fieldError(name)}`;
	}

	/** Holds what a reader types into a field of any value, whose type the form states. */
	#onAnyValue =
		(path: string, onInput: (e: Event) => void = this.#resize) =>
		(e: Event): void => {
			onInput(e);
			this.formValues = { ...this.formValues, [path]: (e.target as HTMLInputElement).value };
		};

	/** The type of value the form takes what the field at `path` holds as, where it holds anything. */
	#valueTypeTpl(path: string): TemplateResult | typeof nothing {
		const entered = this.formValues[path] ?? "";
		return entered === ""
			? nothing
			: html`<span class="value-type" data-concern=${SHU_CONCERNS["value-type"]} data-concern-key=${this.#concernKey(path)}>${anyValueType(entered)}</span>`;
	}

	/** The input of a list of texts, one item a line. */
	#linesInput(name: string, placeholder: string): TemplateResult {
		const saved = this.formValues[name] ?? "";
		return html`<textarea name=${name} class="lines-input" placeholder=${placeholder} rows=${Math.max(saved.split("\n").length, 2)} .value=${saved} ${controlState("invalid", this.#corrects(name))} data-concern=${SHU_CONCERNS["step-input"]} data-concern-key=${this.#concernKey(name)}></textarea>${this.#fieldError(name)}`;
	}

	/** An input under its visible name, the declared name of its parameter or field, which links to the term its type declares (WCAG 2.2, success criterion
	 *  3.3.2). The input's empty text states what it takes, and the name stays as the reader types. */
	#named(label: string, input: unknown, term?: string): TemplateResult {
		return html`<shu-field label=${label} term=${ifDefined(term)}>${input}</shu-field>`;
	}

	/** The term the field `name` declares, where `prop` is a field of a type. */
	#termOf(name: string, { of }: TInputProperty): string | undefined {
		return of === undefined ? undefined : catalog().fieldIri(of, name);
	}

	/** The input of one parameter, by what its schema and domain declare. */
	#paramInput(desc: TStepDefinition, properties: Record<string, TInputProperty>, paramName: string): TemplateResult {
		const fixed = this.#fixed;
		const phrase = this.#phrases(desc).get(paramName);
		if (phrase !== undefined) return html`${this.#sentence(phrase, (name) => this.#named(name, this.#textInput(`${paramName}.${name}`, `${paramName}-${name}`, name, "text")))}`;
		// The arguments of a step that a link names are partly fixed: the form shows those and asks for the rest.
		if (paramName in fixed && desc.stepArgs?.[paramName] === undefined) return this.#fixedTpl(fixed[paramName]);
		const previewed = this.#previewOf(desc, paramName) === undefined ? undefined : this.#onPreviewed(paramName);
		return html`${this.#named(paramName, this.#inputFor(paramName, properties[paramName], paramName, previewed))}${this.#previewTpl(desc, paramName)}`;
	}

	/** A fixed value, which a record shows as its id. */
	#fixedTpl(val: unknown): TemplateResult {
		const display = typeof val === "object" && val !== null && "id" in val ? String((val as { id: unknown }).id) : String(val);
		return html`<span class="step-fixed" data-record-id=${display}>${display}</span>`;
	}

	/** The input of the property `prop` at `path`, as its kind states it. `named` states the input where its schema doesn't describe it. */
	#inputFor(path: string, prop: TInputProperty | undefined, named: string, onInput?: (e: Event) => void): TemplateResult {
		const kind = inputKindOf(prop);
		const declared = resolved(prop);
		if (kind === INPUT_KIND.choice) return this.#choice(path, path, choicesOf(prop), named, declared?.description);
		if (kind === INPUT_KIND.record && declared !== undefined) return this.#record(path, declared, named);
		if (kind === INPUT_KIND.lines) return this.#linesInput(path, describedAs(declared, named));
		if (kind === INPUT_KIND.composite) return this.#composite(path, prop, named);
		if (kind === INPUT_KIND.rows) return this.#rowsInput(path, prop, named);
		if (kind === INPUT_KIND.pairs) return this.#pairsInput(path, prop);
		const input = this.#textInput(
			path,
			path,
			describedAs(declared, named),
			kind === INPUT_KIND.number ? "number" : "text",
			takesJson(declared) ? this.#onAnyValue(path, onInput) : onInput,
		);
		return takesJson(declared) ? html`${input}${this.#valueTypeTpl(path)}` : input;
	}

	/** The control named `name` of a picker that shows as `label`, with the key of its page target. */
	#picker = (name: string, label: string, key: string): TPickerControl => ({ name, label, key: this.#concernKey(key), invalid: this.#corrects(name) });

	/** A choice among `choices` for the input `name`, which is called `label`. */
	#choice(name: string, key: string, choices: readonly string[], label: string, title?: string, leaves?: string): TemplateResult {
		return html`${choiceTpl(this.#picker(name, label, key), choices, this.formValues[name] ?? "", this.#onChosen(leaves), title)}${this.#fieldError(name)}`;
	}

	/** The record the property `prop` at `path` names: its type first, where it may be of several, and then a record of that type. */
	#record(path: string, prop: TInputProperty, named: string): TemplateResult {
		const { type: typeName, id } = recordKeys(path, prop);
		const type = typeName === undefined ? onlyRecordType(prop) : this.formValues[typeName];
		const offered = type === undefined || type === "" ? undefined : this.#records.of(type);
		const picker = html`${recordTpl(this.#picker(id, named, typeName === undefined ? path : pathBelow(path, "id")), type, this.formValues[id] ?? "", offered)}${this.#fieldError(id)}`;
		if (typeName === undefined) return picker;
		const typeChoice = this.#choice(typeName, pathBelow(path, "persistedAs"), prop.recordTypes ?? [], "persistedAs", undefined, id);
		return html`<span class="composite-input" ${roleOf("group", named)}>${this.#named("persistedAs", typeChoice)}${this.#named("id", picker)}</span>`;
	}

	/** The inputs of an object's fields, and of a record's relations as a reader adds each. A field's key joins with `.`, and its page target with `-`,
	 *  so haibun's variable resolver doesn't read `foo.bar` as a path. */
	#composite(path: string, prop: TInputProperty | undefined, named: string): TemplateResult {
		const required = new Set(resolved(prop)?.required ?? []);
		const [links, fields] = [true, false].map((isLink) => Object.entries(propertiesOf(prop)).filter(([, field]) => (field.link !== undefined) === isLink));
		const fixed = this.#fixedAt(path);
		const inputs = (fields ?? []).map(([name, field]) => {
			if (name in fixed) return this.#named(name, this.#fixedTpl(fixed[name]), this.#termOf(name, field));
			const declared = resolved(field);
			const takes = `${name}${required.has(name) ? "" : "?"}: ${takesJson(declared) ? "JSON" : (declared?.format ?? declared?.type)}`;
			return this.#named(name, this.#inputFor(pathBelow(path, name), field, takes), this.#termOf(name, field));
		});
		return html`<span class="composite-input" ${roleOf("group", named)}>${inputs}${(links ?? []).map(([name, link]) => this.#relation(pathBelow(path, name), name, link))}${this.#relationChoice(path, links ?? [])}</span>`;
	}

	/** The records a reader relates the form's record to by the relation `name`, each a row, once the reader adds the relation. */
	#relation(path: string, name: string, prop: TInputProperty): TemplateResult | typeof nothing {
		const { link } = prop;
		if (link === undefined || rowsShown(this.rows, path, prop) === 0) return nothing;
		return this.#named(link, this.#rowsInput(path, prop, link), this.#termOf(name, prop));
	}

	/** The choice that adds a relation to the form's record, among the relations its type declares that the record doesn't state yet. */
	#relationChoice(path: string, links: readonly (readonly [string, TInputProperty])[]): TemplateResult | typeof nothing {
		const offered = links.filter(([name, prop]) => rowsShown(this.rows, pathBelow(path, name), prop) === 0);
		if (offered.length === 0) return nothing;
		const onAdd = (e: Event): void => {
			const select = e.currentTarget as HTMLSelectElement;
			this.formValues = this.#valuesOf(this.#formOf(e));
			this.rows = { ...this.rows, [pathBelow(path, select.value)]: 1 };
			select.value = "";
		};
		return html`<select class="inline-select" title=${ADD_RELATION_LABEL} ${labelledAs(ADD_RELATION_LABEL)} data-concern=${SHU_CONCERNS["step-relation"]} data-concern-key=${this.#concernKey(path)} @change=${onAdd}>
			${optionTpl("", "", ADD_RELATION_LABEL)}${offered.map(([name, prop]) => optionTpl(name, "", prop.link, this.#termOf(name, prop)))}</select>`;
	}

	/** The rows of a list of objects, choices or records, each the input of an item, with the controls that remove a row and add one where the list may
	 *  hold another. */
	#rowsInput(path: string, prop: TInputProperty | undefined, named: string): TemplateResult {
		const count = rowsShown(this.rows, path, prop);
		const rows = [...Array(count).keys()].map(
			(at) => html`<span class="row-input">${this.#inputFor(pathBelow(path, at), itemsOf(prop), named)}${this.#rowControl(path, count, at)}</span>`,
		);
		return html`<span class="rows-input" ${roleOf("group", named)}>${keyed(this.#removals, rows)}${count < (resolved(prop)?.maxItems ?? Number.POSITIVE_INFINITY) ? this.#rowControl(path, count) : nothing}</span>`;
	}

	/** The rows that pair a name with a value, for a record. */
	#pairsInput(path: string, prop: TInputProperty | undefined): TemplateResult {
		const count = rowsShown(this.rows, path, prop);
		const input = (row: string, name: string, shown: string) => this.#named(name, this.#textInput(pathBelow(row, name), pathBelow(row, name), shown, "text"));
		const value = describedAs(valuesOfRecord(prop), PAIR.value);
		const rows = [...Array(count).keys()].map((at) => {
			const row = pathBelow(path, at);
			return html`<span class="row-input">${input(row, PAIR.name, PAIR.name)}${input(row, PAIR.value, value)}${this.#rowControl(path, count, at)}</span>`;
		});
		return html`<span class="rows-input">${keyed(this.#removals, rows)}${this.#rowControl(path, count)}</span>`;
	}

	/** The control that removes row `at` of the `count` rows of the list at `path`, or adds a row to them where `at` isn't stated. */
	#rowControl(path: string, count: number, at?: number): TemplateResult {
		const label = at === undefined ? ADD_ROW_LABEL : REMOVE_ROW_LABEL;
		const onPress = (e: Event): void => {
			const held = { values: this.#valuesOf(this.#formOf(e)), rows: { ...this.rows, [path]: count } };
			if (at !== undefined) this.#removals++;
			const next = at === undefined ? { values: held.values, rows: { ...held.rows, [path]: count + 1 } } : withoutRow(held, path, at);
			this.formValues = next.values;
			this.rows = next.rows;
		};
		return html`<button type="button" class="pane-icon" title=${label} ${labelledAs(label)} data-concern=${SHU_CONCERNS["step-row"]} data-concern-key=${this.#concernKey(at === undefined ? path : pathBelow(path, at))} @click=${onPress}>${(at === undefined ? SHU_SYMBOLS.add : SHU_SYMBOLS.remove).glyph}</button>`;
	}

	/** A pattern as a sentence, with the input `inputOf` returns in place of each parameter. */
	#sentence(pattern: string, inputOf: (name: string) => TemplateResult): TemplateResult[] {
		const prettified = prettifyGwta(pattern);
		const parts: TemplateResult[] = [];
		let last = 0;
		for (const match of prettified.matchAll(PARAM)) {
			if (match.index > last) parts.push(html`<span class="step-text">${prettified.slice(last, match.index)}</span>`);
			parts.push(inputOf(itemAt(match, 1)));
			last = match.index + match[0].length;
		}
		if (last < prettified.length) parts.push(html`<span class="step-text">${prettified.slice(last)}</span>`);
		return parts;
	}

	/** The lines of what a typed claim checks, each as the instance states it, its sentence first where it states one, under the
	 *  claim's inputs. */
	#entailmentTpl(): TemplateResult | typeof nothing {
		const shown = this.entailment;
		if (shown === undefined) return nothing;
		// Each symbolic form carries the claim's sentence as its accessible description, where the claim states one.
		const symbolic = [shown.entails, shown.manchester, shown.dl].filter((line) => line !== undefined);
		const said = (line: string) => html`<div ${descriptionOf(shown.sentence)}>${line}</div>`;
		return html`<div class="entailment" data-concern=${SHU_CONCERNS["step-entailment"]} data-concern-key=${this.#concernKey()}><div>${shown.task}</div>${shown.sentence === undefined ? nothing : html`<div>${shown.sentence}</div>`}${symbolic.map(said)}</div>`;
	}

	/** The form: the step's pattern as a sentence, with an input in place of each parameter, described by the step's description and
	 *  its contract's sentences. */
	#renderForm(desc: TStepDefinition): TemplateResult {
		const properties = this.#schemaOf(desc).properties ?? {};
		const parts = this.#sentence(desc.pattern, (name) => this.#paramInput(desc, properties, name));
		const { executed, calling } = this.#call;
		const runLabel = executed ? RERUN_LABEL : RUN_LABEL;
		const described = describedWithContract(desc);
		return html`<form class="step-form step-sentence" title=${described} ${descriptionOf(described)}>${parts}
			<button type="submit" class=${executed ? "pane-icon primary rerun" : "pane-icon primary"} ${stepControl(this.#offered.offer(desc), { title: runLabel, name: `${runLabel} ${desc.method}` }, ({ target }) => void this.callStep(this.#valuesOf(target as HTMLFormElement)))} ?disabled=${calling} ${controlState(ARIA_PARTS.busy, calling)} data-concern=${SHU_CONCERNS["step-run"]} data-concern-key=${this.#concernKey()}>${SHU_SYMBOLS.run.glyph}</button></form>`;
	}

	/** The step's one open input in place, with its send control and its cancel. */
	#renderInline(desc: TStepDefinition): TemplateResult {
		const name = oneOpenInput(desc, this.#link, `the call ${this.step}, filled in place,`);
		const busy = this.#call.calling;
		return html`<form class="inline" @keydown=${this.#onInlineKey}>
			${this.#inlineField(desc, name)}
			<div class="inline-controls">
				<button type="button" @click=${this.#cancel}>${CANCEL_LABEL}</button>
				<button type="submit" ${stepControl(this.#offered.offer(desc), { title: this.verb }, this.#onInlineSubmit)} data-concern=${SHU_CONCERNS["step-inline-send"]} data-concern-key=${this.#concernKey()} ?disabled=${busy} ${controlState(ARIA_PARTS.busy, busy)}>${this.verb}</button>
			</div>
		</form>`;
	}

	/** The input filled in place: the picker of a choice or of a record, a text field for a text, and else a line. */
	#inlineField(desc: TStepDefinition, name: string): TemplateResult {
		const prop = this.#schemaOf(desc).properties?.[name];
		const kind = inputKindOf(prop);
		if (kind === INPUT_KIND.choice || kind === INPUT_KIND.record) return this.#named(name, this.#inputFor(name, prop, name));
		const type = this.fills?.inputType;
		if (type !== undefined) return this.#named(name, html`${this.#suggestedField(name, type)}${this.#fieldError(name)}`);
		const field =
			desc.paramDomains[name] === DOMAIN_TEXT
				? html`<textarea name=${name} data-concern=${SHU_CONCERNS["step-inline-field"]} data-concern-key=${this.#concernKey()} rows="3"></textarea>`
				: html`<input name=${name} data-concern=${SHU_CONCERNS["step-inline-field"]} data-concern-key=${this.#concernKey()} />`;
		return this.#named(name, html`${field}${this.#fieldError(name)}`);
	}

	/** A line that suggests the ids of the records of `type` by their titles, as the store finds them for what the reader types, and takes an id that no record has. */
	#suggestedField(name: string, type: string): TemplateResult {
		const { options, search } = this.#records.of(type);
		return html`<input name=${name} list="suggested" autocomplete="off" @input=${(e: Event) => search((e.target as HTMLInputElement).value)} data-concern=${SHU_CONCERNS["step-inline-field"]} data-concern-key=${this.#concernKey()} />
			<datalist id="suggested">${options.map(({ value, label }) => optionTpl(value, undefined, label))}</datalist>`;
	}

	/** The link the form follows: its fixed parameters, and the placeholders of a waypoint's call it fills. */
	get #link(): { params: Record<string, unknown>; waypointFills?: TWaypointFills } {
		return { params: this.#fixed, ...(this.fills === undefined ? {} : { waypointFills: this.fills }) };
	}

	/** Calls the step with what the reader typed in place; an input left blank doesn't call it. A waypoint's call takes the value in its
	 *  open placeholder, through the one fill a card's count makes. */
	#onInlineSubmit = (e: Event): void => {
		const values = this.#valuesOf(e.target as HTMLFormElement);
		if (Object.values(values).every((value) => value.trim() === "")) return;
		if (this.fills === undefined) {
			void this.callStep(values);
			return;
		}
		const desc = this.#definitionFor("a call filled in place");
		const call = `the call ${this.step}, filled in place,`;
		const value = values[oneOpenInput(desc, this.#link, call)];
		const calls = [this.#link, ...this.others].map((link) => filledCall(desc, link, value, call));
		const unmade = calls.filter((params) => !this.#made.has(JSON.stringify(params)));
		this.#left = unmade.length > 0 ? unmade : calls;
		void this.#send(desc.method, itemAt(this.#left, 0));
	};

	/** Sends the inline form on Ctrl or Cmd with Enter, and closes it on Escape. */
	#onInlineKey = (e: KeyboardEvent): void => {
		if (e.key === "Escape") this.#cancel();
		else if (isEntered(e) && (e.ctrlKey || e.metaKey)) (e.currentTarget as HTMLFormElement).requestSubmit();
	};

	/** Closes the form without a call, for the view that opened it. */
	#cancel = (): void => {
		this.dispatchEvent(new CustomEvent(SHU_EVENT.STEP_CANCEL, { bubbles: true, composed: true }));
	};

	/** What the call returned, by the step's output schema, or by the domain its products state. */
	#renderOutput(desc: TStepDefinition, result: unknown): TemplateResult {
		const steps = recordStepsOf(result);
		const body = desc.outputSchema === undefined ? productsTpl(this.step, this.#concernKey(), result) : this.#bySchema(result, desc.outputSchema);
		return html`${body}${steps}`;
	}

	#bySchema(data: unknown, schema: Record<string, unknown>): TemplateResult {
		const jsonSchema = schema as { type?: string; properties?: Record<string, Record<string, unknown>>; items?: Record<string, unknown> };
		// An object unwraps a container of one property, and otherwise renders each property by its own schema.
		if (jsonSchema.type === "object" && jsonSchema.properties !== undefined) {
			const props = Object.entries(jsonSchema.properties);
			const obj = RecordSchema.parse(data);
			if (props.length === 1) {
				const [key, keySchema] = itemAt(props, 0);
				if (obj[key] !== undefined) return this.#bySchema(obj[key], keySchema);
			}
			return html`<dl>${props.filter(([k]) => obj[k] !== undefined).map(([k, kSchema]) => html`<dt>${k}</dt><dd>${this.#bySchema(obj[k], kSchema)}</dd>`)}</dl>`;
		}
		if (jsonSchema.type === "array" && Array.isArray(data)) {
			if (jsonSchema.items?.type === "object") return this.#table(RecordsSchema.parse(data));
			return html`<ul>${data.map((v) => html`<li>${this.#cell(v)}</li>`)}</ul>`;
		}
		if (typeof data === "string" || typeof data === "number") return html`<span>${String(data)}</span>`;
		return jsonTpl(data);
	}

	/** Rows as one table, its columns every field a row has, since a field one row states another may leave out. */
	#table(rows: Record<string, unknown>[]): TemplateResult {
		if (rows.length === 0) return html`<p>The result has no rows.</p>`;
		const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
		const steps = rows.map((r) => recordStepsOf(r));
		const hasSteps = steps.some((held) => held !== nothing);
		return html`<table><thead><tr>${cols.map((c) => html`<th>${c}</th>`)}${hasSteps ? html`<th></th>` : nothing}</tr></thead><tbody>${rows.map(
			(r, at) => html`<tr>${cols.map((c) => html`<td>${this.#cell(r[c])}</td>`)}${hasSteps ? html`<td>${steps[at]}</td>` : nothing}</tr>`,
		)}</tbody></table>`;
	}

	/** A value as the text of its cell: a field a row leaves out is an empty cell. */
	#cell(value: unknown): string {
		if (value === undefined) return "";
		return textOf(value);
	}

	/** The control that opens why the step holds, where what it returned states its record's path. */
	#why(result: unknown): TemplateResult | typeof nothing {
		const traced = TracedSchema.safeParse(result);
		return traced.success ? whyOfPathTpl(traced.data[TRACE_SEQ_PATH]) : nothing;
	}

	render(): TemplateResult {
		if (this.unshown !== undefined) return html`<div class="step-caller">${refusalTpl(this.unshown)}</div>`;
		const desc = this.definition;
		if (desc === undefined) return html`<div class="step-caller"></div>`;
		const call = this.#call;
		const returned = call.returned;
		// The host carries its call's page target, and states the call's state, so a reader finds the form and reads how its call stands.
		this.dataset.concern = SHU_CONCERNS["step-call"];
		this.dataset.concernKey = this.#concernKey();
		if (call.executed && !call.calling) this.setAttribute(SHU_ATTR.CALL_OUTCOME, call.refusal === undefined ? CALL_OUTCOME.result : CALL_OUTCOME.error);
		else this.removeAttribute(SHU_ATTR.CALL_OUTCOME);
		ariaFlag(this, SHU_ATTR.ARIA_BUSY, call.calling);
		return html`<div class="step-caller">
			${call.executed ? html`<button type="button" class="pane-icon dismiss-btn" title=${DISMISS_LABEL} ${labelledAs(DISMISS_LABEL)} data-concern=${SHU_CONCERNS["step-dismiss"]} data-concern-key=${this.#concernKey()} @click=${() => this.remove()}>${SHU_SYMBOLS.close.glyph}</button>` : nothing}
			${this.auto ? nothing : this.inline ? this.#renderInline(desc) : this.#renderForm(desc)}
			${this.#entailmentTpl()}
			${call.calling ? html`<div data-concern=${SHU_CONCERNS["step-loading"]} data-concern-key=${this.#concernKey()}>${waitingInLineTpl(html`Running ${this.step}…`, call.reading)}</div>` : nothing}
			${returned === undefined ? nothing : html`<div>${this.#renderOutput(desc, returned.result)}</div>${this.#why(returned.result)}`}
			${callRefusalTpl(call)}
		</div>`;
	}
}

defineElement(SHU_TAG.STEP_CALLER, ShuStepCaller);
