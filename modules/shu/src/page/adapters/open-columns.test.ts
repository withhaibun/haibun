// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { openColumnsOf } from "./open-columns.js";
import { SHU_CONCERNS } from "../../domains/concern-targets.js";

/** A pane of `key` whose column's view is `view`, as a column pane holds its view. */
const aPane = (key: string, view: Element | undefined): HTMLElement => {
	const pane = document.createElement("div");
	pane.dataset.concern = SHU_CONCERNS.pane;
	pane.dataset.columnKey = key;
	return Object.assign(pane, { columnView: view });
};

/** A view that states its state and its summary. */
const aView = (concern: string, summary: Record<string, unknown>): HTMLElement => {
	const view = document.createElement("div");
	view.dataset.concern = concern;
	return Object.assign(view, { state: { showControls: false }, summarizeForContext: () => summary });
};

describe("the columns the page shows", () => {
	it("states each pane's key and its view's concern, state and summary, in the strip's order, passing over a pane without a view", () => {
		document.body.replaceChildren(
			aPane("query", aView("shu:graph-query", { name: "the emails" })),
			aPane("empty", undefined),
			aPane("e:Email:m-1", aView("shu:entity-column", { name: "m-1" })),
		);
		expect(openColumnsOf(document)).toEqual([
			{ key: "query", concern: "shu:graph-query", state: { showControls: false }, summary: { name: "the emails" } },
			{ key: "e:Email:m-1", concern: "shu:entity-column", state: { showControls: false }, summary: { name: "m-1" } },
		]);
	});
});
