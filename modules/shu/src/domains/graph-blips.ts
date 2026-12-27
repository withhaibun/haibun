/**
 * Declares the blips a graph scene records, once for both sides of the bridge, as view-blips.ts declares the view's.
 *
 * A scene draws frames. The page can't observe the renderer's time for a frame, because another process does the work.
 * The main thread measures half a millisecond for a frame that takes a software rasterizer sixteen. The scene measures
 * the renderer's time with a fence and records it as `GRAPH_FRAME_BLIP`. It records the regulation that measurement
 * determines as `GRAPH_REGULATION_BLIP`. Actuality's record then shows a page resting its decorative motion, with the
 * frame time that determined the rest.
 */
import * as z from "zod";
import { declareBlips, type TBlipDeclaration } from "@haibun/core/lib/domains/blips.js";
import { viewAttributes } from "./blips.js";

/** The signals the scene's regulator of decorative motion raises: a frame over the limit, or back within it. */
export const REGULATION_KINDS = ["decorativeOverLimit", "decorativeWithinLimit"] as const;

/** A scene measured one drawn frame. `value` is the renderer's time to complete the frame in milliseconds. A fence
 *  placed after the draw provides that time. The attributes state how much the frame drew, so a reader can compare a
 *  time with a size. */
export const GRAPH_FRAME_BLIP = "haibun.shu.graph.frame";

/** A scene regulated its own decorative motion. `signal` states whether the breath rested (over its limit) or resumed
 *  (within its limit). `value` is the median frame time compared with the limit. `share` is the breath's share of wall
 *  time. */
export const GRAPH_REGULATION_BLIP = "haibun.shu.graph.regulation";

/** Lists the discrete changes that wake a scene: the visible model changed, the camera moved, the arrangement changed,
 *  the container or canvas resized, the theme changed, the active node's breath, a focus to apply, the pointer moved
 *  over the canvas, a label's text was laid out, or particles travel a new link. */
const WAKE_CAUSES = ["data", "camera", "arrange", "resize", "theme", "breath", "focus", "pointer", "label", "particles", "offscreen"] as const;
export type TWakeCause = (typeof WAKE_CAUSES)[number];

/** Lists the reasons a scene draws. `rest` means the scene doesn't draw. A motion in progress is a drag, a tween, the
 *  engine settling or a magnify easing. A discrete change draws within its grace and takes the name of its wake cause.
 *  The list is bounded, so it serves as a dimension. */
const DRAWING_REASONS = ["rest", "drag", "tween", "settle", "magnify", ...WAKE_CAUSES] as const;
export type TDrawingReason = (typeof DRAWING_REASONS)[number];

/** A scene's reason to draw changed. `reason` is the reason the scene draws from this point. `was` is the previous
 *  reason. `value` is how long the scene drew for the previous reason, over `frames` of its frames. `wakes` counts the
 *  changes that woke the scene in that time. A page's drawing time divides by reason, so a reader reads the reason that
 *  kept a scene drawing instead of guessing it. One long motion reads separately from many short changes. */
export const GRAPH_DRAWING_BLIP = "haibun.shu.graph.drawing";

/** Lists what moves the camera without a gesture: the fit that holds through the first load, a framing queued for the next settle, the
 *  fit control, a head-on aim, a search framing its found records or restoring the framing before it, and following the active node. */
export const FRAMING_CAUSES = ["load", "queued", "fit", "rotate", "search", "follow"] as const;
export type TFramingCause = (typeof FRAMING_CAUSES)[number];

/** A scene moved its camera without a reader's gesture. `cause` states what moved it, and `readerControlled` states whether a reader had
 *  taken the camera by a pan, a zoom, an orbit or a node open before the move, so a move that undid a reader's zoom reads as one. */
export const GRAPH_FRAMING_BLIP = "haibun.shu.graph.framing";

/** An embedded scene expanded to the whole window, or returned to its host. `value` is the farthest, in pixels, that a node draws from where it drew
 *  before, `expanded` states which of the two it was, and `nodes` counts the nodes measured. A scene the reader fitted while it was expanded is
 *  fitted again as it returns, which `refitted` states, so its nodes move. */
