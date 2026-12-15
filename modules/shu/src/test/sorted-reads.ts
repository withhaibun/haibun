/**
 * A read of records that returns them in the order a query states, as the store does, and keeps each query it was given: what a test of
 * a column's sort headers reads in place of the site. A column that lists rows through `queryWindowRead` is tested with it.
 */
import { arrayWindowedSource, type WindowedSource } from "../page/derivations/windowed-source.js";
import type { TWindowQuery } from "../page/controllers/read-controller.js";
import type { TCallOutcome } from "../page/pipelines/call-step.js";

type TRow = Record<string, unknown>;

/** Returns the read over `rows` and the queries it has been given, in order. */
export function sortedReads(rows: readonly TRow[]): { reads: TWindowQuery[]; read: (query: TWindowQuery) => Promise<TCallOutcome<WindowedSource<TRow>>> } {
	const reads: TWindowQuery[] = [];
	const read = (query: TWindowQuery): Promise<TCallOutcome<WindowedSource<TRow>>> => {
		reads.push(query);
		const { sortBy, sortOrder } = query;
		const sign = sortOrder === "desc" ? -1 : 1;
		const sorted = sortBy === undefined ? rows : [...rows].sort((a, b) => sign * String(a[sortBy]).localeCompare(String(b[sortBy])));
		return Promise.resolve({ ok: true, value: arrayWindowedSource(sorted, []) });
	};
	return { reads, read };
}

/** Presses the sort header of `field` in the result table `host` shows, waits for the rows `host` reads again, and returns the ids its rows
 *  then show, top to bottom, with the order the header states. */
export async function pressSortHeader(host: HTMLElement & { updateComplete: Promise<unknown> }, field: string): Promise<{ ids: string[]; sort: string | null }> {
	const table = () => host.shadowRoot?.querySelector("shu-result-table") as (HTMLElement & { updateComplete: Promise<unknown> }) | null;
	const button = table()?.shadowRoot?.querySelector<HTMLButtonElement>(`[data-field="${field}"] button`);
	if (!button) throw new Error(`the table doesn't show a sort header for ${field}`);
	button.click();
	for (let settled = 0; settled < 4; settled++) {
		await host.updateComplete;
		await table()?.updateComplete;
		await new Promise((resolve) => setTimeout(resolve, 0));
	}
	const root = table()?.shadowRoot;
	const ids = [...(root?.querySelectorAll("[data-individual-id]") ?? [])].map((row) => row.getAttribute("data-individual-id") ?? "");
	return { ids, sort: root?.querySelector(`[data-field="${field}"]`)?.getAttribute("aria-sort") ?? null };
}
