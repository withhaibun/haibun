/**
 * The page's route: what the browser's address states of the page. Each parameter is declared here once, with the values it takes and the
 * value it has where an address doesn't state it, in the order an address states them. `null` is the value of a parameter the address leaves
 * out. A view writes a change of the route as a patch of these parameters (`pipelines/route.ts`) and follows the state's signal.
 */
import * as z from "zod";
import { CHAT_VIEW_PARAM, CONVERSATION_PARAM, UNIFICATION_PARAM } from "../../domains/elements.js";
import { recordOfCurie } from "@haibun/core/lib/records/domains/unit.js";
import { VIEW_TYPES } from "../graph/domains/views.js";
import { PageWindowSchema } from "./page-window.js";
import { ViewQuerySchema } from "./view-query.js";

/** The parameter that names one open column by its pane's entry, once for each column, in order. */
export const COLUMN_PARAM = "col";

/** The parameter that names the active pane by its pane id. */
export const ACTIVE_PARAM = "active";

/** The parameter that names a saved or built-in graph scene to open with. */
export const SCENE_PARAM = "scene";

/** The parameters that state how the graph opens beside its scene: its layout, each type it draws, each type's query as `Type:expression`, and the record it
 *  marks as `Type:id`. Each parameter of the graph is a field of `TGraphShown` (`derivations/graph-shown.ts`). */
export const GRAPH_PARAM = { LAYOUT: "g-layout", TYPES: "g-type", QUERIES: "g-query", FOCUS: "g-focus" } as const;

/** A parameter whose text names a type before a colon, and what it states of the type after it. */
const ofType = z.string().refine((value) => recordOfCurie(value) !== undefined, { error: "states no type before a colon" });

/** A parameter whose text the page takes as it stands. */
const text = (said: string) => z.string().min(1).nullable().default(null).describe(said);

export const RouteStateSchema = z.object({
	...ViewQuerySchema.shape,
	...PageWindowSchema.shape,
	[SCENE_PARAM]: text("The graph's scene"),
	[GRAPH_PARAM.LAYOUT]: z.enum(VIEW_TYPES).nullable().default(null).describe("The graph's layout"),
	[GRAPH_PARAM.TYPES]: z.array(z.string().min(1)).default([]).describe("The types the graph draws"),
	[GRAPH_PARAM.QUERIES]: z.array(ofType).default([]).describe("The class expression that selects the records of a type the graph draws"),
	[GRAPH_PARAM.FOCUS]: ofType.nullable().default(null).describe("The record the graph marks"),
	[CONVERSATION_PARAM]: text("The conversation the ask shows, by its session"),
	[CHAT_VIEW_PARAM]: z.coerce.number().int().nullable().default(null).describe("The instant the conversation is read at, in epoch milliseconds"),
	[UNIFICATION_PARAM.GOAL]: text("The goal the Unification view opens"),
	[UNIFICATION_PARAM.WAYPOINT]: text("The waypoint the Unification view selects"),
	[UNIFICATION_PARAM.CRITERION]: text("The criterion the Unification view opens at"),
	[UNIFICATION_PARAM.PLAN]: text("What the Unification view plans a path to"),
	// The columns and then the active pane end an address.
	[COLUMN_PARAM]: z.array(z.string().min(1)).default([]).describe("The open columns"),
	[ACTIVE_PARAM]: text("The active pane"),
});
export type TRouteState = z.infer<typeof RouteStateSchema>;
export type TRouteParam = keyof TRouteState;

/** The parameters that state the page's panes. */
export const PanesRouteSchema = RouteStateSchema.pick({ [COLUMN_PARAM]: true, [ACTIVE_PARAM]: true });
export type TPanesRoute = z.infer<typeof PanesRouteSchema>;

/** A change of the route: the parameters it states, each with its next value, and `null` to leave one out of the address. */
export type TRoutePatch = Partial<TRouteState>;
export const RoutePatchSchema = z.strictObject(
	Object.fromEntries(Object.entries(RouteStateSchema.shape).map(([name, value]) => [name, value.unwrap().optional()])),
) as unknown as z.ZodType<TRoutePatch>;

/** The route's parameters, in the order an address states them. */
export const ROUTE_PARAMS = Object.keys(RouteStateSchema.shape) as TRouteParam[];

/** The parameters an address states once for each value. */
export const LISTED_PARAMS: ReadonlySet<TRouteParam> = new Set(ROUTE_PARAMS.filter((name) => RouteStateSchema.shape[name].unwrap() instanceof z.ZodArray));

/** The route of an address that states no parameter. */
export const INITIAL_ROUTE: TRouteState = RouteStateSchema.parse({});

/** Parameters of which a route states one at a time, the first of them where an address states more: the Unification view shows the paths to a
 *  goal, or the features that use a waypoint. */
export const ONE_AT_A_TIME: ReadonlyArray<readonly TRouteParam[]> = [[UNIFICATION_PARAM.WAYPOINT, UNIFICATION_PARAM.GOAL]];

/** The parameter an instant a view holds is stated by. */
export type TInstantParam = typeof CHAT_VIEW_PARAM;

/** How a change of the route changes the browser's history. A push adds an entry, which Back leaves and Forward reaches again. A replacement
 *  rewrites the current entry. */
export const HISTORY = { push: "push", replace: "replace" } as const;
export type THistory = (typeof HISTORY)[keyof typeof HISTORY];
