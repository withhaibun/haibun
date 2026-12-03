/** Reads the columns the page shows, each by its pane, for the page that embeds shu (review X5). */
import { concernOfElement } from "@haibun/core/lib/domains/domain-definition.js";
import { SHU_TAG } from "../../domains/elements.js";
import type { TOpenColumn } from "../../domains/embedding.js";
import { isColumnPane, isSummarizedView } from "../domains/element-shapes.js";

/** The concern of a column pane, by which the page's panes are found. */
const PANE_CONCERN = concernOfElement(SHU_TAG.COLUMN_PANE);

/** Returns each column `doc` shows, in the strip's order: its pane's key, its view's concern, the view's state and its summary. */
export const openColumnsOf = (doc: Document): TOpenColumn[] =>
	Array.from(doc.querySelectorAll(`[data-concern="${PANE_CONCERN}"]`)).flatMap((pane) => {
		if (!isColumnPane(pane)) return [];
		const view = pane.columnView;
		if (!isSummarizedView(view)) return [];
		const key = pane.dataset.columnKey;
		const concern = view.dataset.concern;
		if (key === undefined || concern === undefined) return [];
		return [{ key, concern, state: { ...view.state }, summary: view.summarizeForContext() }];
	});
