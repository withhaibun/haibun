/**
 * The links from a record to the graph: one to each built-in layout that draws a type, which opens the graph in that layout's scene.
 */
import { html, nothing, type TemplateResult } from "lit";
import { pageConcern } from "../../domains/concern-targets.js";
import { SHU_TAG } from "../../domains/elements.js";
import { layoutsDrawing } from "../graph/controllers/scenes-controller.js";
import { VIEW_LABELS } from "../graph/domains/views.js";
import { SCENE_PARAM } from "../derivations/address.js";
import { GRAPH_PANE_LABEL } from "../derivations/pane-kinds.js";
import { linkTpl, paneHref } from "./ref-navigation.js";

const GRAPH_PANE = { paneType: "component", tag: SHU_TAG.POLYMORPHIC_GRAPH_VIEW, label: GRAPH_PANE_LABEL } as const;

/** A line of links, one to each layout of the graph that draws a type among `types`, each once, or nothing where no layout draws one. */
export function layoutLinksTpl(types: readonly string[]): TemplateResult | typeof nothing {
	const layouts = new Map([...new Set(types)].flatMap((type) => layoutsDrawing(type)).map((layout) => [layout.id, layout]));
	if (layouts.size === 0) return nothing;
	return html`<div class="row-line"><span class="section-label">drawn in</span>${[...layouts.values()].map(({ id, viewType }) =>
		linkTpl(paneHref(GRAPH_PANE, { [SCENE_PARAM]: id }), VIEW_LABELS[viewType], { concern: pageConcern("row-layout", id) }),
	)}</div>`;
}
