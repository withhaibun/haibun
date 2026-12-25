/**
 * The graph a view shows what it shows in, and its one form in the page's address: a built-in scene, a layout, the types it draws, the query each type's
 * records are selected by, and the record it is about. A view states what it knows and leaves out the rest, which the graph shows by its reader's own choices.
 */
import { curieOf, recordOfCurie, type TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import type { ViewType } from "../graph/domains/views.js";
import { GRAPH_PARAM, INITIAL_ROUTE, SCENE_PARAM, type TRoutePatch, type TRouteState } from "../domains/route.js";

export type TGraphShown = {
	/** The scene the graph opens in, which the rest of what is stated applies to. */
	readonly scene?: string;
	readonly layout?: ViewType;
	/** The types the graph draws, and no other. */
	readonly types?: readonly string[];
	/** The class expression that selects each type's records. */
	readonly queries?: Readonly<Record<string, string>>;
	/** The record the graph marks, with what it links to. */
	readonly focus?: TRecordName;
};

/** Returns the change of the route that states `shown` and nothing else of the graph, so a graph opens at what its link states and not at what an earlier link
 *  left. */
export const graphRoute = ({ scene, layout, types, queries, focus }: TGraphShown): TRoutePatch => ({
	[SCENE_PARAM]: scene ?? null,
	[GRAPH_PARAM.LAYOUT]: layout ?? null,
	[GRAPH_PARAM.TYPES]: [...(types ?? [])],
	[GRAPH_PARAM.QUERIES]: Object.entries(queries ?? {}).map(([label, expression]) => curieOf({ label, id: expression })),
	[GRAPH_PARAM.FOCUS]: focus === undefined ? null : curieOf(focus),
});

/** Returns the graph `route` states. */
export function graphShownBy(route: TRouteState): TGraphShown {
	const { [SCENE_PARAM]: scene, [GRAPH_PARAM.LAYOUT]: layout, [GRAPH_PARAM.TYPES]: types, [GRAPH_PARAM.QUERIES]: queries, [GRAPH_PARAM.FOCUS]: focus } = route;
	const stated = queries.flatMap((query) => recordOfCurie(query) ?? []);
	const about = recordOfCurie(focus);
	return {
		...(scene === null ? {} : { scene }),
		...(layout === null ? {} : { layout }),
		...(types.length === 0 ? {} : { types }),
		...(stated.length === 0 ? {} : { queries: Object.fromEntries(stated.map(({ label, id }) => [label, id])) }),
		...(about === undefined ? {} : { focus: about }),
	};
}

/** The change of the route that leaves out what it states of the graph beside its scene. */
export const NO_GRAPH_HINT: TRoutePatch = Object.fromEntries(Object.values(GRAPH_PARAM).map((name) => [name, INITIAL_ROUTE[name]]));
