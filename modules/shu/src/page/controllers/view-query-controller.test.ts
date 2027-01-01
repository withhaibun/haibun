// @vitest-environment jsdom
/** The query the page's route states, which the index, the actions bar and every read of the page follow: a change of it is a change of the route, so a
 *  reload, a link and Back return to it. */
import { arriveAt, newPage } from "../../test/setup.js";
import { describe, expect, it, beforeEach } from "vitest";
import { Access, AccessQuery } from "@haibun/core/lib/domains/resources.js";
import { appAccessLevel, selectAccessLevel, viewQuery } from "./view-query-controller.js";
import { addressRefusal, HISTORY, navigate } from "./route-controller.js";
import { ViewQuerySchema, type TViewQuery } from "../domains/view-query.js";
import { malformedCause } from "../derivations/address.js";

const DEFAULTS: TViewQuery = ViewQuerySchema.parse({});

beforeEach(() => {
	arriveAt("");
	newPage();
});

describe("the page's query", () => {
	it("is what the address states of it, without the route's other parameters", () => {
		arriveAt("#?label=Email&q=INBOX&offset=20&order=asc&col=shu-monitor-column");
		expect(viewQuery()).toEqual({ ...DEFAULTS, label: "Email", q: "INBOX", offset: 20, order: "asc" });
		arriveAt("");
		expect(viewQuery()).toEqual(DEFAULTS);
	});

	it("is kept where a document's link adds a pane to the page", () => {
		arriveAt("#?label=File&sort=dateModified&col=shu-monitor-column");
		arriveAt("#?open=shu-polymorphic-graph-view");
		expect(viewQuery()).toEqual({ ...DEFAULTS, label: "File", sort: "dateModified" });
	});
});

describe("the access level of the page's reads", () => {
	it("is the level the address states, in either form of its hash, and every level where it states none", () => {
		expect(appAccessLevel()).toBe(AccessQuery.all);
		for (const hash of ["#?access=unrestricted", "#access=disclosed"]) {
			arriveAt(hash);
			expect(appAccessLevel()).toBe(hash.split("=")[1]);
		}
	});

	it("stays the page's level at an address that states one the schema doesn't name, which the page refuses", () => {
		arriveAt("#?access=unrestricted");
		arriveAt("#?access=Confidential");
		expect(appAccessLevel()).toBe(Access.unrestricted);
		expect(addressRefusal().get()?.error).toBe(malformedCause(["access"]));
	});

	it("is what a reader chooses, reading the query from its first page and keeping its search", () => {
		navigate({ q: "widgets", offset: 40 }, { history: HISTORY.replace });
		const opened = window.history.length;
		selectAccessLevel(Access.confidential);
		expect(viewQuery()).toEqual({ ...DEFAULTS, q: "widgets", access: Access.confidential });
		expect(window.history.length, "a choice adds an entry, so Back returns to the level before it").toBe(opened + 1);
		selectAccessLevel(AccessQuery.all);
		expect(appAccessLevel()).toBe(AccessQuery.all);
	});
});
