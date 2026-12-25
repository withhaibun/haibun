/** The entry of the page a column strip's integration test serves: the strip, the columns it holds, and a view longer than its column. */
import { html, type TemplateResult } from "lit";
import { setupShuTest } from "./setup.js";
import { EmptyStateSchema, ShuElement } from "../page/components/shu-element.js";
import { LONG_VIEW } from "./column-strip-routes.js";
import "../page/components/shu-column-pane.js";
import "../page/components/shu-column-strip.js";

setupShuTest({ dispatch: () => ({}) });

/** A view of as many lines as LONG_VIEW states, each of one height, which its pane scrolls. */
class LongView extends ShuElement<typeof EmptyStateSchema> {
	constructor() {
		super(EmptyStateSchema);
	}
	override summarizeForContext(): null {
		return null;
	}
	override render(): TemplateResult {
		return html`<div style="height:${LONG_VIEW.heightPx}px">a view longer than its column</div>`;
	}
}
customElements.define(LONG_VIEW.tag, LongView);
