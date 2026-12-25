/**
 * The page's route over a browser's address held in memory: a change writes the address once and then the state, an arrival writes the state alone, and the
 * path names the record a page was served at only while the page shows it.
 */
import { describe, expect, it } from "vitest";
import { Cell } from "@haibun/core/lib/machines/cell.js";
import { SHU_TAG } from "../../domains/elements.js";
import type { TNamedByAddress } from "../../domains/hydration.js";
import { hashWithColumns, routeHash } from "../derivations/address.js";
import { HISTORY, INITIAL_ROUTE, type THistory, type TRouteState } from "../domains/route.js";
import { OPEN_ADDRESS, type TPageRefusal } from "../domains/refusal.js";
import { following, malformedCause, navigate, openRoute, type TRouteScope } from "./route.js";

const SITE = "https://site.example";
const RECORD = "/spa/records/note/door";
const NOTE = "e:Note:door";
const NAMED: TNamedByAddress = { hash: hashWithColumns([NOTE]), root: "../../" };

/** A page at `at`, with every address it wrote and every route its views were told of. */
function aPage(at: string, { refusesWrites = false } = {}) {
	const entries = [new URL(at, SITE)];
	let current = 0;
	let arrived = (): void => undefined;
	const writes: Array<[THistory, string]> = [];
	const route = new Cell<TRouteState>(INITIAL_ROUTE);
	const refused = new Cell<TPageRefusal | null>(null);
	const write = (history: THistory, address: string): void => {
		writes.push([history, address]);
		if (refusesWrites) return;
		if (history === HISTORY.push) entries.splice(++current);
		entries[current] = new URL(address, entries[current] ?? entries[current - 1]);
	};
	const scope: TRouteScope = {
		address: {
			origin: () => SITE,
			at: () => new URL(entries[current] as URL),
			push: (address) => write(HISTORY.push, address),
			replace: (address) => write(HISTORY.replace, address),
			hold: () => undefined,
			held: () => null,
			onArrival: (fn) => {
				arrived = fn;
				return () => void (arrived = () => undefined);
			},
			reload: () => undefined,
		},
		route,
		refused,
		held: { served: undefined, stop: undefined },
	};
	const told: TRouteState[] = [];
	return {
		scope,
		writes,
		told,
		route: () => following(scope).route.get(),
		refusal: () => refused.get(),
		/** Counts from here the routes the views are told of. */
		follow: () => route.subscribe((next) => void told.push(next)),
		at: () => scope.address.at().href.slice(SITE.length),
		/** Leaves the current entry by `steps`, as Back and Forward do. */
		go: (steps: number) => {
			current += steps;
			arrived();
		},
		arriveAt: (address: string) => {
			entries.splice(++current);
			entries[current] = new URL(address, entries[current - 1]);
			arrived();
		},
	};
}

describe("a change of the route", () => {
	it("writes the address once, in a new entry or in place of the current one, and tells the views once", () => {
		const page = aPage("/spa");
		page.route();
		page.follow();
		navigate(page.scope, { label: "Email", q: "door", col: [SHU_TAG.MONITOR_COLUMN] }, { history: HISTORY.push });
		navigate(page.scope, { active: SHU_TAG.MONITOR_COLUMN }, { history: HISTORY.replace });
		expect(page.writes.map(([history]) => history)).toEqual([HISTORY.push, HISTORY.replace]);
		expect(page.told.map(({ label, active }) => [label, active])).toEqual([
			["Email", null],
			["Email", SHU_TAG.MONITOR_COLUMN],
		]);
		expect(page.at()).toBe(`/spa${routeHash(page.route())}`);
	});

	it("writes nothing where the route already states it", () => {
		const page = aPage("/spa#?label=Email");
		navigate(page.scope, { label: "Email", offset: 0 }, { history: HISTORY.push });
		expect(page.writes).toEqual([]);
	});

	it("is held in memory where the browser refuses to write the address of a report opened from a file", () => {
		const page = aPage("file:///tmp/report.html", { refusesWrites: true });
		page.route();
		page.follow();
		navigate(page.scope, { "u-goal": "vc" }, { history: HISTORY.push });
		expect([page.route()["u-goal"], page.told.length]).toEqual(["vc", 1]);
		navigate(page.scope, { "u-goal": null }, { history: HISTORY.push });
		expect(page.route()).toEqual(INITIAL_ROUTE);
	});
});

