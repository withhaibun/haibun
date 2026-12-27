/**
 * <shu-cell-again>: the control of a stale cell of a thread that evaluates it again. A step cell's control dispatches its step under the
 * page's own key and writes the cell with the step's path, which states it current, and shows the refusal of a part refused; while the
 * dispatch runs the control is disabled. A step cell that states the assertion set it was proved under is proved under that set, which
 * the control states, and isn't written. A question cell's control sends its question again to the model its turn named, through the
 * actions bar's ask, which replies where the question did, so the cell's turn and its response stay as they were and the new turn is a
 * branch beside them.
 */
import { html, css, nothing, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { liveStatus } from "./accessible-attributes.js";
import { recordRef } from "./shu-ref.js";
import { SHU_CONCERNS } from "../../domains/concern-targets.js";
import { SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { CELL_KIND, cellAgainOf, type TCellAgain } from "../derivations/cell-again.js";
import type { TStaleness } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import type { TPageConcern } from "../../domains/concern-targets.js";
import { recordEditOf, type TRecordEdit } from "../derivations/card-model.js";
import { chosenConversation, conversations } from "../controllers/registry-controller.js";
import { OfferedSteps, type OfferedStep } from "../controllers/pane-access-controller.js";
import { lockTpl } from "./held.js";
import { VALIDATE_STEP_METHOD } from "@haibun/core/lib/step-discovery.js";
import { stalenessBadgeTpl } from "./state-badge.js";
import { evaluateCellAgain } from "../controllers/cell-again-controller.js";
import { defineElement } from "../controllers/element-controller.js";
import type { TPageRefusal } from "../domains/refusal.js";
import { EmptyStateSchema, ShuElement, type TLinkedData } from "./shu-element.js";
import { shuBaseStyles } from "./styles.js";
import { refusalTpl } from "./load-renders.js";

// X-DECISION: the control is beside a record's stale badge, in the record's view and on the record's card in a thread, since each reads
// the record's staleness. A question cell sent again isn't written: it stays flagged as the record of what its model was sent, and its
// new turn is a branch beside it.
/** What each kind of cell's control states. */
const CONTROL_SAID = { [CELL_KIND.step]: "Evaluate again", [CELL_KIND.question]: "Ask again" } as const;

export class ShuCellAgain extends ShuElement<typeof EmptyStateSchema> {
	/** A control isn't a view of data, so it doesn't contribute to a conversation's context. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	static styles = [shuBaseStyles, css`:host { display: inline-flex; flex-wrap: wrap; gap: var(--shu-space-3); align-items: baseline; }`];

	/** The stale cell the control evaluates again. */
	@property({ attribute: false }) accessor cell: TCellAgain | undefined = undefined;
	/** The write the cell's read offers of it, which a step cell's dispatch writes it through. */
	@property({ attribute: false }) accessor edit: TRecordEdit | undefined = undefined;

	/** Whether a step cell's dispatch runs, the refusal of the last one, and the assertion set the last one was proved under. */
	#running = false;
	#refusal: TPageRefusal | undefined = undefined;
	#provedAssuming: TIndividualAddress | undefined = undefined;

	readonly #offered = new OfferedSteps(this, () => this.pane);

	constructor() {
		super(EmptyStateSchema);
	}

	/** The cell this control renders. A control rendered without one is a fault in the view that renders it. */
	private get shown(): TCellAgain {
		if (this.cell === undefined) throw new Error(`<${SHU_TAG.CELL_AGAIN}> has no cell to render. Set its cell property where it is rendered.`);
		return this.cell;
	}

	/** The steps a press calls: those that resolve a step cell's statement and write the cell, or the one that sends a question cell's turn, undefined where the
	 *  reader hasn't chosen a conversation. */
	private offered(cell: TCellAgain): OfferedStep | undefined {
		if (cell.kind === CELL_KIND.step) return this.#offered.named(VALIDATE_STEP_METHOD, ...(this.edit === undefined ? [] : [this.edit({}).method]));
		const conversation = chosenConversation();
		return conversation === undefined ? undefined : this.#offered.offer(conversation.steps.ask);
	}

	private onPress = (cell: TCellAgain): void => {
		if (cell.kind === CELL_KIND.question) {
			const { kind: _kind, ...again } = cell;
			document.dispatchEvent(new CustomEvent(SHU_EVENT.QUESTION_AGAIN, { detail: again }));
			return;
		}
		void this.dispatchStep(cell);
	};

	/** Dispatches the step cell `cell` again, and holds the refusal of a part refused. */
	private async dispatchStep(cell: Extract<TCellAgain, { kind: typeof CELL_KIND.step }>): Promise<void> {
		this.#running = true;
		this.#refusal = undefined;
		this.#provedAssuming = undefined;
		this.requestUpdate();
		const { kind: _kind, ...dispatched } = cell;
		const outcome = await evaluateCellAgain({ ...dispatched, edit: this.edit });
		this.#running = false;
		this.#refusal = outcome.ok ? undefined : outcome.refusal;
		this.#provedAssuming = outcome.ok && "assuming" in outcome.value ? outcome.value.assuming : undefined;
		this.requestUpdate();
	}

	render(): TemplateResult {
		const cell = this.shown;
		const key = cell.kind === CELL_KIND.step ? cell.cell.id : cell.question;
		const proved = this.#provedAssuming;
		const said = CONTROL_SAID[cell.kind];
		const offered = this.offered(cell);
		// A row or a card that holds the control selects on a press, so a press on the control stops at it.
		const press = (e: Event): void => {
			e.stopPropagation();
			if (offered === undefined) this.onPress(cell);
			else offered.press(() => this.onPress(cell));
		};
		return html`<button type="button" data-concern=${SHU_CONCERNS["cell-again"]} data-concern-key=${key} title=${offered?.titled(said) ?? said} ?disabled=${this.#running} @click=${press}>${lockTpl(offered)}${said}</button>
			${
				proved === undefined
					? nothing
					: html`<span data-concern=${SHU_CONCERNS["cell-proved-assuming"]} data-concern-key=${key} ${liveStatus(`Proved assuming ${proved.persistedAs} ${proved.id}`)}>Proved assuming ${recordRef(proved)}, which records no step.</span>`
			}
			${this.#refusal === undefined ? nothing : refusalTpl(this.#refusal)}`;
	}
}

defineElement(SHU_TAG.CELL_AGAIN, ShuCellAgain);

/** The staleness badge `stale` states of the record `record` under `concern`, held as `vertex` with the records `addressees` its
 *  `addressedTo` edges name, and beside it the control that evaluates the record again where it is a stale cell, which writes it through
 *  the call its read states under its `edit` link. */
export function staleCellTpl(
	record: TIndividualAddress,
	vertex: Readonly<Record<string, unknown>>,
	addressees: readonly TIndividualAddress[],
	stale: TStaleness,
	concern: TPageConcern,
	of?: string,
): TemplateResult | typeof nothing {
	const badge = stalenessBadgeTpl(stale, record, concern, of);
	const cell = cellAgainOf(
		record,
		vertex,
		addressees,
		stale,
		conversations().map(({ targetType }) => targetType),
	);
	return cell === undefined ? badge : html`${badge} <shu-cell-again .cell=${cell} .edit=${recordEditOf(vertex)}></shu-cell-again>`;
}
