/**
 * The entry of the page a virtual column integration test serves. It starts the page as a test page starts, and mounts a
 * following column over rows that the test appends through `appendRows`: a row that shows content is a fixed height, and a
 * row that doesn't show content doesn't take room, as its source states. The page keeps the text of the element each click reached.
 */
import { html, type CSSResult } from "lit";
import { ContextProvider } from "@lit/context";
import { counted } from "@haibun/core/lib/domains/hypermedia.js";
import { setupShuTest } from "./setup.js";
import { VIRTUAL_COLUMN_PAGE, type TReturned } from "./virtual-column-routes.js";
import { SHU_TAG } from "../domains/elements.js";
import { virtualColumnCss, type ShuVirtualColumn } from "../page/components/shu-virtual-column.js";
import { ColumnPaneContext, type TColumnPane } from "../page/controllers/column-pane-context.js";
import { arrayWindowedSource, lazyWindowedSource, readWindowedSource, unmarked } from "../page/derivations/windowed-source.js";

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
/** Mounts in place of what the page holds `column` in a pane that returns the reader to `row`. */
const mountAt = (column: ShuVirtualColumn, row: number): void => {
	const pane = document.createElement("div");
	pane.style.cssText = "display:flex;flex-direction:column;height:100%";
	document.body.replaceChildren(pane);
	const scrolls: TColumnPane["scrolls"] = (_name, part) => {
		part.put(row);
		return () => undefined;
	};
	new ContextProvider(pane, { context: ColumnPaneContext, initialValue: Object.assign(pane, { scrolls }) as unknown as TColumnPane });
	pane.append(column);
};
/** The records of the column `mountNamed` mounted, each named by its number, and the column. */
let records: number[] = [];
let live: { column: ShuVirtualColumn; paged: boolean } | undefined;
/** Gives the column of `mountNamed` a source of its records as they are now: one that holds them all, or one that reads them a page at a time, as a view gives
 *  its list a source each time it reads its query again. */
const showRecords = (): void => {
	if (live === undefined) throw new Error("the page holds no column of named records");
	const listed = records;
	const { pageRows } = VIRTUAL_COLUMN_PAGE;
	const read = (start: number, end: number) => Promise.resolve({ vertices: listed.slice(start, end), ...counted(listed.length) });
	live.column.source = live.paged
		? readWindowedSource<number>({
				size: pageRows,
				read,
				indexOf: (record) => Promise.resolve(listed.includes(record) ? listed.indexOf(record) : undefined),
				held: { vertices: listed.slice(0, pageRows), ...counted(listed.length) },
				from: 0,
				markers: unmarked,
			})
		: arrayWindowedSource<number>(listed, unmarked());
};
/** Mounts a column whose rows name their records, returned to a row. */
const mountNamed = ({ rows: total, row, paged }: TReturned & { readonly paged: boolean }): void => {
	records = Array.from({ length: total }, (_, at) => at);
	live = { column: document.createElement(SHU_TAG.VIRTUAL_COLUMN) as ShuVirtualColumn, paged };
	live.column.rowKey = (record) => `record ${String(record)}`;
	live.column.renderRow = (_, record) => html`<div style="height:${VIRTUAL_COLUMN_PAGE.rowPx}px">${record}</div>`;
	showRecords();
	mountAt(live.column, row);
};
/** Adds `count` records before those the column of `mountNamed` holds, as a list that shows the newest first does. */
const prependRows = (count: number): void => {
	records = [...Array.from({ length: count }, (_, at) => (records[0] ?? 0) - count + at), ...records];
	showRecords();
};
/** Takes the record `gone` out of the column of `mountNamed`. */
const removeRecord = (gone: number): void => {
	records = records.filter((record) => record !== gone);
	showRecords();
};
/** Mounts in place of what the page holds a column in a pane that returns the reader to a row. A row not read yet is lower than a row read, and no row is read
 *  until the test ends the reads, each of which then ends once what the one before it brought is drawn. */
const returnTo = ({ rows: total, row }: TReturned): void => {
	let ended: Promise<unknown> = new Promise<void>((end) => {
		endReads = end;
	});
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
	mountAt(returned, row);
};
Object.assign(globalThis, {
	[VIRTUAL_COLUMN_PAGE.returnTo]: returnTo,
	[VIRTUAL_COLUMN_PAGE.mountNamed]: mountNamed,
	[VIRTUAL_COLUMN_PAGE.prependRows]: prependRows,
	[VIRTUAL_COLUMN_PAGE.removeRecord]: removeRecord,
	[VIRTUAL_COLUMN_PAGE.endReads]: () => endReads(),
	[VIRTUAL_COLUMN_PAGE.clicked]: clicked,
	[VIRTUAL_COLUMN_PAGE.appendRows]: (more: boolean[]) => {
		shown.push(...more);
		rows.set(shown);
	},
});
