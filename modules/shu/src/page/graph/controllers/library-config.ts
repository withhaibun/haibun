/**
 * The settings of the graph library's instance: how it draws and paces the scene's nodes and edges, where the scene supplies what a
 * setting reads. The scene lays out the nodes before the feed, so the library's own forces and node events aren't used.
 */
import type { Obj3D } from "../components/enclosure.js";
import type { FGLink } from "../domains/graph-types.js";
import type { FGInstance } from "../adapters/force-graph.js";

/** A persistent arrowhead on every edge states its direction (source to target) beyond a transient particle burst. It is sized to the chip scale (about 3) and placed past the link's midpoint toward the target. */
const ARROW_LENGTH = 3.5;
const ARROW_REL_POS = 0.68;
const PARTICLE_WIDTH = 1.8;
/** The cooldown ticks the library runs after a feed. */
const COOLDOWN_TICKS = 120;

/** What the library's settings read of the scene, each read at the call. */
export type TLibraryGraphDeps = {
	/** The colour and opacity of an edge as one rgba, under the focus. The arrowhead takes the same. */
	lineRgbaFor: (l: FGLink) => string;
	linkWidth: (l: FGLink) => number;
	linkCurvature: (l: FGLink) => number;
	particleColor: () => string;
	/** Builds the object of an edge's label. */
	edgeLabelObject: (l: FGLink) => unknown;
	/** The library's engine came to rest. */
	engineStopped: () => void;
	/** The pointer is over the edge `l`, or left the edge for none. */
	linkHovered: (l: FGLink | null) => void;
	linkChosen: (l: FGLink) => void;
};

/** Sets the library instance `g` up to draw the scene's nodes and edges. */
export function configureLibraryGraph(g: FGInstance, deps: TLibraryGraphDeps): void {
	g.nodeLabel((n) => n.name)
		// The library derives line opacity from the global linkOpacity times the colour's alpha and pools materials by colour, so the focus's dim and highlight are carried
		// entirely in the rgba the accessor returns. The global opacity is 1, and calling linkColor again on a change of focus re-pools without rebuilding objects or reheating the layout.
		.linkColor(deps.lineRgbaFor)
		.linkOpacity(1)
		.linkWidth(deps.linkWidth)
		.linkCurvature(deps.linkCurvature)
		.linkDirectionalParticleWidth(PARTICLE_WIDTH)
		.linkDirectionalParticleColor(deps.particleColor)
		.linkDirectionalArrowLength(ARROW_LENGTH)
		.linkDirectionalArrowRelPos(ARROW_REL_POS)
		.linkDirectionalArrowColor(deps.lineRgbaFor)
		.linkThreeObjectExtend(true)
		.linkThreeObject(deps.edgeLabelObject)
		.linkPositionUpdate((obj, { start, end }, link) => {
			const sprite = obj as Obj3D;
			// The library sets the link group's renderOrder to 10, and three.js uses a group's renderOrder as the children's groupOrder, the primary sort key,
			// so links would paint over the node chips whatever the sprites' own flags state. Zeroing it lets the secondary renderOrder layer line (0), edge label (15) and node chip (20).
			if (sprite.parent && sprite.parent.renderOrder !== 0) sprite.parent.renderOrder = 0;
			const mid = link.__curve ? link.__curve.getPoint(0.5) : { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2, z: (start.z + end.z) / 2 };
			sprite.position.set(mid.x, mid.y, mid.z);
		})
		.onEngineStop(deps.engineStopped)
		.showNavInfo(false) // its "Mouse drag: look" text describes the controls this replaced
		.numDimensions(2) // matches the scene's own 2D placement; the library's simulation doesn't have forces, so it never sets positions
		.warmupTicks(0) // the digest doesn't block the main thread synchronously, placement already ran
		.cooldownTicks(COOLDOWN_TICKS)
		// The scene picks a node on a click and a hover through its canvas listeners, the same press-time and move-time pick the drag uses, as the library's raycaster fires unreliably and doesn't sync the world matrices of custom chips.
		.onLinkHover(deps.linkHovered)
		.onLinkClick(deps.linkChosen);
}
