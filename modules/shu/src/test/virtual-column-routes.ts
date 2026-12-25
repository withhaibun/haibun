/** What the virtual column integration test and the page it serves share: the page's entry, the call on the page that
 *  appends rows, where the page keeps what each click reached, and the height of a row that shows content; then the call that mounts a
 *  column whose pane returns the reader to a row, the call that lets its reads end, the height of one of its rows before it is read, and how
 *  many one read returns; then the calls that mount a column of rows that name their records, as a live list does, add rows before them and take one out. */
export const VIRTUAL_COLUMN_PAGE = {
	entry: "/page.js",
	appendRows: "appendRows",
	clicked: "clicked",
	rowPx: 40,
	returnTo: "returnTo",
	endReads: "endReads",
	unreadPx: 20,
	pageRows: 25,
	mountNamed: "mountNamed",
	prependRows: "prependRows",
	removeRecord: "removeRecord",
} as const;
/** A column whose pane returns the reader to `row` of `rows` rows. */
export type TReturned = { readonly rows: number; readonly row: number };
