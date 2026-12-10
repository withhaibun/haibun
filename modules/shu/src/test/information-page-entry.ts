/**
 * The entry of the page an information-view integration test serves: a pane holding a record's column, with the page's strip
 * above it, whose menu (≡) offers the column's Information. The record's claims include its consistency with the ontology, which
 * the column shows only in its information view.
 */
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { type CSSResult } from "lit";
import { setupShuTest } from "./setup.js";
import { makeEntityDispatch } from "./setup.js";
import { catalogOf } from "./catalog-fixture.js";
import { SHU_TAG } from "../domains/elements.js";
import { virtualColumnCss } from "../page/components/shu-virtual-column.js";
import type { ShuColumnPane } from "../page/components/shu-column-pane.js";
import "../page/components/shu-column-pane.js";
import type { ShuEntityColumn } from "../page/components/shu-entity-column.js";
import "../page/components/shu-entity-column.js";
import type { TRecordClaim } from "../page/domains/claims.js";

const CLAIMS: readonly TRecordClaim[] = [
	{
		field: "description",
		test: "the Task is consistent with the ontology",
		verdict: "proved",
		madeBy: { label: "Reasoner", id: "prove", title: "the reasoner proved the Task consistent with the ontology" },
		proof: "the reasoner step",
	},
];

setupShuTest({
	dispatch: makeEntityDispatch({
		entity: () => ({ "@id": "haibun:task/t1", "@type": "Task", description: "a task the reasoner proved consistent with the ontology" }),
		claims: (subject) => (subject === "Task:t1" ? CLAIMS : []),
		concerns: catalogOf({ types: ["Task"], rels: { Task: { description: "content" } }, fieldMedia: { Task: { description: MEDIA_TYPE.markdown } } }),
	}) as never,
});
const { styleSheet } = virtualColumnCss as CSSResult;
if (styleSheet === undefined) throw new Error("the browser doesn't construct a style sheet, which the column's layout reads");
document.adoptedStyleSheets = [styleSheet];
const pane = document.createElement(SHU_TAG.COLUMN_PANE) as ShuColumnPane;
pane.setAttribute("label", "Task t1");
pane.setAttribute("column-type", "Task");
pane.setAttribute("active", "");
const mount = (): void => {
	const column = document.createElement(SHU_TAG.ENTITY_COLUMN) as ShuEntityColumn;
	pane.append(column);
	document.body.append(pane);
	Object.assign(globalThis, { information: () => column.columnActions()[0]?.press(), menu: () => column.columnActions().map((a) => a.label) });
	void column.open("t1", "Task");
};
void customElements.whenDefined(SHU_TAG.ENTITY_COLUMN).then(mount);
