/**
 * The entry of the page a column-overlap integration test serves: a column whose first row is a markdown body longer than
 * the viewport and whose rows after it are cards, as a File's column holds a document's text over the cards that cite it and
 * the links that point here. The body's markdown loads after the column first measures its rows, so the rows below the body
 * are placed by a height the body hasn't reached yet unless a row that grows is measured again.
 */
import { html, type CSSResult } from "lit";
import { setupShuTest } from "./setup.js";
import { OVERLAP_PAGE } from "./overlap-routes.js";
import { SHU_TAG } from "../domains/elements.js";
import { virtualColumnCss, type ShuVirtualColumn } from "../page/components/shu-virtual-column.js";
import { arrayWindowedSource, unmarked } from "../page/derivations/windowed-source.js";
import "./../page/components/shu-markdown.js";

setupShuTest({ dispatch: () => ({}) });
const { styleSheet } = virtualColumnCss as CSSResult;
if (styleSheet === undefined) throw new Error("the browser doesn't construct a style sheet, which the column's layout reads");
document.adoptedStyleSheets = [styleSheet];
/** A body of many paragraphs, longer than the viewport, so its rows and the cards below it span beyond one screen. */
const BODY = Array.from({ length: 60 }, (_, i) => `Paragraph ${i} of the document's text, long enough that the body runs past one screen of the column.`).join("\n\n");
const KINDS = ["body", ...Array.from({ length: 8 }, (_, i) => `card-${i}`)];
const rows = arrayWindowedSource<string>(KINDS, unmarked());
/** The body's text arrives after the column has measured its rows, as a markdown body loads after its row renders. */
const fill = (): void => {
	const body = document.querySelector("shu-markdown");
	if (body === null) requestAnimationFrame(fill);
	else (body as HTMLElement & { text: string }).text = BODY;
};
requestAnimationFrame(fill);
const column = document.createElement(SHU_TAG.VIRTUAL_COLUMN) as ShuVirtualColumn;
column.source = rows;
column.renderRow = (i, kind) =>
	kind === "body" ? html`<shu-markdown class="overlap-body" .text=${""}></shu-markdown>` : html`<div class="overlap-card" style="height:60px">${kind}</div>`;
document.body.append(column);
/** The rect of each rendered row, as the test reads whether a card starts below the body's end. */
Object.assign(globalThis, {
	[OVERLAP_PAGE.rects]: () =>
		[...document.querySelectorAll<HTMLElement>(".overlap-body, .overlap-card")].map((el) => {
			const r = el.getBoundingClientRect();
			return { top: r.top, bottom: r.bottom, height: r.height };
		}),
});
