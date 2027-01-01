/**
 * The page's route over a browser's address held in memory: a change writes the address once and then the state, an arrival writes the state alone, and the
 * path names the record a page was served at only while the page shows it.
 */
import { describe, expect, it } from "vitest";
import { Cell } from "@haibun/core/lib/machines/cell.js";
import { SHU_TAG } from "../../domains/elements.js";
import type { TNamedByAddress } from "../../domains/hydration.js";
import { hashWithColumns, routeHash } from "../derivations/address.js";
import { GRAPH_PARAM, HISTORY, INITIAL_ROUTE, type TRouteState } from "../domains/route.js";
import { OPEN_ADDRESS } from "../domains/refusal.js";
import { HeldHistory } from "../../test/held-history.js";
import { NO_PLACES, type TPlaces } from "../domains/entry-places.js";
import { EntryPlaces } from "./entry-places.js";
import { malformedCause } from "../derivations/address.js";
import { PageRoute, type TDeclaredNames } from "./route.js";

const SITE = "https://site.example";
const RECORD = "/spa/records/note/door";
const NOTE = "e:Note:door";
const NAMED: TNamedByAddress = { hash: hashWithColumns([NOTE]), root: "../../" };

/** A page that holds no declaration of the site's types, which checks no name. */
const NOTHING_DECLARED: TDeclaredNames = { undeclaredIn: () => [], follow: () => () => undefined };

/** A page at `at`, with every address it wrote and every route its views were told of. */
function aPage(at: string, { refusesWrites = false, declared = NOTHING_DECLARED }: { refusesWrites?: boolean; declared?: TDeclaredNames } = {}) {
	const address = new HeldHistory(new URL(at, SITE).href, refusesWrites);
	const places = new EntryPlaces({ address, returned: new Cell<TPlaces>(NO_PLACES), shown: () => NO_PLACES });
	const route = new PageRoute({ address, places, state: new Cell<TRouteState>(INITIAL_ROUTE), declared }).follow();
	const told: TRouteState[] = [];
	return {
		navigate: route.navigate.bind(route),
		open: route.open.bind(route),
		writes: address.writes,
		told,
		route: () => route.state.get(),
		refusal: () => route.refused.get(),
		/** Counts from here the routes the views are told of. */
		follow: () => route.state.subscribe((next) => void told.push(next)),
		at: () => address.at().href.slice(SITE.length),
		go: (steps: number) => address.go(steps),
		arriveAt: (at: string) => address.follow(at),
	};
}

describe("a change of the route", () => {
	it("writes the address once, in a new entry or in place of the current one, and tells the views once", () => {
		const page = aPage("/spa");
		page.follow();
		page.navigate({ label: "Email", q: "door", col: [SHU_TAG.MONITOR_COLUMN] }, { history: HISTORY.push });
		page.navigate({ active: SHU_TAG.MONITOR_COLUMN }, { history: HISTORY.replace });
		expect(page.writes.map(([history]) => history)).toEqual([HISTORY.push, HISTORY.replace]);
		expect(page.told.map(({ label, active }) => [label, active])).toEqual([
			["Email", null],
			["Email", SHU_TAG.MONITOR_COLUMN],
		]);
		expect(page.at()).toBe(`/spa${routeHash(page.route())}`);
	});

	it("writes nothing where the route already states it", () => {
		const page = aPage("/spa#?label=Email");
		page.navigate({ label: "Email", offset: 0 }, { history: HISTORY.push });
		expect(page.writes).toEqual([]);
	});

	it("is held in memory where the browser refuses to write the address of a report opened from a file", () => {
		const page = aPage("file:///tmp/report.html", { refusesWrites: true });
		page.follow();
		page.navigate({ label: "Email" }, { history: HISTORY.push });
		expect([page.route().label, page.told.length]).toEqual(["Email", 1]);
		page.navigate({ label: null }, { history: HISTORY.push });
		expect(page.route()).toEqual(INITIAL_ROUTE);
	});
});

