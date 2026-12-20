/**
 * The controls that show a record in the graph: one for each built-in layout that draws a type, which opens the graph in that layout's
 * scene, each the shared control that shows a view's records in the graph.
 */
import { html, nothing, type TemplateResult } from "lit";
import { pageConcern } from "../../domains/concern-targets.js";
import { layoutsDrawing } from "../graph/controllers/scenes-controller.js";
import { VIEW_LABELS, type ViewType } from "../graph/domains/views.js";
import { graphShownTpl } from "./graph-shown.js";

/** The words of a control that opens the graph in the built-in scene `id`, which `viewType` lays out: the layout, then the scene. */
export const layoutLinkSaid = (id: string, viewType: ViewType): string => `${VIEW_LABELS[viewType]} (${id})`;

/** A line of controls, one for each layout of the graph that draws a type among `types`, each once, or nothing where fewer than `least`
 *  layouts draw one. */
export function layoutLinksTpl(types: readonly string[], least = 1): TemplateResult | typeof nothing {
	const layouts = new Map([...new Set(types)].flatMap((type) => layoutsDrawing(type)).map((layout) => [layout.id, layout]));
	if (layouts.size < least) return nothing;
	return html`<div class="row-line"><span class="section-label">drawn in</span>${[...layouts.values()].map(({ id, viewType }) =>
		graphShownTpl({ scene: id }, layoutLinkSaid(id, viewType), pageConcern("row-layout", id)),
	)}</div>`;
}
