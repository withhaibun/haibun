/**
 * The entry of the page a virtual column integration test serves. It starts the page as a test page starts, and mounts a
 * following column over rows that the test appends through `appendRows`: a row that shows content is a fixed height, and a
 * row that doesn't show content doesn't take room, as its source states. The page keeps the text of the element each click reached.
 */
import { html, type CSSResult } from "lit";
import { ContextProvider } from "@lit/context";
import { setupShuTest } from "./setup.js";
import { VIRTUAL_COLUMN_PAGE, type TReturned } from "./virtual-column-routes.js";
import { SHU_TAG } from "../domains/elements.js";
import { virtualColumnCss, type ShuVirtualColumn } from "../page/components/shu-virtual-column.js";
import { ColumnPaneContext, type TColumnPane } from "../page/controllers/column-pane-context.js";
import { arrayWindowedSource, lazyWindowedSource, unmarked } from "../page/derivations/windowed-source.js";

setupShuTest({ dispatch: () => ({}) });
const { styleSheet } = virtualColumnCss as CSSResult;
if (styleSheet === undefined) throw new Error("the browser doesn't construct a style sheet, which the column's layout reads");
document.adoptedStyleSheets = [styleSheet];
/** Whether each row shows content. */
const shown: boolean[] = [];
const rows = arrayWindowedSource<boolean>(shown, unmarked());
const column = document.createElement(SHU_TAG.VIRTUAL_COLUMN) as ShuVirtualColumn;
column.source = { ...rows, rowSize: (i) => (rows.rowAt(i) === false ? 0 : undefined) };
column.follow = true;
column.renderRow = (i, row) => (row === true ? html`<div style="height:${VIRTUAL_COLUMN_PAGE.rowPx}px">${i}</div>` : html`<div></div>`);
document.body.append(column);
const clicked: string[] = [];
document.addEventListener("click", (e) => {
	const [target] = e.composedPath();
	clicked.push(target instanceof Element ? String(target.textContent) : "");
});
/** Resolves once the browser has drawn the page as it stands. */
const drawn = (): Promise<unknown> => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
/** Lets the reads of the column `returnTo` mounted end. */
let endReads: () => void = () => undefined;
/** Mounts in place of what the page holds a column in a pane that returns the reader to a row. A row not read yet is lower than a row read, and no row is read
 *  until the test ends the reads, each of which then ends once what the one before it brought is drawn. */
const returnTo = ({ rows: total, row }: TReturned): void => {
	let ended: Promise<unknown> = new Promise<void>((end) => {
		endReads = end;
	});
	const pane = document.createElement("div");
	pane.style.cssText = "display:flex;flex-direction:column;height:100%";
	document.body.replaceChildren(pane);
	const scrolls: TColumnPane["scrolls"] = (_name, part) => {
		part.put(row);
		return () => undefined;
	};
	new ContextProvider(pane, { context: ColumnPaneContext, initialValue: Object.assign(pane, { scrolls }) as unknown as TColumnPane });
	const returned = document.createElement(SHU_TAG.VIRTUAL_COLUMN) as ShuVirtualColumn;
	returned.source = lazyWindowedSource<number>({
		count: () => total,
		fetch: (start, end) => {
			const read = ended.then(() => Array.from({ length: end - start }, (_, at) => start + at));
			ended = read.then(drawn);
			return read;
		},
		pageSize: VIRTUAL_COLUMN_PAGE.pageRows,
		maxResidentPages: 8,
		markers: unmarked,
	});
	returned.renderRow = (at, held) => html`<div style="height:${held === undefined ? VIRTUAL_COLUMN_PAGE.unreadPx : VIRTUAL_COLUMN_PAGE.rowPx}px">${at}</div>`;
	pane.append(returned);
};
Object.assign(globalThis, {
	[VIRTUAL_COLUMN_PAGE.returnTo]: returnTo,
	[VIRTUAL_COLUMN_PAGE.endReads]: () => endReads(),
	[VIRTUAL_COLUMN_PAGE.clicked]: clicked,
	[VIRTUAL_COLUMN_PAGE.appendRows]: (more: boolean[]) => {
		shown.push(...more);
		rows.set(shown);
	},
});