describe("an arrival at an address", () => {
	it("sets the route Back and Forward reach, without a write", () => {
		const page = aPage("/spa#?label=Email");
		page.navigate({ q: "door", offset: 20 }, { history: HISTORY.push });
		const writes = page.writes.length;
		page.follow();
		page.go(-1);
		expect(page.route()).toMatchObject({ label: "Email", q: null, offset: 0 });
		page.go(1);
		expect(page.route()).toMatchObject({ label: "Email", q: "door", offset: 20 });
		expect([page.writes.length, page.told.length]).toEqual([writes, 2]);
	});

	it("rewrites an address in another form than the route's own in place, and tells the views of what it states", () => {
		const page = aPage("/spa#?label=File");
		page.arriveAt(`#?open=${SHU_TAG.MONITOR_COLUMN}`);
		expect(page.writes).toEqual([[HISTORY.replace, `#?label=File&col=${SHU_TAG.MONITOR_COLUMN}&active=${SHU_TAG.MONITOR_COLUMN}`]]);
		expect(page.route()).toMatchObject({ label: "File", col: [SHU_TAG.MONITOR_COLUMN] });
	});

	it("leaves the route as it is at a fragment that names a place in the page", () => {
		const page = aPage("/spa#?label=File");
		page.arriveAt("#section-2");
		expect([page.route().label, page.at(), page.writes]).toEqual(["File", "/spa#section-2", []]);
	});

	it("refuses an address with a malformed parameter whole, keeps the address and the route, and links the rest of it", () => {
		const page = aPage("/spa#?label=File");
		page.arriveAt("#?label=Email&access=Confidential");
		expect(page.refusal()).toMatchObject({ error: malformedCause(["access"]), remedy: { do: OPEN_ADDRESS, addresses: [{ href: "#?label=Email" }] } });
		expect([page.route().label, page.at()]).toEqual(["File", "/spa#?label=Email&access=Confidential"]);
		page.arriveAt("#?label=Email");
		expect([page.refusal(), page.route().label]).toEqual([null, "Email"]);
	});

	it("ends a refusal as the reader changes the route from the page, with the address written over the one refused", () => {
		const page = aPage("/spa#?label=File");
		page.arriveAt("#?access=Confidential");
		page.navigate({ label: "File" }, { history: HISTORY.push });
		expect([page.refusal(), page.at()]).toEqual([null, "/spa#?label=File"]);
	});
});

describe("the route a page opens at", () => {
	it("is what the address's hash states, and what its query states where it has no hash", () => {
		const stated = aPage("/spa?label=Researcher#?label=Email");
		expect([stated.open(undefined), stated.route().label]).toEqual([true, "Email"]);
		const queried = aPage("/spa?label=Researcher");
		expect([queried.open(undefined), queried.route().label, queried.at()]).toEqual([false, "Researcher", "/spa?label=Researcher#?label=Researcher"]);
	});

	it("shows no type at a hash without parameters, whatever its query names, so a type a reader cleared stays cleared as they reload", () => {
		const opened = aPage("/spa?label=Researcher");
		opened.open(undefined);
		opened.navigate({ label: null }, { history: HISTORY.push });
		expect(opened.at()).toBe("/spa?label=Researcher#?");
		const reloaded = aPage(opened.at());
		expect([reloaded.open(undefined), reloaded.route().label]).toEqual([true, null]);
	});

	it("refuses a query with a malformed parameter", () => {
		const page = aPage("/spa?access=root&q=door");
		page.open(undefined);
		expect(page.refusal()?.error).toBe(malformedCause(["access"]));
	});

	it("stays refused as the page puts back the panes of an earlier visit, so a reader who opens a malformed link reads why it isn't shown", () => {
		const page = aPage("/spa#?access=Confidential");
		page.open(undefined);
		page.navigate({ col: [SHU_TAG.MONITOR_COLUMN] }, { history: HISTORY.replace });
		expect(page.route().col).toEqual([SHU_TAG.MONITOR_COLUMN]);
		expect([page.refusal()?.error, page.at()]).toEqual([malformedCause(["access"]), "/spa#?access=Confidential"]);
	});

	it("is the record the page was served at, at the line the address names", () => {
		const page = aPage(`${RECORD}#L12`);
		expect(page.open(NAMED)).toBe(true);
		expect(page.route().col).toEqual([`${NOTE}#L12`]);
	});

	it("is at the application's root where the hash of a record's address states other panes", () => {
		const page = aPage(`${RECORD}${hashWithColumns([SHU_TAG.MONITOR_COLUMN])}`);
		expect([page.open(NAMED), page.at()]).toEqual([true, `/spa/${hashWithColumns([SHU_TAG.MONITOR_COLUMN])}`]);
	});

	it("keeps the record's path while the page shows the record, and is at the application's root otherwise", () => {
		const page = aPage(RECORD);
		page.open(NAMED);
		expect(page.at()).toBe(`${RECORD}${routeHash({ col: [NOTE] })}`);
		page.navigate({ col: [NOTE, SHU_TAG.MONITOR_COLUMN] }, { history: HISTORY.push });
		expect(page.at()).toContain(RECORD);
		page.navigate({ col: [SHU_TAG.MONITOR_COLUMN] }, { history: HISTORY.push });
		expect(page.at()).toBe(`/spa/${routeHash({ col: [SHU_TAG.MONITOR_COLUMN] })}`);
		page.go(-1);
		expect([page.at(), page.route().col]).toEqual([`${RECORD}${routeHash({ col: [NOTE, SHU_TAG.MONITOR_COLUMN] })}`, [NOTE, SHU_TAG.MONITOR_COLUMN]]);
	});
});