export const GRAPH_EXPANSION_BLIP = "haibun.shu.graph.expansion";

/** A view switch, or a change of a flat map's projection, settled with a held record anchored on screen. `value` is the distance in pixels between the record's screen pixel before the switch
 *  and after the camera anchored it in the target view `to`. */
export const GRAPH_MORPH_BLIP = "haibun.shu.graph.morph";

const GRAPH_BLIPS: TBlipDeclaration[] = [
	{
		name: GRAPH_MORPH_BLIP,
		instrument: "span-event",
		description:
			"A view switch settled with a held record anchored on screen. `value` is how many pixels `node` moved between the previous view and `to`, or as a flat map changed to `projection`, the one that the view's flat map is drawn in. `apart` is the most that the records and the world beneath them were apart on the way, as a share of it.",
		unit: "px",
		attributes: viewAttributes.extend({ node: z.string(), to: z.string(), projection: z.string(), apart: z.number() }),
		dimensions: ["view", "to"],
		origin: true,
	},
	{
		name: GRAPH_EXPANSION_BLIP,
		instrument: "span-event",
		description:
			"An embedded graph scene expanded to the whole window, or returned to the view that holds it. `value` is the farthest that a node draws from where it drew before, over `nodes` nodes. `expanded` states whether the scene expanded or returned. `refitted` states that the scene was fitted again as it returned, since its reader had fitted it while it was expanded.",
		unit: "px",
		attributes: viewAttributes.extend({ expanded: z.boolean(), refitted: z.boolean(), nodes: z.number() }),
		dimensions: ["view", "expanded"],
		origin: true,
	},
	{
		name: GRAPH_FRAMING_BLIP,
		instrument: "span-event",
		description:
			"A graph scene moved its camera without a reader's gesture. `cause` states what moved it: the fit that holds through the first load, a framing queued for the next settle, the fit control, a head-on aim, a search, or following the active node. `readerControlled` states whether a reader had taken the camera before the move.",
		attributes: viewAttributes.extend({ cause: z.enum(FRAMING_CAUSES), readerControlled: z.boolean() }),
		dimensions: ["view", "cause"],
		origin: true,
	},
	{
		name: GRAPH_DRAWING_BLIP,
		instrument: "span-event",
		description:
			"A graph scene's reason to draw changed. `reason` is the reason the scene draws from this point, or rest where it doesn't have a reason to draw. `was` is the previous reason. `value` is how long the scene drew for the previous reason, over `frames` frames. `wakes` counts the changes that woke the scene in that time. A scene that never rests draws every frame, and this blip names the reason that kept it drawing.",
		unit: "ms",
		attributes: viewAttributes.extend({ reason: z.enum(DRAWING_REASONS), was: z.enum(DRAWING_REASONS), frames: z.number(), wakes: z.number() }),
		// `was` is the reason `value` measures, so a total by dimension is the drawing time of each reason.
		dimensions: ["view", "was"],
		origin: true,
	},
	{
		name: GRAPH_FRAME_BLIP,
		instrument: "histogram",
		description:
			"A graph scene measured the renderer's time for one drawn frame. The time runs from the draw to the signal of the fence placed after it. A software rasterizer reads as tens of milliseconds, and a GPU reads as one or two.",
		unit: "ms",
		attributes: viewAttributes.extend({ drawCalls: z.number(), nodes: z.number() }),
		dimensions: ["view"],
		origin: true,
	},
	{
		name: GRAPH_REGULATION_BLIP,
		instrument: "span-event",
		description:
			"A graph scene regulated its own decorative motion by the measured frame time. The active node's breath rested because it was over its share of wall time, or breathed again because it was within that share.",
		unit: "ms",
		attributes: viewAttributes.extend({ signal: z.enum(REGULATION_KINDS), share: z.number() }),
		dimensions: ["view", "signal"],
		origin: true,
	},
];

// This module declares its own vocabulary, as view-blips.ts does. The actuality side imports this module, so the
// declarations are in place before any batch arrives.
declareBlips(...GRAPH_BLIPS);
