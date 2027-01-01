/**
 * <shu-waiting>: a wait, which every view that waits states alike: the words of what it waits for, which the view gives as its text, the figure of the stages it still waits for, each by its name, and how long
 * it has waited. The stages are the page's own loads (`page/adapters/page-loads.ts`): those of the view's read, which its signal names, after those that every read waits for. A view
 * that follows a wait of another kind, such as a turn's calls, gives its stages.
 */
import { css, html, nothing, unsafeCSS, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import { SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { WaitController } from "../controllers/wait-controller.js";
import { SAID_FROM_MS } from "../derivations/stages.js";
import { spanSaid } from "../derivations/time-format.js";
import { STAGE_STATUS, type TStage } from "../domains/stage.js";
import { EmptyStateSchema, ShuElement, type TLinkedData } from "./shu-element.js";
import { STAGES_FIGURE_CSS, stagesFigureTpl } from "./stages-figure.js";

export class ShuWaiting extends ShuElement<typeof EmptyStateSchema> {
	/** A wait is part of the view that shows it, so it doesn't contribute to a conversation's context on its own. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	static styles = css`
		:host { display: inline; }
		.stages { margin-inline-start: var(--shu-space-2); }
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
		const awaited = (this.stages ?? this.#wait.stages(this.reading)).filter(({ status }) => status !== STAGE_STATUS.completed);
		return html`<slot></slot>${awaited.length === 0 ? nothing : stagesFigureTpl(awaited)}${waited < SAID_FROM_MS ? nothing : html` <span class="waited">${spanSaid(waited)}</span>`}`;
	}
}

defineElement(SHU_TAG.WAITING, ShuWaiting);
