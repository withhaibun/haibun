import { describe, expect, it } from "vitest";
import { Access, AccessQuery } from "@haibun/core/lib/domains/resources.js";
import { TIME_BASIS, WINDOW_BY } from "@haibun/core/lib/records/domains/time-window.js";
import { arrivedAt, indexMinimizedAtOpening, patched, routeHash, statedBy, statedByQuery } from "./address.js";
import { SHU_TAG } from "../../domains/elements.js";
import { INITIAL_ROUTE, ROUTE_PARAMS, RoutePatchSchema, RouteStateSchema, type TRoutePatch, type TRouteState } from "../domains/route.js";

/** A route that states every parameter, each at another value than an address leaves out. */
const EVERY: TRouteState = RouteStateSchema.parse({
	label: "Email",
	q: "INBOX",
	sort: "dateSent",
	group: "city",
	order: "asc",
	offset: 40,
	access: Access.opened,
	at: "2026-12-15T14:00:00.000Z",
	span: "4h",
	by: WINDOW_BY.read,
	basis: TIME_BASIS.valid,
	x: 'size some xsd:integer[>= "1"^^xsd:integer, <= "9"^^xsd:integer]',
	layout: "thread",
	scene: "proof",
	ask: "0.1.5",
	"ask-at": 1795959955463,
	"u-waypoint": "VC issued",
	"u-criterion": "e:Requirement:hang",
	"u-plan": "e:Action:hang",
	"g-layout": "lr",
	"g-type": ["Email", "Action"],
	"g-query": ["Email:folder%20value%20'INBOX'"],
	"g-focus": "Email:msg-1",
	col: ["e:Email:msg-1~max", SHU_TAG.MONITOR_COLUMN],
	active: SHU_TAG.MONITOR_COLUMN,
});

describe("the address of a route", () => {
	it("round-trips a route that states every parameter, and each of them alone", () => {
		expect(
			ROUTE_PARAMS.filter((name) => name !== "u-goal" && routeHash({ [name]: EVERY[name] }) === routeHash({})),
			"a parameter this case doesn't state",
		).toEqual([]);
		expect(statedBy(routeHash(EVERY))).toEqual({ patch: { ...EVERY, "u-goal": undefined }, malformed: [] });
		for (const name of ROUTE_PARAMS) expect(patched(INITIAL_ROUTE, statedBy(routeHash({ [name]: EVERY[name] })).patch), name).toEqual({ ...INITIAL_ROUTE, [name]: EVERY[name] });
	});

	it("states each parameter in one order, whatever the order of the patch, with the columns and the active pane last", () => {
		const hash = "#?label=Email&access=public&scene=proof&col=shu-monitor-column&col=shu-unification&active=query";
		expect(routeHash({ active: "query", col: [SHU_TAG.MONITOR_COLUMN, SHU_TAG.UNIFICATION], scene: "proof", access: Access.public, label: "Email" })).toBe(hash);
		expect(routeHash(statedBy("#?active=query&col=shu-monitor-column&scene=proof&col=shu-unification&access=public&label=Email").patch)).toBe(hash);
	});

	it("leaves out a parameter at the value an address needn't state, and keeps a narrowing", () => {
		expect(routeHash(INITIAL_ROUTE)).toBe(routeHash({}));
		expect(routeHash({ label: "Email", order: "desc", offset: 0, access: AccessQuery.all })).toBe("#?label=Email");
		expect(routeHash({ access: Access.private })).toBe("#?access=private");
	});

	it("reads a hash with or without its question mark, and an address's query, as the same route", () => {
		expect(statedBy("#access=public")).toEqual(statedBy("#?access=public"));
		expect(statedByQuery("?label=Researcher")).toEqual(statedBy("#?label=Researcher"));
	});

	it.each(["order=sideways", "offset=abc", "offset=-3", "access=Private", "layout=grid", "ask-at=noon", "at=yesterday", "span=1fortnight", "span=0h", "by=seen", "basis=guessed"])(
		"names the parameter of %s as malformed, and reads the rest",
		(text) => {
			expect(statedBy(`#?label=Email&${text}`)).toEqual({ patch: { label: "Email" }, malformed: [text.split("=")[0]] });
		},
	);

	it("reads a parameter without a value, and one the route doesn't declare, as stating nothing", () => {
		expect(statedBy("#?label=&col=&utm=mail&q=door")).toEqual({ patch: { q: "door" }, malformed: [] });
	});
});

