/**
 * The actions bar's step mode: the steps actuality offers, the step input line, and a caller for the step a reader picks,
 * opened in the bar's history. The understanding commands come first, then the selected type's kaname steps and its other
 * steps, marked, then every other step; each shows its description. A choice of a type beside the input line limits the steps to those whose
 * declaration states that a call takes, returns or changes records of the type, or takes records of any type. A reader who picks another step
 * before running the last caller replaces that caller rather than adding a second, and each caller is numbered among
 * the callers of its method, so the keys of its page targets stay unique across repeated calls.
 */
import { StepValidationSchema } from "@haibun/core/lib/step-discovery.js";
import { html, nothing, type TemplateResult } from "lit";
import { ANY_TYPE_LABEL, RPC_METHOD, SHU_TAG, STEP_INPUT_PLACEHOLDER, STEP_TYPE_LABEL, STEP_TYPE_TITLE } from "../../domains/elements.js";
import { prettifyGwta, VALIDATE_STEP_METHOD, waypointMark, type TPredicate, type TStepDefinition } from "@haibun/core/lib/step-discovery.js";
import { WAYPOINT_ENSURE_METHOD } from "@haibun/core/lib/steps/domains/waypoint-call.js";
import { actionsRequired } from "@haibun/core/lib/domains/actions.js";
import { contractLines, contractProducts } from "@haibun/core/lib/contract.js";
import type { TEntailment } from "@haibun/core/lib/records/domains/claim.js";
import { StepCallController } from "../controllers/step-call-controller.js";
import { concernedTypes, offersAsk, getAvailablePredicates, getDeclaredSteps, StepsChangedController } from "../controllers/registry-controller.js";
import { pageLacks } from "../controllers/authority-controller.js";
import { OfferedSteps } from "../controllers/pane-access-controller.js";
import type { TColumnPane } from "../controllers/column-pane-context.js";
import { lockedStepTitle } from "../derivations/record-steps.js";
import { concerningOfPredicate, concerningOfStep, type TConcernedTypes } from "../derivations/steps.js";
import { pageConcern, SHU_CONCERNS } from "../../domains/concern-targets.js";
import type { TComboboxOption } from "../../domains/schemas.js";
import type { TControllerHost } from "./controller-host.js";
import type { ShuActivityHistory } from "./shu-activity-history.js";
import type { ShuCombobox } from "./shu-combobox.js";
import type { ShuStepCaller } from "./shu-step-caller.js";
import { labelledAs } from "./accessible-attributes.js";
import { callRefusalTpl } from "./load-renders.js";
import { optionTpl } from "./option.js";
import "./shu-step-caller.js";
import "./shu-combobox.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";
import { SHU_SYMBOLS } from "../../domains/symbols.js";

/** What opens a step's caller: fixed arguments, whether it runs at once, the starting values its inputs show, and what a typed
 *  claim checks. */
type TStepOpening = { args?: Record<string, unknown>; auto?: boolean; values?: Record<string, string>; entailment?: TEntailment };

/** What marks a step offered for the selected type. */
export const FOR_THE_TYPE = `${SHU_SYMBOLS.forTheType.glyph} `;
/** What marks a step the page may not call. A pick of it opens the bar's access, which states the action it lacks and links what gives it. */
export const LOCKED = `${SYMBOLS.locked.glyph} `;

/** The line under a step option: the domains of its inputs and of its output, `A, B → C`, or fewer parts where it
 *  declares fewer. */
export function stepSecondary(step: TStepDefinition): string {
	const inputs = Object.values(step.paramDomains).join(", ");
	const output = contractProducts(step).domain ?? "";
	if (inputs && output) return `${inputs} ${SYMBOLS.leadsTo.glyph} ${output}`;
	if (inputs) return inputs;
	if (output) return `${SYMBOLS.leadsTo.glyph} ${output}`;
	return "";
}

/** What an option reveals when focused: what the step does, each input's domain, the output's, the types whose records it changes, the capability it
 *  requires and its contract's sentences.
 *  The label already shows the pattern, so this does not repeat it. */
