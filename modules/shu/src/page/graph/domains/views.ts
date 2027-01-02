// The polymorphic's central CATALOG of view-type + camera identifiers: the SINGLE source for these strings. Other modules don't
// declare them as bare literals: the scene modes, the camera, the data pipeline, the view, and the controls all
// reference VIEW.* / REFRAME.*. A rename or a new view is one edit here.

/** The view types the polymorphic view can render. force/td/lr/spine place x/y over recorded depth z; gantt, calendar and sequence are time-on-z views; map is the geographic flat map on z = 0; globe places records on a 3D sphere. */
export const VIEW = {
	force: "force",
	td: "td",
	lr: "lr",
	stress: "stress",
	radial: "radial",
	tree: "tree",
	treeLr: "tree-lr",
	box: "box",
	gantt: "gantt",
	calendar: "calendar",
	sequence: "sequence",
	spine: "spine",
	map: "map",
	globe: "globe",
} as const;
/** The views in the order a reader is offered them. */
export const VIEW_TYPES = [
	VIEW.force,
	VIEW.td,
	VIEW.lr,
	VIEW.tree,
	VIEW.treeLr,
	VIEW.radial,
	VIEW.stress,
	VIEW.box,
	VIEW.spine,
	VIEW.gantt,
	VIEW.calendar,
	VIEW.sequence,
	VIEW.map,
	VIEW.globe,
] as const;
export type ViewType = (typeof VIEW_TYPES)[number];

/** The x of the one plane a lane view draws on. */
export const LANE_PLANE_X = 0;

/** How a graph is drawn, each by what a reader reads of it: the force diagrams, which place records by their links, and those that place them by time, by who acts, or by place. */
export const DIAGRAM = { force: "force", gantt: "gantt", calendar: "calendar", sequence: "sequence", map: "flat map", globe: "globe" } as const;
/** The types of force diagram, each by what a reader reads of it. */
export const FORCE_TYPE = { free: "free, in 3D", layered: "layered", tree: "tree", radial: "radial", stress: "stress", box: "packed", spine: "spine" } as const;
/** The directions a diagram reads in, from what came first, each by what a reader reads of it. */
export const DIRECTION = { down: "top-down", right: "left-right" } as const;

/** What each view is: its diagram, and the type and the direction of a diagram that has several. */
export type TViewForm = { readonly diagram: keyof typeof DIAGRAM; readonly type?: keyof typeof FORCE_TYPE; readonly direction?: keyof typeof DIRECTION };
export const VIEW_FORMS: Record<ViewType, TViewForm> = {
	force: { diagram: "force", type: "free" },
	td: { diagram: "force", type: "layered", direction: "down" },
	lr: { diagram: "force", type: "layered", direction: "right" },
	tree: { diagram: "force", type: "tree", direction: "down" },
	"tree-lr": { diagram: "force", type: "tree", direction: "right" },
	radial: { diagram: "force", type: "radial" },
	stress: { diagram: "force", type: "stress" },
	box: { diagram: "force", type: "box" },
	spine: { diagram: "force", type: "spine" },
	gantt: { diagram: "gantt" },
	calendar: { diagram: "calendar" },
	sequence: { diagram: "sequence" },
	map: { diagram: "map" },
	globe: { diagram: "globe" },
};

/** What each part of a view's form reads as, by the part, in the order a reader chooses them. */
export const FORM_LABELS = { diagram: DIAGRAM, type: FORCE_TYPE, direction: DIRECTION } as const satisfies Record<keyof TViewForm, Readonly<Record<string, string>>>;
/** The control of each part of a view's form: its label and the name of its page target. */
export const FORM_CONTROLS = {
	diagram: { label: "view", target: "polymorphic-view-type" },
	type: { label: "type", target: "polymorphic-force-type" },
	direction: { label: "direction", target: "polymorphic-direction" },
} as const satisfies Record<keyof TViewForm, { label: string; target: string }>;
export const FORM_PARTS = Object.keys(FORM_LABELS) as (keyof TViewForm)[];

/** Returns the choices of `part` that `views` offer beside the view `shown`, each by its name, with the view that choosing it shows: the shown view for its own choice, or else the first
 *  that reads in the shown direction, or else the first. Empty where the view has no such part. */
export function formChoices(part: keyof TViewForm, shown: ViewType, views: readonly ViewType[]): ReadonlyMap<string, ViewType> {
	const form = VIEW_FORMS[shown];
	if (form[part] === undefined) return new Map();
	const before = FORM_PARTS.slice(0, FORM_PARTS.indexOf(part));
	const among = views.filter((view) => before.every((earlier) => VIEW_FORMS[view][earlier] === form[earlier]));
	const chosen = (views: readonly ViewType[]): ViewType =>
		views.find((view) => view === shown) ?? views.find((view) => VIEW_FORMS[view].direction === form.direction) ?? (views[0] as ViewType);
	const names = new Set(among.flatMap((view) => VIEW_FORMS[view][part] ?? []));
	return new Map([...names].map((name) => [name, chosen(among.filter((view) => VIEW_FORMS[view][part] === name))]));
}

/** What a reader reads of each view, by its parts after the diagram, or the diagram where it has no other. */
export const VIEW_LABELS = Object.fromEntries(
	VIEW_TYPES.map((view) => {
		const { diagram, type, direction } = VIEW_FORMS[view];
		return [view, type === undefined ? DIAGRAM[diagram] : [FORCE_TYPE[type], ...(direction === undefined ? [] : [DIRECTION[direction]])].join(", ")];
	}),
) as Record<ViewType, string>;

/** The camera aim a view queues once its layout settles: front is the force-family default; gantt and sequence frame the lane plane:
 *  gantt looks down +x with time horizontal, the aim the calendar view queues too, and sequence rolls 90° so participants read across
 *  and time down. */
export const REFRAME = { front: "front", gantt: "gantt", sequence: "sequence" } as const;
export type ReframeMode = (typeof REFRAME)[keyof typeof REFRAME];

/** Every framing move the camera executes: the view aims (REFRAME) plus the two that are not view entries: `fit`
 *  re-frames the bounds keeping the user's orbit (the force family's fit), `side` faces the depth axis (the head's z
 *  rotate). One vocabulary, one camera dispatcher. */
export const FRAME = { ...REFRAME, fit: "fit", side: "side" } as const;
export type FrameMove = (typeof FRAME)[keyof typeof FRAME];

/** How an accessible reading states a node the reader dropped, one a focus or a preview dims, and one that stands for a record the store doesn't hold. */
export const READ_STATE = {
	pinned: "pinned",
	dimmed: "dimmed",
	joinedAtEdge: "linked to records shown at the edge",
	atEdge: "shown at the edge",
	reference: "not held",
	/** A node that the graph draws and the camera doesn't show. */
	outsideViewport: "outside the viewport",
	/** A record that a map or a globe can't place. Its coordinates aren't stated, or this reader can't read them, and the text is the same for both, so it doesn't reveal that a place is confidential. */
	noCoordinates: "no coordinates",
	nowhere: "leads nowhere",
} as const;
/** How an accessible reading states that the picture is drawn in monochrome. */
export const DRAWN_IN_MONOCHROME = "drawn in monochrome";