describe("the route of a page served at the address of a list", () => {
	const LIST = "/records/letter";
	const LISTED = { hash: routeHash({ label: "Letter" }), root: "../spa/" };

	it("is the list's, at its path while the page lists those records, and at the application's root once it lists others", () => {
		const page = aPage(LIST);
		expect([page.open(LISTED), page.route().label, page.at()]).toEqual([true, "Letter", `${LIST}${LISTED.hash}`]);
		page.navigate({ col: [NOTE] }, { history: HISTORY.push });
		expect(page.at()).toBe(`${LIST}${routeHash({ label: "Letter", col: [NOTE] })}`);
		page.navigate({ label: "Email" }, { history: HISTORY.push });
		expect(page.at()).toBe(`/spa/${routeHash({ label: "Email", col: [NOTE] })}`);
	});
});

describe("an address that states a name the site doesn't declare", () => {
	const HELD = "#?label=Email&g-type=Email";
	const UNDECLARED = "#?label=Email&g-type=Email&g-type=Ghost";
	const undeclaredIn: TDeclaredNames["undeclaredIn"] = (route) => (route[GRAPH_PARAM.TYPES].includes("Ghost") ? [GRAPH_PARAM.TYPES] : []);
	const refusal = { error: malformedCause([GRAPH_PARAM.TYPES]), remedy: { do: OPEN_ADDRESS, addresses: [expect.objectContaining({ href: "#?label=Email" })] } };

	it("is refused whole: the page keeps the route it showed, the address stays as written, and the refusal links the rest", () => {
		const page = aPage(`/spa${HELD}`, { declared: { undeclaredIn, follow: () => () => undefined } });
		page.arriveAt(`/spa${UNDECLARED}`);
		expect(page.refusal()).toEqual(refusal);
		expect([page.route()[GRAPH_PARAM.TYPES], page.at()]).toEqual([["Email"], `/spa${UNDECLARED}`]);
	});

	it("is refused as the page comes to hold the site's types, where it opened at the address before", () => {
		const held = new Cell(false);
		const page = aPage(`/spa${UNDECLARED}`, { declared: { undeclaredIn: (route) => (held.get() ? undeclaredIn(route) : []), follow: (listener) => held.subscribe(listener) } });
		expect(page.refusal(), "the page can't tell before it holds the types").toBeNull();
		held.set(true);
		expect([page.refusal(), page.route(), page.at()]).toEqual([refusal, INITIAL_ROUTE, `/spa${UNDECLARED}`]);
	});
});
