/**
 * A node's steps are its record's column's alone, read in the browser where a node opens at all.
 *
 * The graph holds no `<shu-record-steps>` of its own, in its reading or beside the canvas: a pointer press on a node and a
 * keyboard Enter on that node's entry of the reading each ask the page to open the record's column, and that column's
 * actions drawer is where either reader reaches the steps of the same record.
 */
import { afterAll, beforeAll, expect, test } from "vitest";
import { mountPolymorphicPage, quadsNamed, type TMountedPage } from "../../../test/polymorphic-page.js";

const IDS = ["n-a", "n-b", "n-c"];
/** How long the column the graph opened has to read its record and state its steps. */
const OFFERS_MS = 20_000;

let mounted: TMountedPage;

beforeAll(async () => {
	mounted = await mountPolymorphicPage({ column: true, box: { width: 700, height: 500 } });
	await mounted.feed(quadsNamed(IDS));
	await mounted.scene((scene) => scene.fitGraph());
	await mounted.atRest();
}, 150_000);

afterAll(() => mounted?.close());

/** The steps the page's column offers for the record `Email:${id}`, once it has opened that record and read it. */
async function offersOf(id: string): Promise<string[]> {
	await mounted.page.waitForFunction(
		(nid) => {
			const column = (globalThis as unknown as { recordColumn: () => { record: string; offers: string[] } }).recordColumn();
			return column.record === `Email:${nid}` && column.offers.length > 0;
		},
		id,
		{ timeout: OFFERS_MS },
	);
	return (await mounted.recordColumn()).offers;
}

test("a press on a node leaves the graph without steps of its own, and the record's column offers its steps", { timeout: 60_000 }, async () => {
	const id = "n-a";
	expect(await mounted.click(await mounted.projection(id)), "the press opened a record").toBe(id);
	expect(await mounted.stepsHeld(), "no <shu-record-steps> stands in the graph or its reading").toBe(0);
	expect(await offersOf(id), `the column of ${id} offers its steps`).toEqual([expect.stringContaining("this Email")]);
	await mounted.select(id);
	expect(await mounted.stepsHeld(), "and the graph still holds none once the page marks the node active").toBe(0);
});

test("Enter on a node's entry of the reading leaves the graph without steps of its own, and the record's column offers its steps", { timeout: 60_000 }, async () => {
	const id = "n-b";
	expect(await mounted.activate(id), "the entry opened a record").toBe(id);
	expect(await mounted.stepsHeld(), "no <shu-record-steps> stands in the graph or its reading").toBe(0);
	expect(await offersOf(id), `the column of ${id} offers its steps`).toEqual([expect.stringContaining("this Email")]);
	await mounted.select(id);
	expect(await mounted.stepsHeld(), "and the graph still holds none once the page marks the node active").toBe(0);
});
