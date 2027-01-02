/** What a view states of its graph, as the page's address holds it and a page that opens the address reads it. */
import { describe, expect, it } from "vitest";
import { VIEW } from "../graph/domains/views.js";
import { GRAPH_ABOUT, GRAPH_FOLLOW, GRAPH_PARAM, INITIAL_ROUTE, SCENE_PARAM } from "../domains/route.js";
import { patched, routeHash, statedBy } from "./address.js";
import { graphRoute, graphShownBy, type TGraphShown } from "./graph-shown.js";

const readBack = (shown: TGraphShown): TGraphShown => graphShownBy(patched(INITIAL_ROUTE, statedBy(routeHash(graphRoute(shown))).patch));

describe("the graph an address states", () => {
	it.each<[string, TGraphShown]>([
		["a scene and a layout", { scene: "proof", layout: VIEW.lr }],
		["types, and the query of one whose expression holds a colon and a comma", { types: ["Email", "Note"], queries: { Email: "folder value 'a: b, c'" } }],
		["a record whose id holds colons", { focus: { label: "Agent", id: "did:key:z6Mk" } }],
		["who may read a record", { scene: "authority", focus: { label: "Note", id: "1" }, about: GRAPH_ABOUT.readers }],
		["that the graph follows", { layout: VIEW.globe, follow: GRAPH_FOLLOW.on }],
		["that it stays", { follow: GRAPH_FOLLOW.off }],
		["nothing", {}],
	])("is read back as it was stated: %s", (_, shown) => expect(readBack(shown)).toEqual(shown));

	it("states every parameter of the graph, so nothing an earlier link stated stays", () => {
		const earlier = patched(
			INITIAL_ROUTE,
			graphRoute({ scene: "proof", layout: VIEW.lr, types: ["Email"], queries: { Email: "x" }, focus: { label: "Email", id: "1" }, about: GRAPH_ABOUT.readers }),
		);
		expect(patched(earlier, graphRoute({ focus: { label: "Note", id: "2" } }))).toEqual({ ...INITIAL_ROUTE, [GRAPH_PARAM.FOCUS]: "Note:2" });
		expect(Object.keys(graphRoute({})).sort()).toEqual([SCENE_PARAM, ...Object.values(GRAPH_PARAM)].sort());
	});

	it.each([
		[GRAPH_PARAM.LAYOUT, "spiral"],
		[GRAPH_PARAM.QUERIES, "a query without its type"],
		[GRAPH_PARAM.FOCUS, "a-record-without-its-type"],
		[GRAPH_PARAM.ABOUT, "writers"],
		[GRAPH_PARAM.FOLLOW, "sometimes"],
	])("doesn't take a malformed %s", (name, text) => expect(statedBy(`#?${new URLSearchParams({ [name]: text })}`)).toEqual({ patch: {}, malformed: [name] }));
});
