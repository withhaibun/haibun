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
 * declaration, takes one item a line. A refusal whose remedy is an edit of one of the form's inputs marks that input and focuses it.
 */
import { pageConcern, SHU_CONCERNS, stepCallKey } from "../../domains/concern-targets.js";
import { ARIA_PARTS } from "../../domains/aria.js";
import { controlState, liveStatus, descriptionOf, labelledAs } from "./accessible-attributes.js";
import { describedWithContract } from "@haibun/core/lib/contract.js";
import { html, css, nothing, unsafeCSS, type TemplateResult } from "lit";
import * as z from "zod";
import { property, state } from "lit/decorators.js";
import type { TStepDefinition } from "@haibun/core/lib/step-discovery.js";
import type { TEntailment } from "@haibun/core/lib/records/domains/claim.js";
import { JsonObjectTextSchema, RecordSchema, RecordsSchema } from "@haibun/core/lib/domains/json-text.js";
import { itemAt, valueAt } from "@haibun/core/lib/domains/item-at.js";
import { DOMAIN_STATEMENT, STATEMENT_STEPS_DOMAINS } from "@haibun/core/lib/domains/domains.js";
import { DOMAIN_INDIVIDUAL_ADDRESS, IndividualAddressSchema, type TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { phraseParts } from "@haibun/core/lib/steps/domains/phrase.js";
import { lineOfCall } from "@haibun/core/lib/steps/derivations/named-vars.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { refusalOf } from "../derivations/refusal.js";
import { TRACE_SEQ_PATH, TracedSchema, VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { ADD_ROW_LABEL, CALL_OUTCOME, DISMISS_LABEL, REMOVE_ROW_LABEL, RERUN_LABEL, RUN_LABEL, SHU_ATTR, SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { getConcernCatalog } from "../controllers/catalog-controller.js";
import { listRecords } from "../controllers/read-controller.js";
import { idOf, instanceLabel } from "../controllers/record-controller.js";
import { StepCallController } from "../controllers/step-call-controller.js";
import { FIELD_REQUIRED, invalidInput, invalidInputSaid, unfilledSaid, validateStepInput, type TFieldError } from "../derivations/step-input.js";
import {
	INPUT_KIND,
	PAIR,
	PATH_SEPARATOR,
	inputKindOf,
	itemsOf,
	namesDefinition,
	paramsFromValues,
	propertiesOf,
	resolved,
	startValues,
	valuesOfRecord,
	withoutRow,
	type TInputProperty,
	type TInputSchema,
} from "../derivations/step-form.js";
import { normalizeStepKey } from "../derivations/steps.js";
import { prettifyGwta } from "@haibun/core/lib/step-discovery.js";
import { dispatchAffordanceFromResponse } from "../controllers/affordance-dispatch.js";
import { revealInDocument } from "./reveal.js";
import type { TComboboxOption } from "../../domains/schemas.js";
import type { TPageRefusal } from "../domains/refusal.js";
import { ariaFlag, ShuElement, EmptyStateSchema, type TLinkedData } from "./shu-element.js";
import { jsonTpl } from "./json-disclosure.js";
import { SHU_ACCENT_CONTROL_CSS, SHU_METADATA_CSS, disclosure, shuBaseStyles, shuIconButtonStyles } from "./styles.js";
import { stateBadgeTpl } from "./state-badge.js";
import { fieldRef, recordRef, typeRef } from "./shu-ref.js";
import { productsViewOf } from "../derivations/step-products.js";
import { individualRemedy } from "@haibun/core/lib/domains/references.js";
import { REMEDY } from "@haibun/core/lib/rpc-wire.js";
import "./shu-combobox.js";
import { whyOfPathTpl } from "./why.js";
import "./shu-refusal.js";
import "./shu-record-steps.js";
import { DOMAIN_TEXT } from "@haibun/core/lib/domains/domains.js";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { PREVIEW_BOUND, type TDomainPreview } from "@haibun/core/lib/domains/domain-preview.js";
import { LIMITED_TO_METHOD } from "@haibun/core/lib/step-discovery.js";
import { findDomain, findStep } from "../controllers/registry-controller.js";
import { followLink } from "../controllers/read-controller.js";
import { ClockController } from "../controllers/clock-controller.js";
import { reads } from "../domains/links.js";
import type { TCallOutcome } from "../pipelines/call-step.js";
import { filledCall, oneOpenInput } from "../derivations/record-steps.js";
import type { TWaypointFills } from "@haibun/core/lib/domains/call-links.js";
import { isEntered } from "../domains/keys.js";

/** A parameter of a pattern: `{name}` or `{name: domain}`. */
const PARAM = /\{(\w+)(?::\s*[^}]*)?\}/g;
/** The field of an individual's address that names its type. The form offers the declared types in it, and the records of
 *  the chosen type in the address's id. */
const ADDRESS_TYPE: keyof TIndividualAddress = "persistedAs";
/** The persisted types the catalog declares, in order. */
const declaredTypes = (): string[] => Object.keys(getConcernCatalog().persisted).sort();
/** The form key of the type an individual's address names, for the address parameter `param`. */
const addressTypeKey = (param: string): string => `${param}.${ADDRESS_TYPE}`;

/** The parameter a form key names and the path of the input below it. */
function splitKey(key: string): [string, string] {
	const at = key.indexOf(".");
	return at < 0 ? [key, ""] : [key.slice(0, at), key.slice(at + 1)];
}

/** A value as the text it is written as: a string as it is, anything else as JSON. */
function textOf(value: unknown): string {
	return typeof value === "string" ? value : JSON.stringify(value);
}

/** The milliseconds after a reader's last keystroke in an input at which the form reads the input's preview. */
const PREVIEW_AFTER_MS = 300;

/** What an empty input shows: what its schema describes the field as, or `named` where the schema doesn't describe it. */
const describedAs = (prop: TInputProperty | undefined, named: string): string => prop?.description ?? named;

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
	return html`<shu-record-steps compact label=${label} record-id=${id} .links=${obj._links as Record<string, import("@haibun/core/lib/domains/hypermedia.js").TCallLink> | undefined}></shu-record-steps>`;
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
		shuIconButtonStyles,
		css`
			button.pane-icon.run-inline { ${unsafeCSS(SHU_ACCENT_CONTROL_CSS)} }
			.products { display: grid; gap: var(--shu-space-2); }
			.description { margin: 0; ${unsafeCSS(SHU_METADATA_CSS)} }
			.products-heading { margin: 0; font-size: var(--shu-font-md); color: var(--shu-fg); }
			.products-about { ${unsafeCSS(SHU_METADATA_CSS)} display: flex; flex-wrap: wrap; gap: var(--shu-space-3); align-items: center; }
			.rows-input, .row-input, .composite-input { display: inline-flex; flex-wrap: wrap; gap: var(--shu-space-2); align-items: center; }
			table { width: 100%; border-collapse: collapse; font-size: var(--shu-font-md); }
			th, td { text-align: left; padding: var(--shu-space-2) var(--shu-space-4); border-bottom: var(--shu-border-w) solid var(--shu-border); }
			th { font-weight: normal; color: var(--shu-fg-muted); border-bottom-width: 2px; border-bottom-color: var(--shu-border-strong); }
			.loading { color: var(--shu-fg-muted); font-style: italic; }
			dl { display: grid; grid-template-columns: auto 1fr; gap: var(--shu-space-2) var(--shu-space-5); }
			dt { font-weight: bold; }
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
			.lines-input { font: inherit; flex-basis: 100%; box-sizing: border-box; }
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
	/** The step's verb, which names an inline form's input and its send control. */
	@property() accessor verb = "";
	/** Where the fixed parameters state a waypoint's call, the placeholders of the call the inline form and the press fill. */
	@property({ attribute: false }) accessor fills: TWaypointFills | undefined = undefined;
	/** The values its inputs start with, by parameter, each a term a statement gave it, which a reader changes before the call. */
	@property({ attribute: false }) accessor values: Record<string, string> = {};
	/** What the claim a reader typed checks, as the instance states it: its reasoning task, the entailment K ⊨ axiom, its
	 *  Manchester frame where one states it, and the entailment in DL notation. */
	@property({ attribute: false }) accessor entailment: TEntailment | undefined = undefined;

	readonly #call = new StepCallController(this);
	readonly #clock = new ClockController(this);
	@state() private accessor definition: TStepDefinition | undefined = undefined;
	/** Why the form doesn't show, where the page refused its step or its fixed parameters. */
	@state() private accessor unshown: TPageRefusal | undefined = undefined;
	/** The values the form last held, by input name, so a form drawn again keeps them. */
	@state() private accessor formValues: Record<string, string> = {};
	/** The number of rows each list of objects, and each record, holds, by the path of its input. */
	@state() private accessor rows: Record<string, number> = {};
	/** The options of each reference parameter, by parameter, and the refusal of a read of them. */
	@state() private accessor referenceOptions: Record<string, TComboboxOption[]> = {};
	@state() private accessor referenceRefusals: Record<string, TPageRefusal> = {};
	/** The id a reader picked or typed for each reference parameter, by parameter. */
	readonly #referenceIds = new Map<string, string>();
	/** The type whose records each parameter that takes a record offers, by parameter. */
	readonly #offeredTypes = new Map<string, string>();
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
			if (desc.paramDomains[param] === DOMAIN_STATEMENT && typeof value === "string" && phraseParts(value).length > 0) phrases.set(param, value);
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
			this.#loadReferences(definition);
			for (const [param, term] of Object.entries(this.formValues)) void this.#readPreview(definition, param, term);
		} catch (err) {
			this.unshown = refusalOf(err);
			return;
		}
		if (this.auto) await this.callStep({});
	}

	/** Starts the form's inputs with its `values`: an individual's address as its type and its id, a reference's as its id,
	 *  empty where `values` doesn't name it, a structure's JSON as the input of each of its fields and rows, and any other's as its
	 *  input's text. Throws for a structure's or an address's value that isn't the JSON its schema states. */
	#startWith(desc: TStepDefinition): void {
		// A record's data starts the inputs of the fields its type states, so the type it is given is held before the data is read.
		for (const typeParam of Object.values(desc.recordData ?? {})) {
			const type = this.values[typeParam];
			if (type !== undefined) this.formValues = { ...this.formValues, [typeParam]: type };
		}
		const properties = this.#inputSchemaOf(desc).properties;
		for (const param of Object.keys(desc.paramDomains)) if (this.#takesRecord(desc, param)) this.#referenceIds.set(param, "");
		let inputs: Record<string, string> = {};
		let rows: Record<string, number> = {};
		for (const [param, value] of Object.entries(this.values)) {
			if (desc.paramDomains[param] === DOMAIN_INDIVIDUAL_ADDRESS) {
				const address = IndividualAddressSchema.parse(JsonObjectTextSchema.parse(value));
				inputs[addressTypeKey(param)] = address.persistedAs;
				this.#referenceIds.set(param, address.id);
			} else if (this.#referenceIds.has(param)) this.#referenceIds.set(param, value);
			else {
				const start = startValues(param, properties?.[param], value);
				inputs = { ...inputs, ...start.values };
				rows = { ...rows, ...start.rows };
			}
		}
		this.formValues = { ...this.formValues, ...inputs };
		this.rows = { ...this.rows, ...rows };
	}

	/** The step's input schema, where a parameter taking a record's fields takes those the chosen type's schema states, as the
	 *  catalog carries it, so the form renders each field and validates it as the server does. The step that writes the record
	 *  states the time it was generated, so the form doesn't take the field that holds it. */
	#inputSchemaOf(desc: TStepDefinition): TInputSchema {
		const schema = desc.inputSchema as TInputSchema;
		const properties = { ...schema.properties };
		const fixed = this.#fixed;
		// A statement is written as text, though its domain's schema is the structure the line parses to.
		for (const [param, domain] of Object.entries(desc.paramDomains))
			if (STATEMENT_STEPS_DOMAINS.includes(domain) && properties[param] !== undefined) properties[param] = { type: "string", description: properties[param].description };
		for (const [data, typeParam] of desc.recordData === undefined ? [] : Object.entries(desc.recordData)) {
			const chosen = typeParam in fixed ? fixed[typeParam] : this.formValues[typeParam];
			if (typeof chosen !== "string" || chosen === "") continue;
			const concern = getConcernCatalog().persisted[chosen];
			if (concern === undefined) throw new Error(`the type ${chosen} chosen in <shu-step-caller> isn't declared in the catalog`);
			const typeSchema = concern.jsonSchema as TInputProperty;
			const generated = Object.entries(concern.properties).flatMap(([field, { rel }]) => (rel === LinkRelations.GENERATED_AT_TIME.rel ? [field] : []));
			const fields = Object.entries(typeSchema.properties ?? {}).filter(([field]) => !generated.includes(field));
			// The catalog states what a record holds, so a field its schema fills by default is one a caller may leave out.
			const defaulted = new Set(fields.flatMap(([field, prop]) => ("default" in prop ? [field] : [])));
			// A type that declares keys derives a record's id from them, so its form doesn't require the id.
			const derived = concern.keys.length > 0 ? concern.idField : undefined;
			const required = (typeSchema.required ?? []).filter((field) => !defaulted.has(field) && !generated.includes(field) && field !== derived);
			properties[data] = { ...typeSchema, properties: Object.fromEntries(fields), required };
		}
		return { ...schema, properties };
	}

	/** Whether a parameter takes a record: an individual's address, or a reference the catalog registers. */
	#takesRecord(desc: TStepDefinition, paramName: string): boolean {
		return desc.paramDomains[paramName] === DOMAIN_INDIVIDUAL_ADDRESS || this.#referenceTarget(desc, paramName) !== undefined;
	}

	/** The persisted type a parameter names a record of: the type an individual's address holds once a reader chooses it, or
	 *  the type of a reference the catalog registers. */
	#referenceTarget(desc: TStepDefinition, paramName: string): string | undefined {
		const domainKey = desc.paramDomains[paramName];
		if (domainKey === DOMAIN_INDIVIDUAL_ADDRESS) {
			const chosen = this.formValues[addressTypeKey(paramName)];
			return chosen === undefined || chosen === "" ? undefined : chosen;
		}
		return domainKey === undefined ? undefined : getConcernCatalog().references[domainKey]?.targetPersistedAs;
	}

	/** Reads the options of each parameter that takes a record of a type it names, where the type differs from the one its
	 *  options hold: the records of that type. A parameter whose type changes holds an empty id. */
	#loadReferences(desc: TStepDefinition): void {
		for (const paramName of Object.keys(desc.paramDomains)) {
			const label = this.#referenceTarget(desc, paramName);
			const offered = this.#offeredTypes.get(paramName);
			if (label === undefined || label === offered) continue;
			if (offered !== undefined) this.#referenceIds.set(paramName, "");
			this.#offeredTypes.set(paramName, label);
			void this.#loadReference(paramName, label);
		}
	}

	/** Reads the records of `label` as the options of `paramName`, each with its id as its value and its title as its label. A read that ends
	 *  once the parameter takes another type is dropped. */
	async #loadReference(paramName: string, label: string): Promise<void> {
		const read = await listRecords(label, `the records of ${label} that ${paramName} offers`);
		if (this.#offeredTypes.get(paramName) !== label) return;
		if (!read.ok) {
			this.referenceRefusals = { ...this.referenceRefusals, [paramName]: read.refusal };
			return;
		}
		const options = read.value.vertices.map((v) => ({ value: idOf(v), label: instanceLabel(v), secondary: label, details: JSON.stringify(v, null, 2) }));
		this.referenceOptions = { ...this.referenceOptions, [paramName]: options };
		const { [paramName]: _answered, ...refusals } = this.referenceRefusals;
		this.referenceRefusals = refusals;
	}

	/** Assembles the step's parameters from the form's values, validates them against its input schema, and calls the
	 *  step. A value that doesn't parse, or a field the schema refuses, refuses the form's values without a call. */
	async callStep(values: Record<string, string>): Promise<void> {
		const desc = this.#definitionFor("a call");
		this.formValues = { ...values };
		const schema = this.#inputSchemaOf(desc);
		const params: Record<string, unknown> = { ...this.#fixed };
		for (const [k, v] of Object.entries(this.#fixed)) {
			const prop = schema.properties?.[k];
			if (prop?.type === "string" && typeof v === "object" && v !== null && "id" in v) {
				params[k] = (v as { id: unknown }).id;
			} else if (prop?.type === "object" && typeof v === "string") {
				params[k] = { id: v };
			}
		}
		const phrases = this.#phrases(desc);
		const terms = new Map<string, Record<string, string>>([...phrases.keys()].map((param) => [param, {}]));
		const entered: Record<string, string> = {};
		for (const [key, value] of Object.entries(values)) {
			const [parent, sub] = splitKey(key);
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
		if (Object.keys(unfilled).length > 0) return this.#refuseInput(desc.method, unfilledSaid(Object.keys(unfilled)), unfilled);
		// The schema is the one the server exposes through the step's definition, so the form states each field's cause before a call.
		const fieldErrors = validateStepInput(params, schema as Parameters<typeof validateStepInput>[1]);
		if (fieldErrors.length > 0) return this.#refuseInput(desc.method, invalidInputSaid(fieldErrors), collectFieldErrors(fieldErrors));
		await this.#send(desc.method, params);
	}

	/** Calls `method` with `params`, unless a call is under way, states what it returned or why it was refused, and reveals the form where it stays on the page. */
	async #send(method: string, params: Record<string, unknown>): Promise<void> {
		if (!(await this.#call.call(method, params, pageConcern("step-call", this.#concernKey())))) return;
		const returned = this.#call.returned;
		if (returned === undefined) {
			const refusal = this.#call.refusal;
			if (refusal === undefined) throw new Error(`the call of ${method} from <shu-step-caller> ended with neither a result nor a refusal`);
			// U-DECISION: the event carries the whole refusal, so a view that shows it in place of the form offers the same remedy.
			this.dispatchEvent(new CustomEvent(SHU_EVENT.STEP_ERROR, { bubbles: true, composed: true, detail: refusal }));
		} else {
			dispatchAffordanceFromResponse(returned.result);
			this.dispatchEvent(new CustomEvent(SHU_EVENT.STEP_SUCCESS, { bubbles: true, composed: true, detail: returned.result }));
		}
		await this.updateComplete;
		const correcting = this.#correcting;
		if (correcting !== undefined) [...this.renderRoot.querySelectorAll<HTMLElement>("[name]")].find((input) => input.getAttribute("name") === correcting)?.focus();
		// A view that closes the form at the call's end, as a record's steps do, has removed it from the page, so it reveals itself only while connected.
		if (this.isConnected && this.closest(SHU_TAG.ACTIVITY_HISTORY) === null) {
			revealInDocument(this, { behavior: "smooth", block: "nearest", inline: "nearest" });
		}
	}

	#refuseInput(method: string, error: string, fieldErrors: Record<string, string>): void {
		if (this.#call.calling) return;
		this.#call.refuseInput(method, pageConcern("step-call", this.#concernKey()), error, fieldErrors);
		this.dispatchEvent(new CustomEvent(SHU_EVENT.STEP_ERROR, { bubbles: true, composed: true, detail: { error } satisfies TPageRefusal }));
	}

	/** The form's values, by input name: its inputs and selects, and each reference's id. */
	#valuesOf(form: HTMLFormElement): Record<string, string> {
		const values: Record<string, string> = {};
		for (const input of form.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("input[name], select[name], textarea[name]"))
			if (input.value !== "") values[input.name] = input.value;
		for (const [param, id] of this.#referenceIds) if (id !== "") values[`${param}.id`] = id;
		return values;
	}

	#onSubmit = (e: Event): void => {
		e.preventDefault();
		void this.callStep(this.#valuesOf(e.target as HTMLFormElement));
	};

	/** A choice of a type renders the fields of a record of that type, and offers the records of that type to an individual's
	 *  address whose type it names. */
	#onTypeChosen = (e: Event): void => {
		const form = (e.target as HTMLSelectElement).form;
		if (form === null) throw new Error("a type selector in <shu-step-caller> isn't inside its form");
		this.formValues = this.#valuesOf(form);
		this.#loadReferences(this.#definitionFor("a type choice"));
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
		const body = !outcome.ok
			? html`<shu-refusal .refusal=${outcome.refusal}></shu-refusal>`
			: outputSchema === undefined
				? jsonTpl(outcome.value)
				: this.#bySchema(outcome.value, outputSchema);
		return html`<div class="preview" ${liveStatus(`The first ${PREVIEW_BOUND} of ${shown.term}`)} data-concern=${SHU_CONCERNS["step-preview"]} data-concern-key=${this.#concernKey(param)}>${body}</div>`;
	}

	/** The input an edit remedy of the call's refusal names, which the reader corrects. */
	get #correcting(): string | undefined {
		const remedy = this.#call.refusal?.remedy;
		return remedy?.do === REMEDY.edit ? remedy.field : undefined;
	}

	/** The key of this form's part as its page target states it: the call's prefix, and `part` after a hyphen where it states one. A part
	 *  of a path states it with hyphens, since haibun's variable resolver reads `foo.bar` as a path. */
	#concernKey(part?: string): string {
		const prefix = stepCallKey(normalizeStepKey(this.step), this.callIndex);
		return part === undefined ? prefix : `${prefix}-${part.replaceAll(PATH_SEPARATOR, "-")}`;
	}

	#fieldError(name: string): TemplateResult | typeof nothing {
		const error = this.#call.fieldErrors[name];
		return error === undefined ? nothing : html`<span class="field-error" data-concern=${SHU_CONCERNS["field-error"]} data-concern-key=${this.#concernKey(name)}>${error}</span>`;
	}

	#textInput(name: string, testName: string, placeholder: string, type: "text" | "number", onInput: (e: Event) => void = this.#resize): TemplateResult {
		const saved = this.formValues[name] ?? "";
		return html`<input type=${type} name=${name} class="inline-input" placeholder=${placeholder} .value=${saved} size=${Math.max(saved.length, placeholder.length, 4)} ${controlState("invalid", name === this.#correcting)} data-concern=${SHU_CONCERNS["step-input"]} data-concern-key=${this.#concernKey(testName)} @input=${onInput} />${this.#fieldError(name)}`;
	}

	/** The input of a list of texts, one item a line. */
	#linesInput(name: string, placeholder: string): TemplateResult {
		const saved = this.formValues[name] ?? "";
		return html`<textarea name=${name} class="lines-input" placeholder=${placeholder} rows=${Math.max(saved.split("\n").length, 2)} .value=${saved} ${controlState("invalid", name === this.#correcting)} data-concern=${SHU_CONCERNS["step-input"]} data-concern-key=${this.#concernKey(name)}></textarea>${this.#fieldError(name)}`;
	}

	/** The input of one parameter, by what its schema and domain declare. */
	#paramInput(desc: TStepDefinition, properties: Record<string, TInputProperty>, paramName: string): TemplateResult {
		const fixed = this.#fixed;
		const phrase = this.#phrases(desc).get(paramName);
		if (phrase !== undefined) return html`${this.#sentence(phrase, (name) => this.#textInput(`${paramName}.${name}`, `${paramName}-${name}`, name, "text"))}`;
		if (paramName in fixed) {
			const val = fixed[paramName];
			const display = typeof val === "object" && val !== null && "id" in val ? String((val as { id: unknown }).id) : String(val);
			return html`<span class="step-fixed" data-record-id=${display}>${display}</span>`;
		}
		const prop = properties[paramName];
		// A parameter naming the type of a record's fields offers the types the catalog declares.
		const typeChoice = (desc.recordData === undefined ? [] : Object.values(desc.recordData)).includes(paramName);
		const names = typeChoice ? declaredTypes() : prop?.enum;
		if (names !== undefined) return this.#choice(paramName, paramName, paramName, names, typeChoice);
		// An individual's address offers the declared types, and the records of the chosen type by their titles.
		if (desc.paramDomains[paramName] === DOMAIN_INDIVIDUAL_ADDRESS)
			return html`<span class="composite-input">${this.#choice(addressTypeKey(paramName), `${paramName}-${ADDRESS_TYPE}`, ADDRESS_TYPE, declaredTypes(), true)}${this.#recordPicker(paramName, `${paramName}-id`)}</span>`;
		if (this.#takesRecord(desc, paramName)) return this.#recordPicker(paramName, paramName);
		const previewed = this.#previewOf(desc, paramName) === undefined ? undefined : this.#onPreviewed(paramName);
		return html`${this.#inputFor(paramName, prop, paramName, previewed)}${this.#previewTpl(desc, paramName)}`;
	}

	/** The input of the property `prop` at `path`, as its kind states it: a text, a number, a list of texts one item a line, the inputs of an
	 *  object's fields, the rows of a list of objects, or the rows that pair a name with a value. `named` states the input where its schema
	 *  doesn't describe it. */
	#inputFor(path: string, prop: TInputProperty | undefined, named: string, onInput?: (e: Event) => void): TemplateResult {
		const kind = inputKindOf(prop);
		const testName = path;
		if (kind === INPUT_KIND.lines) return this.#linesInput(path, describedAs(resolved(prop), named));
		if (kind === INPUT_KIND.composite) return this.#composite(path, prop);
		if (kind === INPUT_KIND.rows) return this.#rowsInput(path, prop);
		if (kind === INPUT_KIND.pairs) return this.#pairsInput(path, prop);
		return this.#textInput(path, testName, describedAs(resolved(prop), named), kind === INPUT_KIND.number ? "number" : "text", onInput);
	}

	/** The inputs of an object's fields. A field's key joins with `.`, and its page target with `-`, so haibun's variable resolver doesn't
	 *  read `foo.bar` as a path. */
	#composite(path: string, prop: TInputProperty | undefined): TemplateResult {
		const required = new Set(resolved(prop)?.required ?? []);
		const fields = Object.entries(propertiesOf(prop)).map(([name, field]) => {
			const declared = resolved(field);
			const unionLabel = field.anyOf
				?.map((p) => p.format ?? p.type)
				.filter((t): t is string => t !== undefined)
				.join(" | ");
			const typeLabel = namesDefinition(declared) ? "JSON" : (declared?.format ?? declared?.type ?? (unionLabel !== undefined && unionLabel !== "" ? unionLabel : undefined));
			if (typeLabel === undefined) throw new Error(`<shu-step-caller>: the field "${path}.${name}" doesn't declare a type or a format in its JSON Schema`);
			return this.#inputFor(`${path}.${name}`, field, `${name}${required.has(name) ? "" : "?"}: ${typeLabel}`);
		});
		return html`<span class="composite-input">${fields}</span>`;
	}

	/** The rows of a list of objects, each the inputs of the object's fields, with the controls that remove a row and add one. */
	#rowsInput(path: string, prop: TInputProperty | undefined): TemplateResult {
		const rows = [...Array(this.rows[path] ?? 1).keys()];
		return html`<span class="rows-input">${rows.map((at) => html`<span class="row-input">${this.#inputFor(`${path}.${at}`, itemsOf(prop), path)}${this.#rowControl(path, at)}</span>`)}${this.#rowControl(path)}</span>`;
	}

	/** The rows that pair a name with a value, for a record. */
	#pairsInput(path: string, prop: TInputProperty | undefined): TemplateResult {
		const rows = [...Array(this.rows[path] ?? 1).keys()];
		const value = describedAs(valuesOfRecord(prop), PAIR.value);
		return html`<span class="rows-input">${rows.map(
			(at) =>
				html`<span class="row-input">${this.#textInput(`${path}.${at}.${PAIR.name}`, `${path}-${at}-${PAIR.name}`, PAIR.name, "text")}${this.#textInput(`${path}.${at}.${PAIR.value}`, `${path}-${at}-${PAIR.value}`, value, "text")}${this.#rowControl(path, at)}</span>`,
		)}${this.#rowControl(path)}</span>`;
	}

	/** The control that removes row `at` of the list at `path`, or adds a row to it where `at` isn't stated. */
	#rowControl(path: string, at?: number): TemplateResult {
		const label = at === undefined ? ADD_ROW_LABEL : REMOVE_ROW_LABEL;
		const onPress = (e: Event): void => {
			const form = (e.currentTarget as HTMLElement).closest("form");
			if (form === null) throw new Error("a row control in <shu-step-caller> isn't inside its form");
			const count = this.rows[path] ?? 1;
			const held = { values: this.#valuesOf(form), rows: { ...this.rows, [path]: count } };
			const next = at === undefined ? { values: held.values, rows: { ...held.rows, [path]: count + 1 } } : withoutRow(held, path, at);
			this.formValues = next.values;
			this.rows = next.rows;
		};
		return html`<button type="button" class="pane-icon" title=${label} ${labelledAs(label)} data-concern=${SHU_CONCERNS["step-row"]} data-concern-key=${this.#concernKey(at === undefined ? path : `${path}-${at}`)} @click=${onPress}>${at === undefined ? "+" : "−"}</button>`;
	}

	/** A choice among `names` for the input `name`, whose empty option shows `shown`. A choice of a type renders what follows
	 *  from that type. */
	#choice(name: string, testName: string, shown: string, names: string[], typeChoice: boolean): TemplateResult {
		const saved = this.formValues[name];
		return html`<select name=${name} class="inline-select" data-concern=${SHU_CONCERNS["step-input"]} data-concern-key=${this.#concernKey(testName)} @change=${typeChoice ? this.#onTypeChosen : nothing}>
			<option value="" ?selected=${saved === undefined}>${shown}</option>${names.map((v) => html`<option value=${v} ?selected=${v === saved}>${v}</option>`)}</select>`;
	}

	/** The picker of the record `paramName` takes: the records of its type by their titles, and the id a reader types. */
	#recordPicker(paramName: string, testName: string): TemplateResult {
		const refusal = this.referenceRefusals[paramName];
		// The combobox carries its page target to its input, so a driver fills it as a text input. A typed id is the value until a pick.
		return html`<span class="ref-input"><shu-combobox concern=${SHU_CONCERNS["step-input"]} concern-key=${this.#concernKey(testName)} placeholder=${`${testName} (pick or type id)`} .accepts=${true} .value=${valueAt(this.#referenceIds, paramName, "the id a reference holds")} .options=${this.referenceOptions[paramName] ?? []}
				@combo-change=${(e: CustomEvent<{ value: string }>) => this.#referenceIds.set(paramName, e.detail.value)}
				@input=${(e: Event) => this.#referenceIds.set(paramName, (e.composedPath()[0] as HTMLInputElement).value)}></shu-combobox>${refusal === undefined ? nothing : html`<shu-refusal .refusal=${refusal}></shu-refusal>`}</span>`;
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
		const properties = this.#inputSchemaOf(desc).properties ?? {};
		const parts = this.#sentence(desc.pattern, (name) => this.#paramInput(desc, properties, name));
		const { executed, calling } = this.#call;
		const runLabel = executed ? RERUN_LABEL : RUN_LABEL;
		const described = describedWithContract(desc);
		return html`<form class="step-form step-sentence" title=${described} ${descriptionOf(described)} @submit=${this.#onSubmit}>${parts}
			<button type="submit" class=${executed ? "pane-icon run-inline rerun" : "pane-icon run-inline"} title=${runLabel} ${labelledAs(runLabel)} ?disabled=${calling} ${controlState(ARIA_PARTS.busy, calling)} data-concern=${SHU_CONCERNS["step-run"]} data-concern-key=${this.#concernKey()}>${executed ? "↻" : "▶"}</button></form>`;
	}

	/** The step's one open input in place, a text field for a text input and else a line, with its send control and its cancel. */
	#renderInline(desc: TStepDefinition): TemplateResult {
		const name = oneOpenInput(desc, this.#link, `the call ${this.step}, filled in place,`);
		const busy = this.#call.calling;
		return html`<form class="inline" @submit=${this.#onInlineSubmit} @keydown=${this.#onInlineKey}>
			${desc.paramDomains[name] === DOMAIN_TEXT ? html`<textarea name=${name} data-concern=${SHU_CONCERNS["step-inline-field"]} data-concern-key=${this.#concernKey()} ${labelledAs(this.verb)} rows="3"></textarea>` : html`<input name=${name} data-concern=${SHU_CONCERNS["step-inline-field"]} data-concern-key=${this.#concernKey()} ${labelledAs(this.verb)} />`}
			${this.#fieldError(name)}
			<div class="inline-controls">
				<button type="button" @click=${this.#cancel}>Cancel</button>
				<button type="submit" data-concern=${SHU_CONCERNS["step-inline-send"]} data-concern-key=${this.#concernKey()} ?disabled=${busy} ${controlState(ARIA_PARTS.busy, busy)}>${this.verb}</button>
			</div>
		</form>`;
	}

	/** The link the form follows: its fixed parameters, and the placeholders of a waypoint's call it fills. */
	get #link(): { params: Record<string, unknown>; waypointFills?: TWaypointFills } {
		return { params: this.#fixed, ...(this.fills === undefined ? {} : { waypointFills: this.fills }) };
	}

	/** Calls the step with what the reader typed in place; an input left blank doesn't call it. A waypoint's call takes the value in its
	 *  open placeholder, through the one fill a card's count makes. */
	#onInlineSubmit = (e: Event): void => {
		e.preventDefault();
		const values = this.#valuesOf(e.target as HTMLFormElement);
		if (Object.values(values).every((value) => value.trim() === "")) return;
		if (this.fills === undefined) {
			void this.callStep(values);
			return;
		}
		const desc = this.#definitionFor("a call filled in place");
		const call = `the call ${this.step}, filled in place,`;
		const value = values[oneOpenInput(desc, this.#link, call)];
		void this.#send(desc.method, filledCall(desc, this.#link, value, call));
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
		if (this.unshown !== undefined) return html`<div class="step-caller"><shu-refusal .refusal=${this.unshown}></shu-refusal></div>`;
		const desc = this.definition;
		if (desc === undefined) return html`<div class="step-caller"></div>`;
		const call = this.#call;
		const returned = call.returned;
		const refusal = call.refusal;
		// The host carries its call's page target, and states the call's state, so a reader finds the form and reads how its call stands.
		this.dataset.concern = SHU_CONCERNS["step-call"];
		this.dataset.concernKey = this.#concernKey();
		if (call.executed && !call.calling) this.setAttribute(SHU_ATTR.CALL_OUTCOME, call.refusal === undefined ? CALL_OUTCOME.result : CALL_OUTCOME.error);
		else this.removeAttribute(SHU_ATTR.CALL_OUTCOME);
		ariaFlag(this, SHU_ATTR.ARIA_BUSY, call.calling);
		return html`<div class="step-caller">
			${call.executed ? html`<button type="button" class="dismiss-btn" title=${DISMISS_LABEL} ${labelledAs(DISMISS_LABEL)} @click=${() => this.remove()}>x</button>` : nothing}
			${this.auto ? nothing : this.inline ? this.#renderInline(desc) : this.#renderForm(desc)}
			${this.#entailmentTpl()}
			${call.calling ? html`<div class="loading" data-concern=${SHU_CONCERNS["step-loading"]} data-concern-key=${this.#concernKey()}>loading...</div>` : nothing}
			${returned === undefined ? nothing : html`<div>${this.#renderOutput(desc, returned.result)}</div>${this.#why(returned.result)}`}
			${refusal === undefined ? nothing : html`<div class="error"><shu-refusal .refusal=${refusal} .approval=${call.approval}></shu-refusal></div>`}
		</div>`;
	}
}

defineElement(SHU_TAG.STEP_CALLER, ShuStepCaller);
