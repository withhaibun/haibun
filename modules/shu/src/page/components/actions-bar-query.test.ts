// @vitest-environment jsdom
/**
 * The actions bar's search mode, held apart from the bar: typed text committed once typing rests, a search recorded once while it
 * is the newest entry, and the type the Index settings chose, which the bar reads from the view query.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { html, render } from "lit";
import { ActionsBarQuery, SEARCH_DEBOUNCE_MS } from "./actions-bar-query.js";
import { aControllerHost } from "./controller-host.test-fake.js";
import { SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { viewQuery } from "../controllers/view-query-controller.js";
import { HASH_WRITE } from "../controllers/hash-controller.js";
import { setupShuTest, type TShuTestHandle } from "../../test/setup.js";

type TFilterChange = { asked: boolean; readLevel: string };

async function aQueryPage(hash = "") {
	history.replaceState(null, "", hash || location.pathname);
	const host = aControllerHost();
	const searches = document.createElement("div");
	host.append(searches);
	const changes: TFilterChange[] = [];
	host.addEventListener(SHU_EVENT.FILTER_CHANGE, (e) => changes.push((e as CustomEvent<TFilterChange>).detail));
	const query = new ActionsBarQuery(host, { testIdPrefix: () => "app-", history: searches as never, onTrailChange: () => undefined });
	host.connect();
	await settled();
	render(query.template(html``), host);
	return { host, query, searches, changes };
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
const recorded = (searches: HTMLElement) => searches.querySelectorAll(SHU_TAG.SEARCH_SUMMARY).length;

describe("the actions bar's search mode", () => {
	let t: TShuTestHandle;
	beforeEach(() => {
		t = setupShuTest();
		viewQuery.set({ q: null, label: null }, HASH_WRITE.replacement);
	});
	afterEach(() => {
		t.teardown();
		vi.useRealTimers();
	});

	it("reads the type the Index settings chose from the view query", async () => {
		const { query } = await aQueryPage();
		expect(query.selectedLabel, "the index doesn't read a type").toBe("");
		viewQuery.set({ label: "File" }, HASH_WRITE.replacement);
		expect(query.selectedLabel).toBe("File");
	});

	it("commits typed text once typing rests, and records the search once while it is the newest entry", async () => {
		const { host, query, changes, searches } = await aQueryPage();
		changes.length = 0;
		vi.useFakeTimers();
		const input = host.querySelector<HTMLInputElement>(".text-search") as HTMLInputElement;
		for (const typed of ["c", "cr", "crumb"]) {
			input.value = typed;
			input.dispatchEvent(new Event("input"));
		}
		vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
		expect(viewQuery.current.q).toBe("crumb");
		expect(changes).toEqual([{ asked: true, readLevel: query.readLevel }]);
		vi.useRealTimers();
		input.dispatchEvent(new Event("blur"));
		input.dispatchEvent(new Event("blur"));
		expect(recorded(searches), "leaving the box twice records the same search once").toBe(1);
		input.value = "dough";
		input.dispatchEvent(new Event("blur"));
		expect(recorded(searches)).toBe(2);
	});

	it("doesn't record a search where the reader leaves the box without changing its text", async () => {
		viewQuery.set({ q: "crumb" }, HASH_WRITE.replacement);
		const { host, searches } = await aQueryPage();
		const input = host.querySelector<HTMLInputElement>(".text-search") as HTMLInputElement;
		input.value = "crumb";
		input.dispatchEvent(new Event("focus"));
		input.dispatchEvent(new Event("blur"));
		expect(recorded(searches)).toBe(0);
		input.dispatchEvent(new Event("focus"));
		input.value = "dough";
		input.dispatchEvent(new Event("blur"));
		expect(recorded(searches)).toBe(1);
	});
});
