// @vitest-environment jsdom
/** The page's route across the bundles a page loads, and the page's address that follows it. */
import { beforeEach, describe, expect, it } from "vitest";
import { arriveAt, carryAnActuality, newPage, serveThePage } from "../../test/setup.js";
import { HISTORY, navigate, pageAddress, route, routeCell, statesRoute } from "./route-controller.js";

beforeEach(() => {
	arriveAt("");
	newPage();
});

/** The copy of this module another bundle on the page loads, as the graph view's bundle loads its own beside the app's. */
const BUNDLE_COPY = "./route-controller.js?bundle=graph-view";
const anotherBundle = (): Promise<typeof import("./route-controller.js")> => import(/* @vite-ignore */ BUNDLE_COPY);

describe("the page's route, across its bundles", () => {
	it("is one state, whose views in either bundle are told once of a change and of an arrival", async () => {
		const other = await anotherBundle();
		const told: Array<string | null> = [];
		const stop = other.routeCell().subscribe((next) => void told.push(next.q));
		navigate({ q: "door" }, { history: HISTORY.push });
		arriveAt("#?q=note");
		expect(told).toEqual(["door", "note"]);
		stop();
		other.navigate({ q: null }, { history: HISTORY.replace });
		expect([route().q, routeCell().get().q, told.length]).toEqual([null, null, 2]);
	});
});

describe("whether the route states anything", () => {
	it("follows the parameters, not the text of the address", () => {
		expect(statesRoute()).toBe(false);
		arriveAt("#?access=all&utm=mail");
		expect(statesRoute(), "a parameter at its initial value, and one the route doesn't declare").toBe(false);
		arriveAt("#?access=unrestricted");
		expect(statesRoute()).toBe(true);
	});
});

describe("the page's address", () => {
	it("is without its fragment where a server serves the page, and absent where the page carries a record of actuality", () => {
		serveThePage();
		expect(pageAddress()).toBe(window.location.origin + window.location.pathname + window.location.search);
		carryAnActuality();
		expect(pageAddress()).toBeUndefined();
		serveThePage();
	});
});
