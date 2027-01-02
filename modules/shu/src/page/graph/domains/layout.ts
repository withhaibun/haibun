/** What a layout of the graph is given, and what it returns. Force inputs use typed arrays handed to a worker without a copy; structured inputs carry node boxes, edges, and optional compound groups for ELK. */

type TNumbers = Float64Array<ArrayBuffer>;

/** The nodes and the links of one force placement, each by its index. A number a node or a link doesn't state is NaN. */
export type TForceLayoutInput = {
	kind: "force";
	/** The nodes the graph already placed hold still, so its newcomers settle near where they start in place of crossing the layout. */
	damped: boolean;
	/** The x and y of each node before the placement. */
	at: TNumbers;
	/** The x and y each node is held at. */
	held: TNumbers;
	/** The x and y each node is drawn toward, and how strongly. */
	toward: TNumbers;
	/** How strongly each node repels the others. */
	charge: TNumbers;
	/** The radius within which each node keeps another out. */
	radius: TNumbers;
	/** The nodes each link joins. */
	ends: Uint32Array<ArrayBuffer>;
	/** The length each link is drawn to. */
	length: TNumbers;
	/** How strongly each link is drawn to its length. One that doesn't state it is as strong as its ends have few links. */
	spring: TNumbers;
};

/** The ELK algorithms exposed by the structured layout views. */
export type TElkAlgorithm = "layered" | "stress" | "radial" | "mrtree" | "box";

/** Flow direction for directed ELK layouts. */
export type TElkDirection = "DOWN" | "RIGHT";

/** A node box passed to ELK, with an optional compound group key. */
export type TElkNodeInput = { id: string; w: number; h: number; group?: string };

/** A directed edge passed to ELK, keyed by the scene's link key. `targetFirst` states that its target comes before its source in a layout with a direction. */
export type TElkEdgeInput = { id: string; source: string; target: string; targetFirst?: boolean };

/** A 2D point along a routed edge polyline returned by ELK. */
export type TEdgeBend = { x: number; y: number };

/** Input for an ELK layout run in the worker or headlessly. */
export type TElkLayoutInput = {
	kind: "elk";
	algorithm: TElkAlgorithm;
	direction?: TElkDirection;
	nodes: TElkNodeInput[];
	edges: TElkEdgeInput[];
	/** Preferred root node for radial/tree placement when present. */
	rootId?: string;
	/** Multiplicative spacing scale applied to node, layer, and component gaps. */
	spacing: number;
	/** The ELK layout options the reader's choices state. */
	options: Readonly<Record<string, string>>;
};

/** Floor for the rank-axis span so shallow directed flows clear compressed time depth. */
export const LAYERED_MIN_FLOW_SPAN = 120;

/** Thrown when an in-flight layout request is cancelled because a newer request replaced it or the worker was disposed. */
export class SupersededLayoutError extends Error {
	constructor() {
		super("layout superseded by a newer request");
		this.name = "SupersededLayoutError";
	}
}

/** Whether `cause` is a cancelled layout superseded by a newer request. */
export const isSupersededLayout = (cause: unknown): boolean => cause instanceof SupersededLayoutError;

/** Any layout placement request handled by the layout worker. */
export type TLayoutInput = TForceLayoutInput | TElkLayoutInput;

/** A placement sent to the layout worker, by the id its answer states. */
export type TLayoutWorkerRequest = { id: number; input: TLayoutInput };
/** Message posted back by the layout worker. */
export type TLayoutWorkerResponse = { id: number } & ({ ok: true; result: TLayoutResult } | { ok: false; error: string });

/** The x and y of each node, by its index. */
export type TPlaces = TNumbers;

/** Placement output from the layout worker: node coordinates plus optional routed edge polylines keyed by edge id. */
export type TLayoutResult = { places: TPlaces; edgeRoutes?: Record<string, TEdgeBend[]> };

/** What a graph states that it does while its records are placed. */
export const LAYING_OUT = "Laying out";

/** The control of a refusal that lays the graph out again. */
export const LAY_OUT_AGAIN = "Lay the graph out again";
