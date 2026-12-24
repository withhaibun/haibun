/**
 * <shu-breadcrumb>: breadcrumb trail showing query context and open columns.
 *
 * Trail: [query label] › [column 1] › [column 2] › ...
 * Clicking a crumb dispatches `breadcrumb-nav` with { index, subject }.
 */
import { html, css, type TemplateResult } from "lit";
import { ShuElement, type TLinkedData } from "./shu-element.js";
import { shuBaseStyles } from "./styles.js";
import { BreadcrumbSchema } from "../../domains/schemas.js";
import { SHU_TAG, NOTHING_SELECTED_LABEL } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { SHU_SYMBOLS } from "../../domains/symbols.js";

class ShuBreadcrumb extends ShuElement<typeof BreadcrumbSchema> {
	/** A control doesn't contribute to a conversation's context, since it isn't a view of data. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	static styles = [
		shuBaseStyles,
		// The search's entry takes the width its text needs rather than the width left over.
		css`
			:host { display: flex; align-items: center; gap: 0; overflow: hidden; min-width: 0; flex: 1; }
			.crumb { cursor: pointer; color: var(--shu-fg-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 200px; padding: var(--shu-space-1) var(--shu-space-2); border-radius: var(--shu-radius); }
			.crumb:first-child { flex: 0 0 auto; display: flex; align-items: center; }
			.crumb:hover { color: var(--shu-fg); text-decoration: underline; }
			.crumb.active { background: var(--shu-accent); color: var(--shu-accent-fg); font-weight: 500; }
			.crumb-sep { color: var(--shu-fg-faded); padding: 0 var(--shu-space-1); flex-shrink: 0; }
		`,
	];

	constructor() {
		super(BreadcrumbSchema, { queryLabel: NOTHING_SELECTED_LABEL, columns: [], activeIndex: 0 });
	}

	/** Replace the trail in one batched mutation. Renamed from the original `update` to avoid clashing with Lit's reactive `update(changedProperties)` lifecycle method. */
	setTrail(queryLabel: string, columns: string[], activeIndex: number): void {
		this.setState({ queryLabel: queryLabel || NOTHING_SELECTED_LABEL, columns, activeIndex: Math.min(activeIndex, columns.length) });
	}

	get activeIndex(): number {
		return this.state.activeIndex;
	}

	protected override onConnected(): void {
		// A press inside a crumb must not bubble on: the pane around it starts a drag from one, which would defeat the
		// crumb's click. The pane still activates, since it watches for the press on the way down rather than up.
		this.autoListen(this, "pointerdown", this.stopProp);
	}

	private stopProp = (e: Event): void => {
		const target = e.composedPath()[0] as HTMLElement | undefined;
		if (target?.closest(".crumb")) e.stopPropagation();
	};

	private onCrumb =
		(idx: number) =>
		(e: Event): void => {
			e.stopPropagation();
			this.setState({ activeIndex: idx });
			const subject = idx > 0 ? this.state.columns[idx - 1] : undefined;
			this.dispatchEvent(new CustomEvent("breadcrumb-nav", { bubbles: true, composed: true, detail: { index: idx, subject } }));
		};

	render(): TemplateResult {
		const { queryLabel, columns, activeIndex } = this.state;
		const crumbs = [queryLabel, ...columns];
		// The search's entry states the type the search reads and what it found.
		return html`${crumbs.map((label, i) => html`${i > 0 ? html`<span class="crumb-sep">${SHU_SYMBOLS.within.glyph}</span>` : ""}<span class=${i === activeIndex ? "crumb active" : "crumb"} data-index=${i} title=${label} @click=${this.onCrumb(i)}>${label}</span>`)}`;
	}
}

defineElement(SHU_TAG.BREADCRUMB, ShuBreadcrumb);
