/**
 * <shu-waiting>: a wait, which every view that waits states alike, as a small graph: the words of what it waits for, which the view gives as its text, in the centre, the stages of it around them, and how long
 * it has waited. The stages are the page's own loads (`page/adapters/page-loads.ts`): those that every read waits for, and those of the view's read, which its signal names. A view
 * that follows a wait of another kind, such as a turn's calls, gives its stages.
 */
import { css, html, nothing, unsafeCSS, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import { SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { WaitController } from "../controllers/wait-controller.js";
import { SAID_FROM_MS } from "../derivations/stages.js";
import { spanSaid } from "../derivations/time-format.js";
import type { TStage } from "../domains/stage.js";
import { EmptyStateSchema, ShuElement, type TLinkedData } from "./shu-element.js";
import { STAGES_FIGURE_CSS, stagesFigureTpl } from "./stages-figure.js";

export class ShuWaiting extends ShuElement<typeof EmptyStateSchema> {
	/** A wait is part of the view that shows it, so it doesn't contribute to a conversation's context on its own. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	static styles = css`
		:host { display: inline; }
		${unsafeCSS(STAGES_FIGURE_CSS)}
	`;

	/** What stops the view's read, by which the page knows the loads of it. */
	@property({ attribute: false }) accessor reading: AbortSignal | undefined;
	/** The stages of a wait that isn't a read of the page. */
	@property({ attribute: false }) accessor stages: readonly TStage[] | undefined;

	readonly #wait = new WaitController(this);

	constructor() {
		super(EmptyStateSchema);
	}

	render(): TemplateResult {
		const { waited } = this.#wait;
		const around = this.stages === undefined ? this.#wait.stages(this.reading) : { needed: [], made: this.stages };
		return html`${stagesFigureTpl(html`<slot></slot>`, around)}${waited < SAID_FROM_MS ? nothing : html` <span class="waited">${spanSaid(waited)}</span>`}`;
	}
}

defineElement(SHU_TAG.WAITING, ShuWaiting);
