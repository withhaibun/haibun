// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { ViewQuerySchema, type TViewQuery } from "../domains/view-query.js";
import { SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { describeSearch, QUERY_SNAPSHOT_MISSING, ShuSearchSummary } from "./shu-search-summary.js";
import { ShuActivityHistory } from "./shu-activity-history.js";
import { newPage, mounted } from "../../test/setup.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";

const query = (over: Partial<TViewQuery>): TViewQuery => ViewQuerySchema.parse(over);

describe("describeSearch", () => {
	it("names the type, quoted text, the class expression, and non-default access", () => {
		const q = query({ label: "Email", q: "INBOX", x: 'folder value "INBOX"', access: Access.unrestricted });
		expect(describeSearch(q)).toBe('Email · "INBOX" · folder value "INBOX" · unrestricted');
	});

	it("omits absent parts: a text-only search reads as just its text; default access is not stated", () => {
		expect(describeSearch(query({ q: "hydration" }))).toBe('"hydration"');
	});
});

describe("shu-search-summary restore", () => {
	it("clicking the entry dispatches SEARCH_RESTORE carrying the exact snapshot it was recorded with", async () => {
		const el = document.createElement(SHU_TAG.SEARCH_SUMMARY) as ShuSearchSummary;
		const snapshot = query({ label: "Email", q: "INBOX" });
		el.query = snapshot;
		await mounted(el);
		let restored: TViewQuery | null = null;
		document.body.addEventListener(SHU_EVENT.SEARCH_RESTORE, ((e: CustomEvent) => {
			restored = e.detail.query;
		}) as EventListener);
		el.click();
		expect(restored).toEqual(snapshot);
	});

	it("restoring an entry without a snapshot throws: a recorder must set .query before appending", async () => {
		const el = await mounted(document.createElement(SHU_TAG.SEARCH_SUMMARY) as ShuSearchSummary);
		expect(() => el.restore()).toThrow(QUERY_SNAPSHOT_MISSING);
	});

	it("the x removes the entry without restoring it: the same affordance a step result carries", async () => {
		const el = await mounted(document.createElement(SHU_TAG.SEARCH_SUMMARY) as ShuSearchSummary, { query: query({ label: "Email", q: "INBOX" }) });
		let restored = false;
		document.body.addEventListener(SHU_EVENT.SEARCH_RESTORE, () => {
			restored = true;
		});
		(el.querySelector(".dismiss-btn") as HTMLButtonElement).click();
		expect(el.isConnected).toBe(false);
		expect(restored).toBe(false);
	});
});

describe("shu-activity-history", () => {
	// The history reads its address from the page, which reads its hydration at its start.
	beforeEach(newPage);

	it("appended entries are real light-DOM children, in arrival order, surviving a re-render", async () => {
		const history = document.createElement(SHU_TAG.ACTIVITY_HISTORY);
		expect(history).toBeInstanceOf(ShuActivityHistory);
		if (!(history instanceof ShuActivityHistory)) throw new Error("unreachable");
		await mounted(history);
		const a = document.createElement(SHU_TAG.SEARCH_SUMMARY);
		const b = document.createElement("div");
		history.append(a);
		history.append(b);
		history.requestUpdate();
		await history.updateComplete;
		expect(history.contains(a)).toBe(true);
		expect(a.nextElementSibling).toBe(b);
	});
});
