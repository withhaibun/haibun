/**
 * The record's column a polymorphic graph page holds beside its graph, as the app's pane dock holds one: the graph
 * requests a record's pane, and the page opens that record's column. A graph test then reads both ends of one path: the graph's
 * own media hold no steps of their own, and the column's actions drawer offers the record's steps to either reader.
 */
import { SHU_EVENT, SHU_TAG } from "../domains/elements.js";
import type { CSSResult } from "lit";
import type { ShuColumnPane } from "../page/components/shu-column-pane.js";
import "../page/components/shu-column-pane.js";
import type { ShuEntityColumn } from "../page/components/shu-entity-column.js";
import "../page/components/shu-entity-column.js";
import { virtualColumnCss } from "../page/components/shu-virtual-column.js";
import type { TPaneOpen } from "../page/derivations/pane-kinds.js";

/** What the page's column shows: the record it opened, and the labels its actions drawer offers. */
export type TColumnOffers = { record: string; offers: string[] };

/** Holds a record's column in `host`, and opens in it the record each entity pane the graph requests names. The page
 *  states the column's offers as `recordColumn()`, which a test reads from the page. */
export function mountColumnHost(host: HTMLElement): void {
	const { styleSheet } = virtualColumnCss as CSSResult;
	if (styleSheet === undefined) throw new Error("the browser doesn't construct a style sheet, which the column's layout reads");
	document.adoptedStyleSheets = [...document.adoptedStyleSheets, styleSheet];
	const pane = document.createElement(SHU_TAG.COLUMN_PANE) as ShuColumnPane;
	pane.setAttribute("active", "");
	const column = document.createElement(SHU_TAG.ENTITY_COLUMN) as ShuEntityColumn;
	pane.append(column);
	host.append(pane);
	let opened: { persistedAs: string; id: string } | undefined;
	document.addEventListener(SHU_EVENT.PANE_OPEN, (event) => {
		const desired = (event as CustomEvent<TPaneOpen>).detail.pane;
		if (desired.paneType !== "entity") return;
		opened = { persistedAs: desired.persistedAs, id: desired.id };
		pane.setAttribute("label", `${desired.persistedAs} ${desired.id}`);
		pane.setAttribute("column-type", desired.persistedAs);
		void column.open(desired.id, desired.persistedAs);
	});
	Object.assign(globalThis, {
		recordColumn: (): TColumnOffers => ({ record: opened === undefined ? "" : `${opened.persistedAs}:${opened.id}`, offers: column.columnActions().map((action) => action.label) }),
	});
}