export function stepDetails(step: TStepDefinition): string {
	const lines: string[] = [step.description];
	if (Object.keys(step.paramDomains).length > 0) {
		lines.push("inputs:");
		for (const [name, domain] of Object.entries(step.paramDomains)) lines.push(`  ${name}: ${domain}`);
	}
	const { domain } = contractProducts(step);
	if (domain) lines.push(`outputs: ${domain}`);
	if (step.contract?.changes !== undefined) lines.push(`changes: ${step.contract.changes.join(", ")}`);
	lines.push(`requires: ${actionsRequired(step).join(", ")}`);
	return [...lines, ...contractLines(step.contract)].join("\n");
}

/** The understanding commands, which work on anything a reader is shown. */
export const UNDERSTANDING_STEPS: readonly string[] = [RPC_METHOD.SHOW_AXIOMS, RPC_METHOD.SHOW_DERIVATION, RPC_METHOD.SHOW_UNIFICATION, RPC_METHOD.SHOW_GRAPH_VIEW];

/** The step options: the understanding commands, then the selected type's kaname steps and its other steps, marked, then every
 *  other step the page may call, then each step it may not, locked, with the action it lacks. Each option states its description, and its value is
 *  the step's full method, since a step's own name can repeat across steppers. */
export function stepOptions(declared: readonly TStepDefinition[], forTheType: readonly TStepDefinition[]): TComboboxOption[] {
	const lacked = new Map(declared.map((step) => [step, pageLacks(step)]));
	const steps = declared.filter((step) => lacked.get(step) === undefined);
	const option = (step: TStepDefinition, mark?: string, secondary = stepSecondary(step)): TComboboxOption => ({
		value: step.method,
		label: prettifyGwta(step.pattern),
		mark,
		secondary,
		details: stepDetails(step),
	});
	const understanding = UNDERSTANDING_STEPS.flatMap((method) => steps.filter((step) => step.method === method));
	const typeSteps = [...forTheType.filter((step) => step.kaname), ...forTheType.filter((step) => !step.kaname)].filter(
		(step) => lacked.get(step) === undefined && !UNDERSTANDING_STEPS.includes(step.method),
	);
	const placed = new Set([...understanding, ...typeSteps].map((step) => step.method));
	return [
		...understanding.map((step) => option(step)),
		...typeSteps.map((step) => option(step, FOR_THE_TYPE)),
		...steps.filter((step) => !placed.has(step.method)).map((step) => option(step)),
		...[...lacked].flatMap(([step, lacks]) => (lacks === undefined ? [] : [option(step, LOCKED, lockedStepTitle(stepSecondary(step), lacks).trim())])),
	];
}

/** The options of the waypoints actuality holds: each outcome as a sentence, marked with its description as a waypoint with the
 *  library that states its rule. Each option's value is the outcome, which a pick opens as the statement of the step that ensures it. */
export const waypointOptions = (predicates: readonly TPredicate[]): TComboboxOption[] =>
	predicates.flatMap(({ name, waypoint, description }) =>
		waypoint === undefined || description === undefined ? [] : [{ value: name, label: prettifyGwta(name), secondary: waypointMark(description, waypoint) }],
	);

/** The concern under which the call that resolves a typed statement shows: the selector a reader types it in. */
const STATEMENT_CONCERN = pageConcern("step-select");

/** What the steps read from the bar: the selected type, the history in which callers open, and the bar's pane, undefined outside a pane. */
type TActionsBarStepsDeps = { selectedLabel: () => string; history: ShuActivityHistory; pane: () => TColumnPane | undefined };

export class ActionsBarSteps {
	readonly #host: TControllerHost;
	readonly #deps: TActionsBarStepsDeps;
	/** Every step actuality declares, those the page may not call among them. */
	#steps: TStepDefinition[] = [];
	/** The outcomes of the waypoints actuality holds, offered beside the steps. */
	#outcomes: TComboboxOption[] = [];
	/** Whether the steps read last declare a step that sends a turn. A mode chosen before the steps are read waits for them. */
	#asks = false;
	/** The call that resolves the statement a reader typed to the step it states, which opens that step's caller with the statement's values for the
	 *  reader to check before the call. The selector's line shows why a statement doesn't resolve to one step. */
	readonly #statement: StepCallController;
	/** The steps the bar offers: the one that resolves a typed statement, and the one whose caller a reader opened last. */
	readonly #offered: OfferedSteps;
	/** The step whose caller a reader opened last. */
	#opened: string | undefined = undefined;
	/** The step the selector shows as chosen. */
	#chosen = "";
	/** The type the selector's options are limited to, empty for any. */
	#limit = "";
	/** The types whose records each option concerns, by the option's value: a step's method or a waypoint's outcome. */
	#concerned: ReadonlyMap<string, TConcernedTypes> = new Map();
	/** The selector's options, with the selected type and the limit that made them. */
	#optionsHeld: { label: string; limit: string; options: TComboboxOption[] } | undefined = undefined;