describe("a change of a route", () => {
	it("changes what its patch states, removes what it states as null, and keeps the rest", () => {
		expect(patched(EVERY, { q: "widgets", label: null, scene: undefined })).toEqual({ ...EVERY, q: "widgets", label: null });
	});

	it("refuses a value a parameter doesn't take, and a patch of a parameter the route doesn't declare", () => {
		expect(() => patched(INITIAL_ROUTE, { offset: -1 })).toThrow();
		expect(() => patched(INITIAL_ROUTE, { q: "" }), "an empty text, which an address doesn't distinguish from a removed one").toThrow();
		expect(RoutePatchSchema.safeParse({ utm: "mail" }).success).toBe(false);
		expect(RoutePatchSchema.parse({ q: null, scene: "proof" })).toEqual({ q: null, scene: "proof" });
	});

	it("states a goal or a waypoint, never both: the one the change states, and the waypoint of an address that states both", () => {
		const both: TRoutePatch = { "u-goal": "vc", "u-waypoint": "VC issued" };
		expect(patched(INITIAL_ROUTE, both)).toMatchObject({ "u-goal": null, "u-waypoint": "VC issued" });
		expect(patched(EVERY, { "u-goal": "vc" })).toMatchObject({ "u-goal": "vc", "u-waypoint": null });
	});
});

describe("the route of an address a page arrives at", () => {
	const shown = patched(INITIAL_ROUTE, { label: "File", sort: "dateModified", col: [SHU_TAG.MONITOR_COLUMN], active: SHU_TAG.MONITOR_COLUMN });

	it("is what the hash states whole, so a parameter it leaves out is at its initial value", () => {
		expect(arrivedAt(shown, "#?q=door")).toEqual({ route: patched(INITIAL_ROUTE, { q: "door" }), malformed: [] });
		expect(arrivedAt(shown, "")?.route).toEqual(INITIAL_ROUTE);
	});

	it("adds the panes of a document's link to the page's own, the last of them active", () => {
		const opened = arrivedAt(shown, `#?open=${SHU_TAG.POLYMORPHIC_GRAPH_VIEW}&open=${SHU_TAG.DOCUMENT_COLUMN}~min`)?.route;
		const document = `${SHU_TAG.DOCUMENT_COLUMN}~min`;
		expect(opened).toEqual({ ...shown, col: [SHU_TAG.MONITOR_COLUMN, SHU_TAG.POLYMORPHIC_GRAPH_VIEW, document], active: document });
	});

	it("is undefined for a fragment that names a place in the page", () => {
		expect(arrivedAt(shown, "#L12")).toBeUndefined();
		expect(arrivedAt(shown, "#section-2")).toBeUndefined();
	});
});

describe("the index pane's state at an opening", () => {
	const opening = { shown: 0, indexActive: false, label: null, q: null };

	it("minimizes where the page opens on actuality's views", () => {
		expect(indexMinimizedAtOpening({ ...opening, shown: 1, label: "Invalidation" })).toBe(true);
	});

	it("minimizes for an address that names panes without a type or a search", () => {
		expect(indexMinimizedAtOpening(opening)).toBe(true);
	});

	it("opens for an address that names a type or a search beside other panes", () => {
		expect(indexMinimizedAtOpening({ ...opening, label: "Invalidation" })).toBe(false);
		expect(indexMinimizedAtOpening({ ...opening, q: "Person" })).toBe(false);
	});

	it("keeps the reader's state for an address that names neither a pane nor a query", () => {
		expect(indexMinimizedAtOpening({ ...opening, indexActive: true })).toBeUndefined();
	});
});
