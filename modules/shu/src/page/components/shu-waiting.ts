/**
 * <shu-waiting>: a wait, which every view that waits states alike: the words of what it waits for, which the view gives as its text, the data its read returns as a small graph of its types
 * (`read-figure.ts`), and how long it has waited. Where the page can't tell the data, as while it reads the steps that declare it or a part of its code, the wait draws what is loaded instead
 * (`page/adapters/page-loads.ts`). A view that follows a wait of another kind, such as a turn's calls, gives its stages.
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
import { READ_FIGURE_CSS, readFigureTpl } from "./read-figure.js";
import { STAGES_FIGURE_CSS, stagesFigureTpl } from "./stages-figure.js";

export class ShuWaiting extends ShuElement<typeof EmptyStateSchema> {
	/** A wait is part of the view that shows it, so it doesn't contribute to a conversation's context on its own. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	static styles = css`
		:host { display: inline; }
		:host([whole]) { display: grid; justify-items: center; gap: var(--shu-space-2); }
		${unsafeCSS(STAGES_FIGURE_CSS)}
		${unsafeCSS(READ_FIGURE_CSS)}
	`;

	/** What stops the view's read, by which the page knows the loads of it. */
	@property({ attribute: false }) accessor reading: AbortSignal | undefined;
	/** The stages of a wait that isn't a read of the page. */
	@property({ attribute: false }) accessor stages: readonly TStage[] | undefined;

	/** Whether the wait has a region of its own, where its data is drawn as a graph, and not a place in a line of text. */
	@property({ type: Boolean, reflect: true }) accessor whole = false;

	readonly #wait = new WaitController(this);

	constructor() {
		super(EmptyStateSchema);
	}

	render(): TemplateResult {
		const { waited } = this.#wait;
		const { needed, made, shape } = this.stages === undefined ? this.#wait.stages(this.reading) : { needed: [], made: this.stages, shape: undefined };
		const lasted = waited < SAID_FROM_MS ? nothing : html` <span class="waited">${spanSaid(waited)}</span>`;
		if (shape === undefined) return html`<span>${stagesFigureTpl(html`<slot></slot>`, { needed, made })}${lasted}</span>`;
		return html`<span><slot></slot>${lasted}</span> ${readFigureTpl(shape)}`;
	}
}

defineElement(SHU_TAG.WAITING, ShuWaiting);
