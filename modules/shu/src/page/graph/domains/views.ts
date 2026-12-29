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
	box: "box",
	gantt: "gantt",
	calendar: "calendar",
	sequence: "sequence",
	spine: "spine",
	map: "map",
	globe: "globe",
} as const;
export const VIEW_TYPES = [
	VIEW.force,
	VIEW.td,
	VIEW.lr,
	VIEW.stress,
	VIEW.radial,
	VIEW.tree,
	VIEW.box,
	VIEW.gantt,
	VIEW.calendar,
	VIEW.sequence,
	VIEW.spine,
	VIEW.map,
	VIEW.globe,
] as const;
export type ViewType = (typeof VIEW_TYPES)[number];

/** The x of the one plane a lane view draws on. */
export const LANE_PLANE_X = 0;

/** Display label per view type: the view control renders the whole catalog from this, so every view type is always offered. */
export const VIEW_LABELS: Record<ViewType, string> = {
	force: "force 3D",
	td: "top-down",
	lr: "left-right",
	stress: "stress",
	radial: "radial",
	tree: "tree",
	box: "packed",
	gantt: VIEW.gantt,
	calendar: VIEW.calendar,
	sequence: VIEW.sequence,
	spine: VIEW.spine,
	map: "flat map",
	globe: "globe",
};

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
	outOfPicture: "out of the picture",
	nowhere: "leads nowhere",
} as const;
/** How an accessible reading states that the picture is drawn in monochrome. */
export const DRAWN_IN_MONOCHROME = "drawn in monochrome";
