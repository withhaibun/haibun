/** The notice that a window of time narrows the facts a unification resolves its goals over, which each view of the unification shows: the list of its entries and the column of one. */
import { html, nothing, type TemplateResult } from "lit";
import type { TUnification } from "@haibun/core/lib/domains/goal-resolution.js";
import { openWindowSetting, windowHeldSaid } from "../controllers/page-window-controller.js";
import { SCOPE_NOTICE, scopeNoticeTpl } from "./shu-scope-notice.js";

/** What a unification read in a window of time isn't narrowed in. */
export const AS_NOW_SAID = "The waypoints and the criteria are as they are now.";

/** Returns the notice of the window `unification` was read in, with the control that opens the setting of the window, or nothing where it was read over every fact. */
export function resolvedOverTpl(unification: TUnification | undefined): TemplateResult | typeof nothing {
	const window = unification?.window;
	if (window === undefined) return nothing;
	return scopeNoticeTpl(SCOPE_NOTICE.window, html`Each goal is resolved over the ${windowHeldSaid(window)}. ${AS_NOW_SAID}`, [{ does: "change", press: openWindowSetting }]);
}
