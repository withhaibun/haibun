/**
 * <shu-authoring>: where a person authors what an instance declares: the form of the step that declares a type, the form that saves a
 * waypoint's rule, a class expression's form, whose input shows the expression's first members as a person types it, and the
 * declarations saved. Each form is the step's own (`<shu-step-caller>`), so a call passes the capability gate, the validation and the
 * refusals it passes anywhere else, and the view reads the saved declarations again as one of its forms returns and as the store
 * announces one.
 */
// C-DECISION: the view composes the forms of the steps that declare, rather than an editor with a save of its own, so a step's inputs,
// its preview and its refusals are stated once. The preview's form is first, since a person reads an expression's members before
// saving a rule or a type that uses it.
import { html, css, nothing, type TemplateResult } from "lit";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { VARIABLES_STEPPER } from "@haibun/core/steps/domains/variables-actions.js";
import { WAYFARE_STEPPER } from "@haibun/core/lib/steps/domains/waypoint-call.js";
import type { TGraphQueryResult } from "@haibun/core/lib/steps/domains/quad-types.js";
import type { TStepDefinition } from "@haibun/core/lib/step-discovery.js";
import { pageConcern, SHU_CONCERNS } from "../../domains/concern-targets.js";
import { AUTHORING_CALL, RPC_METHOD, SHU_EVENT, SHU_TAG, SHU_VIEW_TITLE } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { LoadController } from "../controllers/load-controller.js";
import { listRecords } from "../controllers/read-controller.js";
import { idOf } from "../controllers/record-controller.js";
import { availableStepsRead, typeProducedBy } from "../controllers/registry-controller.js";
import { TypeChangesController } from "../controllers/type-changes-controller.js";
import type { TPageRefusal } from "../domains/refusal.js";
import { emptyState } from "./empty-state.js";
import { loadRenders, refusalTpl } from "./load-renders.js";
import { EmptyStateSchema, ShuElement, type TLinkedData } from "./shu-element.js";
import { recordRef, typeRef } from "./shu-ref.js";
import { shuBaseStyles } from "./styles.js";
import "./shu-step-caller.js";

/** A form of the view: the step it calls, and what a person does with it. */
type TAuthoringForm = { method: string; title: string; use: string };

/** The view's forms, in the order a person uses them. */
export const AUTHORING_FORMS: readonly TAuthoringForm[] = [
	{
		method: RPC_METHOD.INDIVIDUALS_OF,
		title: "Preview a class expression",
		use: "Shows the first records the expression entails as it is typed, before a type or a rule uses it.",
	},
	{
		method: stepMethodName(VARIABLES_STEPPER, "defineHypermediaDomain"),
		title: "Declare a type",
		use: "Declares a type by its name and its declaration, such as “id, with name, stored at private”, and saves it.",
	},
	{
		method: stepMethodName(WAYFARE_STEPPER, "saveDeclaration"),
		title: "Save a waypoint's rule",
		use: "Takes the wayfare's lines, one a line, and then the waypoint line, and saves them as one declaration.",
	},
];

/** What the list states before a declaration is saved. */
export const NONE_SAVED = "No declaration is saved yet.";

/** The type the view's forms save, as the steps they call declare it, or undefined where the page holds none that saves. */
const savedType = (): string | undefined => AUTHORING_FORMS.map(({ method }) => typeProducedBy(method)).find((type) => type !== undefined);

/** The type the view's forms save. Throws where no step the page holds saves one. */
function requiredSavedType(): string {
	const type = savedType();
	if (type === undefined) throw new Error("no step of the authoring view's forms states that it returns a persisted type");
	return type;
}

export class ShuAuthoring extends ShuElement<typeof EmptyStateSchema> {
	static styles = [
		shuBaseStyles,
		css`
			:host { display: block; overflow: auto; padding: var(--shu-space-3) var(--shu-space-4); }
			section { margin-block-end: var(--shu-space-5); }
			h3 { margin: 0 0 var(--shu-space-1); font-size: var(--shu-font-md); }
			p { margin: 0 0 var(--shu-space-2); color: var(--shu-fg-muted); font-size: var(--shu-font-sm); }
			ul { margin: 0; padding-left: var(--shu-space-5); }
		`,
	];

	/** The steps this instance declares, by which the view shows the forms it can offer. */
	readonly #steps = new LoadController<TStepDefinition[]>(this, availableStepsRead, ({ ok }) => {
		if (ok && savedType() !== undefined) void this.#saved.run();
	});
	/** The declarations saved. */
	readonly #saved = new LoadController<TGraphQueryResult>(this, () => listRecords(requiredSavedType(), "the saved declarations"));
	/** The refusal of the last read that followed a change, while the list shows what the read before it returned. */
	#refusal: TPageRefusal | undefined = undefined;

	readonly #changes = new TypeChangesController(this, savedType, () => void this.#follow());

	constructor() {
		super(EmptyStateSchema);
	}

	/** The saved declarations the view lists, by what each declares. */
	summarizeForContext(): TLinkedData | null {
		const saved = this.#saved.page;
		return saved === undefined ? null : { "@type": requiredSavedType(), name: SHU_VIEW_TITLE.authoring, items: saved.vertices.map((row) => ({ id: idOf(row) })) };
	}

	protected override onConnected(): void {
		void this.#steps.run();
		// A store that keeps no database doesn't announce a record's write, so the view reads again after a form of its own returns too.
		this.autoListen(this.renderRoot, SHU_EVENT.STEP_SUCCESS, () => void this.#follow());
	}

	/** Reads the saved declarations again after one is written. */
	async #follow(): Promise<void> {
		if (savedType() === undefined) return;
		this.#refusal = await this.#saved.reread();
		this.requestUpdate();
	}

	/** The forms of the steps this instance declares. */
	#formsTpl(steps: readonly TStepDefinition[]): TemplateResult[] {
		const declared = new Set<string>(steps.map(({ method }) => method));
		return AUTHORING_FORMS.filter(({ method }) => declared.has(method)).map(
			({ method, title, use }) => html`<section data-concern=${SHU_CONCERNS["authoring-form"]} data-concern-key=${method}>
				<h3>${title}</h3><p>${use}</p>
				<shu-step-caller step=${method} call-index=${AUTHORING_CALL}></shu-step-caller>
			</section>`,
		);
	}

	#savedTpl({ vertices }: TGraphQueryResult): TemplateResult {
		const persistedAs = requiredSavedType();
		if (vertices.length === 0) return emptyState({ message: NONE_SAVED, next: html`A form above saves one as a ${typeRef(persistedAs)}.` });
		return html`<ul>${vertices.map((row) => {
			const id = idOf(row);
			return html`<li>${recordRef({ persistedAs, id }, id, pageConcern("authoring-saved-row", id))}</li>`;
		})}</ul>`;
	}

	render(): TemplateResult {
		return html`${this.#steps.render<TemplateResult | TemplateResult[]>({ ...loadRenders(html`Reading the steps that declare`), completed: (steps) => this.#formsTpl(steps) })}
			${
				savedType() === undefined
					? nothing
					: html`<section data-concern=${SHU_CONCERNS["authoring-saved"]}>
				<h3>Saved declarations</h3>
				${this.#refusal === undefined ? nothing : refusalTpl(this.#refusal)}
				${this.#saved.render({ ...loadRenders(html`Reading the saved declarations`), completed: (saved) => this.#savedTpl(saved) })}
			</section>`
			}`;
	}
}

defineElement(SHU_TAG.AUTHORING, ShuAuthoring);