	constructor(host: TControllerHost, deps: TActionsBarStepsDeps) {
		this.#host = host;
		this.#deps = deps;
		this.#offered = new OfferedSteps(host, deps.pane);
		this.#statement = new StepCallController(host, (outcome) => {
			if (!outcome.ok) return;
			const validation = StepValidationSchema.parse(outcome.value);
			if (validation.valid) return this.pick(validation.method, { values: validation.values, entailment: validation.entailment });
			const { error, remedy } = validation;
			this.#statement.refuseInput(VALIDATE_STEP_METHOD, STATEMENT_CONCERN, { error, ...(remedy === undefined ? {} : { remedy }) });
		});
		new StepsChangedController(host, () => this.load());
	}

	/** Whether actuality offers the step that sends a turn, which states whether a chosen Ask mode renders. A page that carries a
	 *  record of actuality has no deployment to send a turn to, so it doesn't offer one. */
	get offersAsk(): boolean {
		return this.#asks;
	}

	/** Read the steps actuality declares, and render with them. */
	async load(): Promise<void> {
		const predicates = await getAvailablePredicates();
		this.#steps = await getDeclaredSteps();
		this.#outcomes = waypointOptions(predicates);
		const waypoints = predicates.filter(({ name }) => this.#outcomes.some(({ value }) => value === name));
		this.#concerned = new Map([
			...this.#steps.map((step) => [step.method, concernedTypes(concerningOfStep(step))] as const),
			...waypoints.map((waypoint) => [waypoint.name, concernedTypes(concerningOfPredicate(waypoint))] as const),
		]);
		// A limit to a type no step concerns any more would leave a choice the select doesn't offer.
		if (!this.#types().includes(this.#limit)) this.#limit = "";
		this.#asks = offersAsk();
		this.#optionsHeld = undefined;
		this.#host.requestUpdate();
	}

	/** Select the step in the selector and open its caller with the options given. */
	pick(method: string, options: TStepOpening): void {
		this.#chosen = method;
		this.#host.requestUpdate();
		this.open(method, options);
	}

	/**
	 * Open a caller for the step, by its method or its name, at the end of the history, or the bar's access where the page lacks its action. The last caller is removed first where it has not run and
	 * the new one doesn't carry fixed arguments, so a reader trying steps keeps one caller. A caller carries the method it
	 * calls and its number among the callers of that method, which the keys of its page targets carry: the new caller takes one
	 * past the highest number still standing, so a reader dismissing a caller never hands its number to the next, and every
	 * caller keeps the page target of its own call. The newest caller is kept in view.
	 */
	open(step: string, opening: TStepOpening): void {
		const offered = this.#offered.named(step);
		this.#opened = offered.method;
		this.#host.requestUpdate();
		offered.press(() => this.#openCaller(offered.method, opening));
	}

	#openCaller(method: string, { args, auto, values, entailment }: TStepOpening): void {
		const history = this.#deps.history;
		const last = history.querySelector<ShuStepCaller>(`${SHU_TAG.STEP_CALLER}:last-of-type`);
		if (last?.uncalled === true && !args && !auto) last.remove();
		const highestStanding = Array.from(history.querySelectorAll<ShuStepCaller>(`${SHU_TAG.STEP_CALLER}[method="${method}"]`)).reduce(
			(highest, standing) => Math.max(highest, Number(standing.callIndex)),
			-1,
		);
		const caller = document.createElement(SHU_TAG.STEP_CALLER) as ShuStepCaller;
		caller.setAttribute("step", method);
		caller.setAttribute("method", method);
		caller.setAttribute("call-index", String(highestStanding + 1));
		if (args) caller.setAttribute("params", JSON.stringify(args));
		if (auto) caller.setAttribute("auto", "");
		if (values) caller.values = values;
		if (entailment) caller.entailment = entailment;
		history.append(caller);
	}

	/** The step mode's input line: the mode toggle, and the step selector once actuality offers steps, those for the selected type first, over the
	 *  refusal of the statement typed last. */
	template(modeToggle: TemplateResult): TemplateResult {
		this.#offered.named(VALIDATE_STEP_METHOD);
		if (this.#opened !== undefined) this.#offered.named(this.#opened);
		const selector =
			this.#steps.length > 0
				? html`<shu-combobox class="step-combo"
					concern=${SHU_CONCERNS["step-select"]}
					placeholder=${STEP_INPUT_PLACEHOLDER}
					.options=${this.#options()}
					.value=${this.#chosen}
					.accepts=${true}
					@combo-change=${this.#onComboChange}></shu-combobox>`
				: nothing;
		return html`
			<div class="input-line">
				${modeToggle}
				${this.#typeLimit()}
				${selector}
			</div>
			${callRefusalTpl(this.#statement)}`;
	}

	/** The types some option concerns, in alphabetical order. */
	#types(): string[] {
		return [...new Set([...this.#concerned.values()].flatMap(({ types }) => types))].sort();
	}

	/** The choice of the type the options are limited to, where some option concerns a type. */
	#typeLimit(): TemplateResult | typeof nothing {
		const types = this.#types();
		if (types.length === 0) return nothing;
		const onChange = (e: Event): void => {
			this.#limit = (e.currentTarget as HTMLSelectElement).value;
			this.#host.requestUpdate();
		};
		return html`<select class="step-type" title=${STEP_TYPE_TITLE} ${labelledAs(STEP_TYPE_LABEL)} data-concern=${SHU_CONCERNS["step-type"]} @change=${onChange}>
			${optionTpl("", this.#limit, ANY_TYPE_LABEL)}${types.map((type) => optionTpl(type, this.#limit))}</select>`;
	}

	/** The selector's options: the steps, those of the type the options are limited to, or else of the selected type, first, then the waypoints'
	 *  outcomes. They are kept until the steps, the outcomes, the selected type or the limit change. */
	#options(): TComboboxOption[] {
		const [label, limit] = [this.#deps.selectedLabel(), this.#limit];
		if (this.#optionsHeld?.label !== label || this.#optionsHeld.limit !== limit) {
			const ofType = (value: string, type: string): boolean => this.#concerned.get(value)?.types.includes(type) === true;
			const within = (value: string): boolean => limit === "" || ofType(value, limit) || this.#concerned.get(value)?.any === true;
			const offered = this.#steps.filter(({ method }) => within(method));
			const first = offered.filter((step) => ofType(step.method, limit === "" ? label : limit));
			this.#optionsHeld = { label, limit, options: [...stepOptions(offered, first), ...this.#outcomes.filter(({ value }) => within(value))] };
		}
		return this.#optionsHeld.options;
	}

	/** Filters the steps by `text`, as the reader typing it in the step selector does. */
	enter(text: string): void {
		const selector = this.inputElement;
		if (!selector) throw new Error("the actions bar has no step selector to type into: the selector appears once actuality offers at least one step");
		selector.enter(text);
	}

	/** The step selector, where the bar renders it. */
	get inputElement(): ShuCombobox | null {
		return this.#host.renderRoot.querySelector<ShuCombobox>(".step-combo");
	}

	/** Moves the focus to the step selector, where actuality offers steps. */
	focus(): void {
		this.inputElement?.focus();
	}

	/** A pick of a step opens its caller, and a pick of a waypoint's outcome the caller of the step that ensures it; text that doesn't
	 *  name either is a statement, resolved to the step it states. */
	#onComboChange = (e: CustomEvent): void => {
		const method = e.detail?.value;
		if (!method) return;
		if (this.#outcomes.some((outcome) => outcome.value === method)) return this.open(WAYPOINT_ENSURE_METHOD, { args: { outcome: method } });
		if (!this.#steps.some((step) => step.method === method))
			return this.#offered.named(VALIDATE_STEP_METHOD).press(() => void this.#statement.call(VALIDATE_STEP_METHOD, { text: method }, STATEMENT_CONCERN));
		this.#chosen = method;
		this.open(method, {});
	};
}