describe("an arrival at an address", () => {
	it("sets the route Back and Forward reach, without a write", () => {
		const page = aPage("/spa#?label=Email");
		page.route();
		navigate(page.scope, { q: "door", offset: 20 }, { history: HISTORY.push });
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
		page.route();
		page.arriveAt(`#?open=${SHU_TAG.MONITOR_COLUMN}`);
		expect(page.writes).toEqual([[HISTORY.replace, `#?label=File&col=${SHU_TAG.MONITOR_COLUMN}&active=${SHU_TAG.MONITOR_COLUMN}`]]);
		expect(page.route()).toMatchObject({ label: "File", col: [SHU_TAG.MONITOR_COLUMN] });
	});

	it("leaves the route as it is at a fragment that names a place in the page", () => {
		const page = aPage("/spa#?label=File");
		page.route();
		page.arriveAt("#section-2");
		expect([page.route().label, page.at(), page.writes]).toEqual(["File", "/spa#section-2", []]);
	});

	it("refuses an address with a malformed parameter whole, keeps the address and the route, and links the rest of it", () => {
		const page = aPage("/spa#?label=File");
		page.route();
		page.arriveAt("#?label=Email&access=Private");
		expect(page.refusal()).toMatchObject({ error: malformedCause(["access"]), remedy: { do: OPEN_ADDRESS, addresses: [{ href: "#?label=Email" }] } });
		expect([page.route().label, page.at()]).toEqual(["File", "/spa#?label=Email&access=Private"]);
		page.arriveAt("#?label=Email");
		expect([page.refusal(), page.route().label]).toEqual([null, "Email"]);
	});

	it("ends a refusal as the reader changes the route from the page, with the address written over the one refused", () => {
		const page = aPage("/spa#?label=File");
		page.route();
		page.arriveAt("#?access=Private");
		navigate(page.scope, { label: "File" }, { history: HISTORY.push });
		expect([page.refusal(), page.at()]).toEqual([null, "/spa#?label=File"]);
	});
});

describe("the route a page opens at", () => {
	it("is what the address's hash states, and what its query states where it has no hash", () => {
		const stated = aPage("/spa?label=Researcher#?label=Email");
		expect([openRoute(stated.scope, undefined), stated.route().label]).toEqual([true, "Email"]);
		const queried = aPage("/spa?label=Researcher");
		expect([openRoute(queried.scope, undefined), queried.route().label, queried.at()]).toEqual([false, "Researcher", "/spa?label=Researcher#?label=Researcher"]);
	});

	it("refuses a query with a malformed parameter", () => {
		const page = aPage("/spa?access=root&q=door");
		openRoute(page.scope, undefined);
		expect(page.refusal()?.error).toBe(malformedCause(["access"]));
	});

	it("is the record the page was served at, at the line the address names", () => {
		const page = aPage(`${RECORD}#L12`);
		expect(openRoute(page.scope, NAMED)).toBe(true);
		expect(page.route().col).toEqual([`${NOTE}#L12`]);
	});

	it("keeps the record's path while the page shows the record, and is at the application's root otherwise", () => {
		const page = aPage(RECORD);
		openRoute(page.scope, NAMED);
		expect(page.at()).toBe(`${RECORD}${routeHash({ col: [NOTE] })}`);
		navigate(page.scope, { col: [NOTE, SHU_TAG.MONITOR_COLUMN] }, { history: HISTORY.push });
		expect(page.at()).toContain(RECORD);
		navigate(page.scope, { col: [SHU_TAG.MONITOR_COLUMN] }, { history: HISTORY.push });
		expect(page.at()).toBe(`/spa/${routeHash({ col: [SHU_TAG.MONITOR_COLUMN] })}`);
		page.go(-1);
		expect([page.at(), page.route().col]).toEqual([`${RECORD}${routeHash({ col: [NOTE, SHU_TAG.MONITOR_COLUMN] })}`, [NOTE, SHU_TAG.MONITOR_COLUMN]]);
	});
});
