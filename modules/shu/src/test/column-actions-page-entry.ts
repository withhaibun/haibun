/**
 * The entry of the page a column-actions integration test serves: the information page's record column, made the active pane, with the page
 * strip whose corners open the column's actions menu. The column offers two acts and two reads, so the menu holds both groups.
 */
import "./information-page-entry.js";
import "../page/components/shu-page-strip.js";
import { SHU_TAG } from "../domains/elements.js";
import { pageConcern } from "../domains/concern-targets.js";
import { activePane } from "../page/cells/root.js";
import type { ShuColumnPane } from "../page/components/shu-column-pane.js";
import type { ShuEntityColumn } from "../page/components/shu-entity-column.js";
import { OfferedStep } from "../page/controllers/pane-access-controller.js";
import type { TColumnAction } from "../page/components/shu-element.js";

const KEY = "Task:t1";
/** A press on an offered step runs nothing; the test reads where the menu lists it. */
const unrun = (): undefined => undefined;
const offer = (label: string, asks: TColumnAction["asks"]) => ({
	concern: pageConcern("record-step", label),
	label,
	title: label,
	asks,
	offered: new OfferedStep(label, true, undefined, () => undefined),
	act: unrun,
});
const OFFERS = [offer("reply to this Task", "act"), offer("add an Action to this Task", "act"), offer("get this Task", "read"), offer("get its annotations", "read")];

void customElements.whenDefined(SHU_TAG.ENTITY_COLUMN).then(() => {
	const pane = document.querySelector(SHU_TAG.COLUMN_PANE) as ShuColumnPane;
	const column = pane.querySelector(SHU_TAG.ENTITY_COLUMN) as ShuEntityColumn;
	column.columnActions = () => OFFERS;
	pane.dataset.columnKey = KEY;
	activePane.set(KEY);
	document.body.append(document.createElement(SHU_TAG.PAGE_STRIP));
});
