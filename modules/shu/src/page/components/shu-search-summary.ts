/**
 * <shu-search-summary>: one committed search, recorded into the shared activity history. It holds the exact
 * `viewQuery` snapshot that produced the results; clicking it dispatches SEARCH_RESTORE and the app re-applies
 * that snapshot through shu-graph-query's `restoreSearch`, restoring the search exactly (type, text,
 * expression, sort, access), the same round-trip the URL hash already proves out.
 *
 * Light DOM (an activity-history entry must be visible to page target locators and text capture).
 */
import { decorative, labelledAs } from "./accessible-attributes.js";
import { AccessQuery } from "@haibun/core/lib/domains/resources.js";
import { type TemplateResult, html } from "lit";
import { ShuElement, type TLinkedData, EmptyStateSchema } from "./shu-element.js";
import { DISMISS_LABEL, SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import type { TViewQuery } from "../domains/view-query.js";
import { SHU_SYMBOLS } from "../../domains/symbols.js";

/** The refusal for restoring a search entry that was appended without the query it snapshots. */
export const QUERY_SNAPSHOT_MISSING = "<shu-search-summary> has no query snapshot to restore. Set its query property before adding the entry to the page.";

/** The human-readable one-line description of a search: type, text, the class expression, non-default access. */
export function describeSearch(q: TViewQuery): string {
	const parts: string[] = [];
	if (q.label) parts.push(q.label);
	if (q.q) parts.push(`"${q.q}"`);
	if (q.x) parts.push(q.x);
	if (q.access !== AccessQuery.all) parts.push(q.access);
	return parts.join(" · ");
}

export class ShuSearchSummary extends ShuElement<typeof EmptyStateSchema> {
	/** A control doesn't contribute to a conversation's context, since it isn't a view of data. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	static schema = EmptyStateSchema;
	static domainSelector = SHU_TAG.SEARCH_SUMMARY;

	/** The exact query this entry restores. Set once at record time; never mutated by later searches. */
	query: TViewQuery | null = null;

	constructor() {
		super(EmptyStateSchema);
	}

	createRenderRoot(): HTMLElement {
		return this;
	}

	protected override onConnected(): void {
		this.autoListen(this, "click", () => this.restore());
	}

	/** Dispatch the restore of this entry's exact snapshot. Fail-fast: an entry without a snapshot is a recorder bug. */
	restore(): void {
		if (!this.query) throw new Error(QUERY_SNAPSHOT_MISSING);
		this.dispatchEvent(new CustomEvent(SHU_EVENT.SEARCH_RESTORE, { detail: { query: this.query }, bubbles: true, composed: true }));
	}

	/** Take this record out of the history: the same x affordance a step result carries. Removal is purely local:
	 *  the recorder dedups against the live history, so removing an entry lets the same search be recorded again. */
	private onDismiss = (e: Event): void => {
		e.stopPropagation();
		this.remove();
	};

	render(): TemplateResult {
		return html`<button class="dismiss-btn" title=${DISMISS_LABEL} ${labelledAs(DISMISS_LABEL)} @click=${this.onDismiss}>${SHU_SYMBOLS.close.glyph}</button><span ${decorative()}>${SHU_SYMBOLS.search.glyph} </span><span class="search-summary-text">${this.query ? describeSearch(this.query) : ""}</span>`;
	}
}

defineElement(SHU_TAG.SEARCH_SUMMARY, ShuSearchSummary);
