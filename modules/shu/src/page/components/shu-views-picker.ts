/**
 * <shu-views-picker>: the views the domains declare, a row each (the view's declared title, and what it shows), as actuality's
 * domains declare them. Each row's title is a link to the view's pane, which the page follows as it follows any link to a pane.
 */
import { SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { html, css, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import { ShuElement, type TLinkedData, EmptyStateSchema } from "./shu-element.js";
import { SHU_TEST_IDS } from "../../domains/test-ids.js";
import { shuBaseStyles } from "./styles.js";
import { domainsRead } from "../controllers/registry-controller.js";
import { LoadController } from "../controllers/load-controller.js";
import { linkTpl, paneHref } from "./ref-navigation.js";
import { declaredViews, type TDeclaredView } from "../derivations/declared-views.js";
import { refusalTpl } from "./load-renders.js";

export class ShuViewsPicker extends ShuElement<typeof EmptyStateSchema> {
	/** A control doesn't contribute to a conversation's context, since it isn't a view of data. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	static styles = [
		shuBaseStyles,
		css`
		:host { display: block; padding: var(--shu-space-3) var(--shu-space-4); container-type: inline-size; }
		.views-list { list-style: none; margin: 0; padding: 0; }
		.view-row {
			display: grid; grid-template-columns: minmax(max-content, 12em) 1fr; gap: var(--shu-space-1) var(--shu-space-5); padding: var(--shu-space-2) var(--shu-space-3);
			border-bottom: var(--shu-border-w) solid var(--shu-border); align-items: baseline;
		}
		.view-row:hover { background: var(--shu-bg-hover); }
		.view-title { font-weight: 600; }
		.view-desc { color: var(--shu-fg-muted); font-size: var(--shu-font-sm); }
		/* U-DECISION: in a narrow pane a view's description takes the full row below its title, so it wraps as a sentence rather than
		   one word to a line beside the title. */
		@container (max-width: 32em) { .view-row { grid-template-columns: 1fr; } }
	`,
	];

	/** The views the picker lists, which the read of actuality's domains sets. */
	@property({ attribute: false }) accessor views: TDeclaredView[] = [];

	/** The read of actuality's domains, which declare the views the picker lists. */
	readonly #domains = new LoadController(this, domainsRead);

	constructor() {
		super(EmptyStateSchema);
	}

	protected override onConnected(): void {
		void this.#domains.run().then(() => {
			const read = this.#domains.page;
			if (read !== undefined) this.views = declaredViews(read, SHU_TAG.VIEWS_PICKER);
		});
	}

	render(): TemplateResult {
		const refused = this.#domains.render<TemplateResult | string>({
			pending: () => "",
			running: () => "",
			completed: () => "",
			failed: (refusal) => refusalTpl(refusal, this.#domains),
		});
		// U-DECISION: a row's title is a link to the view's pane, so it reads as a link, opens in a tab or copies like any reference, and
		// the page opens it beside this pane as it opens every link to a pane.
		return html`${refused}<ul class="views-list" data-testid=${SHU_TEST_IDS.VIEWS_PICKER.ROOT}>${this.views.map(
			(v) => html`
			<li class="view-row" data-testid=${`${SHU_TEST_IDS.VIEWS_PICKER.ROW}${v.component}`} data-component=${v.component}>
				<span class="view-title">${linkTpl(paneHref({ paneType: "component", tag: v.component, label: v.title }), v.title)}</span>
				<span class="view-desc">${v.description}</span>
			</li>`,
		)}</ul>`;
	}
}

defineElement(SHU_TAG.VIEWS_PICKER, ShuViewsPicker);
