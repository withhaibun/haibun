// @vitest-environment jsdom
/**
 * What the index reports about itself once it is collapsed to a spine.
 *
 * The spine has room for one line, and the line has to be of use in the room: which search produced what is behind the
 * strip, and how much of it there is. The context it reads is the one the index already publishes, and other columns
 * publish that context too, so the test that matters is that another column's search is not read as the index's.
 */
import { describe, it, expect, afterEach, beforeAll, beforeEach } from "vitest";
import { ShuIndexSummary } from "./shu-index-summary.js";
import { SHU_EVENT, SPINE_SLOT } from "../../domains/elements.js";
import { viewQuery } from "../controllers/view-query-controller.js";
import { ShuColumnPane } from "./shu-column-pane.js";
import { setupShuTest, type TShuTestHandle } from "../../test/setup.js";
import { installTestMediaQueries, provideLayout } from "../../test/jsdom-layout.js";
import { counted, countedTo, statedRecords } from "@haibun/core/lib/domains/hypermedia.js";

/** A count stops at this ceiling and reports a floor. */
const CEILING = 1_000;

/** The search the index is showing, which is shared state rather than anything the summary is handed. */
function searching(hash: string): void {
	viewQuery.hydrate(hash);
}

/** The index reporting how many it found, from the index's position: outside the pane, not under it. */
function publish(from: string, detail: Record<string, unknown>): void {
	const source = document.createElement(from);
	document.body.appendChild(source);
	source.dispatchEvent(new CustomEvent(SHU_EVENT.CONTEXT_CHANGE, { detail, bubbles: true, composed: true }));
	source.remove();
}

beforeAll(() => {
	installTestMediaQueries(); // the pane reads whether the viewport is narrow from a media query, which jsdom doesn't evaluate
	provideLayout(); // the pane observes its size, to reserve its strip's height where it is docked
});

describe("the index's spine summary", () => {
	let summary: ShuIndexSummary;

	let handle: TShuTestHandle;
	afterEach(() => handle.teardown());
	beforeEach(async () => {
		handle = setupShuTest();
		document.body.innerHTML = "";
		searching("#?"); // the shared query outlives one test, so each starts without a search
		summary = new ShuIndexSummary();
		document.body.appendChild(summary);
		await summary.updateComplete;
	});

	// What a reader would see, and only that. jsdom doesn't have adoptedStyleSheets, so lit puts the component's CSS in a
	// <style> inside the shadow root, and lit's own bookkeeping is held there as note markers; reading the root's text
	// whole would read both, and every assertion below would be about the stylesheet.
	const shown = () =>
		Array.from(summary.shadowRoot?.childNodes ?? [])
			.filter((node) => (node.nodeType === Node.ELEMENT_NODE && (node as Element).tagName !== "STYLE") || node.nodeType === Node.TEXT_NODE)
			.map((node) => node.textContent ?? "")
			.join("");

	it("shows which column it is before any search has been made, since the strip is all a reader has to go on", () => {
		expect(shown().trim()).toBe("Index");
	});

	it("names the search and how many it found", async () => {
		searching("#?label=Person&q=smith");
		publish("shu-graph-query", { total: counted(42) });
		await summary.updateComplete;
		expect(shown(), "which column").toContain("Index");
		expect(shown(), "which search").toContain("Person");
		expect(shown(), "the text that was searched for").toContain("smith");
		expect(shown(), "and how much is behind the strip").toContain("42");
		expect(summary.shadowRoot?.querySelector("a.count")?.getAttribute("href"), "the count links the query it counts").toBe(viewQuery.hashWith({ offset: 0 }));
	});

	it("renders a count that stopped at its ceiling as a floor", async () => {
		const stopped = countedTo(CEILING, CEILING);
		searching("#?label=Person");
		publish("shu-graph-query", { total: stopped });
		await summary.updateComplete;
		expect(summary.shadowRoot?.querySelector(".count")?.textContent).toBe(statedRecords(stopped));
	});

	it("does not take another column's count as the index's", async () => {
		searching("#?label=Person");
		publish("shu-graph-query", { total: counted(42) });
		await summary.updateComplete;
		publish("shu-entity-column", { total: counted(7) });
		await summary.updateComplete;
		expect(shown(), "an entity column reports on its own subject, not on the index").not.toContain("7");
		expect(shown()).toContain("42");
	});

	it("follows the search itself, which it reads rather than receives", async () => {
		searching("#?label=Person");
		await summary.updateComplete;
		expect(shown()).toContain("Person");
		searching("#?label=Invoice");
		await summary.updateComplete;
		expect(shown()).toContain("Invoice");
		expect(shown()).not.toContain("Person");
	});
});

describe("a spine view while its column is open", () => {
	// Attached but unslotted is how a spine view keeps receiving what it needs, and it must not take what being shown
	// takes: a reader can't see what it renders, so it doesn't render until the spine slot takes it.
	let handle: TShuTestHandle;
	afterEach(() => handle.teardown());
	beforeEach(() => {
		handle = setupShuTest();
	});

	it("receives the index without rendering, and is current the moment the column collapses", async () => {
		document.body.innerHTML = "";
		const pane = new ShuColumnPane();
		pane.setAttribute("label", "Index");
		pane.dataset.columnKey = "query";
		const summary = new ShuIndexSummary();
		summary.setAttribute("slot", SPINE_SLOT);
		pane.appendChild(document.createElement("div"));
		pane.appendChild(summary);
		document.body.appendChild(pane);
		await pane.updateComplete;

		searching("#?label=Person");
		publish("shu-graph-query", { total: counted(42) });
		await summary.updateComplete;
		expect(summary.shadowRoot?.querySelector(".count"), "open, the pane doesn't show the spine, so the view doesn't render a count for it").toBeNull();

		pane.setMinimized(true);
		await pane.updateComplete;
		await summary.updateComplete;
		expect(summary.shadowRoot?.querySelector(".count")?.textContent, "collapsed, it shows what it received while it was open").toBe("42 records");
	});
});
