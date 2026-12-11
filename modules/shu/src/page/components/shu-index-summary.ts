/**
 * <shu-index-summary>: what the index is showing, in one line: the type, the sub-searches that are set, the text, the expression a
 * reader wrote, the order, and how many it found. The index shows it above its records, outside its settings, and its spine shows
 * it where the index collapses, so a reader sees which search produced what is behind the strip.
 *
 * The search itself is the shared `viewQuery`, read in render: ShuElement is a SignalWatcher, so reading it there subscribes this
 * view to it and the line follows the search without receiving it. The count and the access of the records aren't part of the
 * query: they are what the index found, which come from the context the index already publishes for the actions bar. Other columns
 * publish that context too, about their own subject, which is why the source is checked rather than the event alone.
 */
import { html, css, nothing, type TemplateResult } from "lit";
import { state } from "lit/decorators.js";
import { AccessQuery } from "@haibun/core/lib/domains/resources.js";
import { ShuElement, type TLinkedData, EmptyStateSchema } from "./shu-element.js";
import { shuBaseStyles } from "./styles.js";
import { SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { viewQuery } from "../controllers/view-query-controller.js";
import { getConcernCatalog, getSelectValues, hasCatalog, hasSelectValues } from "../controllers/catalog-controller.js";
import { CountedSchema, statedRecords, type TCounted } from "@haibun/core/lib/domains/hypermedia.js";
import { countRef, typeRef } from "./shu-ref.js";
import { resolveLayout } from "../derivations/index-layout.js";
import { indexOrder, orderText, subSearchesOf } from "../derivations/index-query.js";
import type { TAccessScope } from "../derivations/access.js";
import type { TViewQuery } from "../domains/view-query.js";
import { pageConcern, type TPageConcern } from "../../domains/concern-targets.js";

/** What the strip shows the column is. The index pane doesn't carry a label, and an open index doesn't show a header, so the strip
 *  would otherwise be the only column that does not show what it is. */
const INDEX_NAME = "Index";

/** The fields whose sub-searches the page holds values of, for the type `label`. */
export const subSearchFields = (label: string): string[] => (hasSelectValues(label) ? Object.keys(getSelectValues(label)) : []);

/** The key of a part of the summary that the setting whose control states `setting` changes: the control's local name, and its key
 *  after a hyphen where its target is keyed. */
export const summaryPartKey = ({ concern, key }: TPageConcern): string => {
	const local = concern.slice(concern.indexOf(":") + 1);
	return key === undefined ? local : `${local}-${key}`;
};

/** What the index found, which the summary states after the search: the count, and the access of the records the index holds. */
export type TIndexFound = { total: TCounted; access?: TAccessScope };

/** The count of what the index found, in words with its unit, as a link to the query it counts. The index's head, its spine and the
 *  settings read the count through this, so the one count states everywhere. `shown` is how many of the counted records a page holds
 *  where it doesn't hold them all. */
export const foundRef = (found: TCounted, shown?: number): TemplateResult => countRef(statedRecords(found, shown), viewQuery.hashWith({ offset: 0 }));

/** Returns the parts of the summary of `query`: the type as a link to it, each sub-search, the text, the written expression, the order
 *  and a read scope other than every level. `control` renders a part that a setting changes, with the page target of the setting's own
 *  control, so it opens that control. */
export function summaryParts(query: TViewQuery, control: (text: string, setting: TPageConcern) => TemplateResult | string): Array<TemplateResult | string> {
	const label = query.label;
	const concern = label !== null && hasCatalog() ? getConcernCatalog().persisted[label] : undefined;
	const { selected, written } = subSearchesOf(query.x, label === null ? [] : subSearchFields(label));
	const layout = resolveLayout(query.layout, concern);
	return [
		...(label === null ? [] : [typeRef(label)]),
		...Object.entries(selected).map(([field, value]) => control(`${field}: ${value}`, pageConcern("sub-search", field))),
		...(query.q === null ? [] : [`"${query.q}"`]),
		...(written === undefined ? [] : [control(written, pageConcern("expression"))]),
		...(concern === undefined || !layout.ok ? [] : [control(orderText(indexOrder(query, concern, layout.layout)), pageConcern("query-sort"))]),
		...(query.access === AccessQuery.all ? [] : [query.access]),
	];
}

/** Returns the parts joined by the summary's separator. */
export const joinedParts = (parts: ReadonlyArray<TemplateResult | string>): TemplateResult => html`${parts.map((part, at) => html`${at === 0 ? "" : " · "}${part}`)}`;

export class ShuIndexSummary extends ShuElement<typeof EmptyStateSchema> {
	/** A one-line reading of a view the model can already read in full when the index is open. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	static schema = EmptyStateSchema;
	static domainSelector = SHU_TAG.INDEX_SUMMARY;

	static styles = [
		shuBaseStyles,
		// Down the strip, the same turn the pane gives its label, so the summary reads as a continuation of it.
		css`
		:host {
			display: block; writing-mode: vertical-lr; text-orientation: mixed;
			padding: var(--shu-space-2) 0;
			font: var(--shu-font-sm) var(--shu-font-family); color: var(--shu-fg-muted);
			overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
		}
		.count { color: var(--shu-fg); font-weight: 500; }
	`,
	];

	/** How many the index found. Not in the query: the query states what was requested, this states what came back. */
	@state() private accessor found: TCounted | null = null;

	constructor() {
		super(EmptyStateSchema);
	}

	protected override onConnected(): void {
		// The query is this element's sibling in the index pane, so its context doesn't bubble through here. This element
		// listens for it on the document.
		this.autoListen(document, SHU_EVENT.CONTEXT_CHANGE, (e: Event) => {
			if ((e.target as Element | null)?.tagName.toLowerCase() !== SHU_TAG.GRAPH_QUERY) return;
			const total = (e as CustomEvent).detail.total;
			this.found = total === undefined ? null : CountedSchema.parse(total);
		});
	}

	render(): TemplateResult {
		// Which column, then which search, then how many it found, in that order, so the strip states what it is
		// before it states what is in it, and still shows what it is before any search has been made.
		const parts = [INDEX_NAME, ...summaryParts(viewQuery.current, (text) => text)];
		return html`<span
			>${joinedParts(parts)}${this.found === null ? nothing : html` · ${foundRef(this.found)}`}</span
		>`;
	}
}

defineElement(SHU_TAG.INDEX_SUMMARY, ShuIndexSummary);
