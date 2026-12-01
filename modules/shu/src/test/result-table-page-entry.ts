/**
 * The entry of the page a result table integration test serves. It starts the page as a test page starts, states shu's
 * tokens as the page's boot does, and mounts a
 * result table that fills the page, whose rows the test sets through `showFields`: rows of that many fields.
 */
import { recordIri } from "@haibun/core/lib/records/derivations/record-iri.js";
import { setupShuTest } from "./setup.js";
import { declareSpec } from "./catalog-fixture.js";
import { RESULT_TABLE_PAGE } from "./result-table-routes.js";
import { SHU_TAG } from "../domains/elements.js";
import type { ShuResultTable } from "../page/components/shu-result-table.js";
import "../page/components/shu-result-table.js";
import { installShuTokens } from "../page/components/styles.js";

const TYPE = "Person";
/** The prefix the rows' record IRIs are stated under. */
const RECORD_PREFIX = "record";
/** Enough rows that the rows overflow the page's height. */
const ROWS = 200;

setupShuTest({ dispatch: () => ({}) });
installShuTokens();
declareSpec({ types: [TYPE] });
const table = document.createElement(SHU_TAG.RESULT_TABLE) as ShuResultTable;
table.collection = `#?label=${TYPE}`;
document.body.append(table);
Object.assign(globalThis, {
	[RESULT_TABLE_PAGE.showFields]: async (fields: number) => {
		table.setResults(
			Array.from({ length: ROWS }, (_, row) => ({
				"@id": recordIri(RECORD_PREFIX, TYPE, String(row)),
				"@type": TYPE,
				...Object.fromEntries(Array.from({ length: fields }, (_, f) => [`field${f}`, `${row}.${f}`])),
			})),
		);
		await table.updateComplete;
	},
});
