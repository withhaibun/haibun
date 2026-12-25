/**
 * The entry of the page the activity history's integration test serves. It starts the page as a test page starts, and mounts a history that fills
 * the page's body under the actions bar's own styles. The test appends entries through `appendEntry`, and changes the body's size as docking the bar does.
 */
import type { CSSResult, CSSResultGroup } from "lit";
import { setupShuTest } from "./setup.js";
import { ACTIVITY_HISTORY_PAGE } from "./activity-history-routes.js";
import { ACTIONS_BAR_STYLES } from "../page/components/actions-bar-styles.js";
import { ShuActivityHistory } from "../page/components/shu-activity-history.js";

/** The style sheets of a view's styles, which a view nests as it composes them. */
const sheetsOf = (styles: CSSResultGroup): CSSStyleSheet[] =>
	Array.isArray(styles) ? styles.flatMap(sheetsOf) : styles instanceof CSSStyleSheet ? [styles] : [(styles as CSSResult).styleSheet].filter((sheet) => sheet !== undefined);

setupShuTest({ dispatch: () => ({}) });
document.adoptedStyleSheets = sheetsOf(ACTIONS_BAR_STYLES);
const history = new ShuActivityHistory();
document.body.append(history);
Object.assign(globalThis, {
	[ACTIVITY_HISTORY_PAGE.appendEntry]: (markup: string) => {
		const entry = document.createElement("section");
		entry.innerHTML = markup;
		history.append(entry);
	},
});
