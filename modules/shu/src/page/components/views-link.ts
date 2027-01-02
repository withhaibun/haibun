/** The link to the views the instance declares (`<shu-views-picker>`), such as the graph, the monitor and the permissions, from which a reader opens each. */
import type { TemplateResult } from "lit";
import { pageConcern } from "../../domains/concern-targets.js";
import { SHU_TAG, SHU_VIEW_INSPECTS, SHU_VIEW_TITLE } from "../../domains/elements.js";
import { paneHref } from "../derivations/pane-kinds.js";
import { linkTpl } from "./ref-navigation.js";

export const viewsLinkTpl = (content: string = SHU_VIEW_TITLE.views): TemplateResult =>
	linkTpl(paneHref({ paneType: "component", tag: SHU_TAG.VIEWS_PICKER, label: SHU_VIEW_TITLE.views }), content, {
		title: SHU_VIEW_INSPECTS.views,
		concern: pageConcern("views-link"),
	});
