/** Reads the columns the page shows, each by its pane, for the page that embeds shu (review X5). */
import { SHU_CONCERNS } from "../../domains/concern-targets.js";
import type { TOpenColumn } from "../../domains/embedding.js";
import { isColumnPane, isSummarizedView } from "../domains/element-shapes.js";

/** Returns each column `doc` shows, in the strip's order: its pane's key, its view's concern, the view's state and its summary. */
export const openColumnsOf = (doc: Document): TOpenColumn[] =>
	Array.from(doc.querySelectorAll(`[data-concern="${SHU_CONCERNS.pane}"]`)).flatMap((pane) => {
		if (!isColumnPane(pane)) return [];
		const view = pane.columnView;
		if (!isSummarizedView(view)) return [];
		const key = pane.dataset.columnKey;
		const concern = view.dataset.concern;
		if (key === undefined || concern === undefined) return [];
		return [{ key, concern, state: { ...view.state }, summary: view.summarizeForContext() }];
	});
