/**
 * Showing what a view shows in the graph: the one control every view offers it through, its mark beside its words, and the graph tap
 * action each view takes. A view states the graph it opens (`TGraphShown`), which the page's address holds. The control opens the graph
 * pane through `SHU_EVENT.PANE_OPEN`, so a view of any bundle opens it.
 */
import type { TemplateResult } from "lit";
import type { TPageConcern } from "../../domains/concern-targets.js";
import { SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { graphRoute, type TGraphShown } from "../derivations/graph-shown.js";
import { GRAPH_PANE_LABEL, type TPaneOpen } from "../derivations/pane-kinds.js";
import { iconToggle } from "./styles.js";
import { SHU_SYMBOLS } from "../../domains/symbols.js";

export type { TGraphShown } from "../derivations/graph-shown.js";

/** The title of a control that shows `shown` in the graph. */
export const showInGraphTitle = (shown: string): string => `Show ${shown} in the graph`;

/** Opens the graph pane `shown` states, beside the pane that holds `from`. */
export function showInGraph(from: EventTarget, shown: TGraphShown): void {
	const pane: TPaneOpen["pane"] = { paneType: "component", tag: SHU_TAG.POLYMORPHIC_GRAPH_VIEW, label: GRAPH_PANE_LABEL };
	from.dispatchEvent(
		new CustomEvent(SHU_EVENT.PANE_OPEN, { detail: { pane, addToSelection: false, route: graphRoute(shown) } satisfies TPaneOpen, bubbles: true, composed: true }),
	);
}

/** The control that shows `shown` in the graph: the graph's mark, then `label`, the words that name what the graph shows. */
export const graphShownTpl = (shown: TGraphShown, label: string, concern: TPageConcern): TemplateResult =>
	iconToggle({ concern, symbol: SHU_SYMBOLS.graph, label, chip: true, title: showInGraphTitle(label), press: (e) => showInGraph(e.currentTarget ?? e.target ?? document, shown) });
