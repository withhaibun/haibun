/**
 * The settings of the graph library's instance: how it draws and paces the scene's nodes and edges, where the scene supplies what a
 * setting reads. The scene lays out the nodes before the feed, so the library's own forces and node events aren't used.
 */
import type { FGLink } from "../domains/graph-types.js";
import type { FGInstance } from "../adapters/force-graph.js";

const PARTICLE_WIDTH = 1.8;
/** The cooldown ticks the library runs after a feed. */
const COOLDOWN_TICKS = 120;

/** What the library's settings read of the scene, each read at the call. */
export type TLibraryGraphDeps = {
	/** An edge's width, which its object is built with; a change of it builds each edge's object again. */
	linkWidth: (l: FGLink) => number;
	particleColor: () => string;
	/** Whether the picture draws the edge `l` as a line, which an edge a group's box draws isn't. */
	linkDrawn: (l: FGLink) => boolean;
	/** Builds the object of an edge: its line, its arrowhead and its label. */
	edgeObject: (l: FGLink) => unknown;
	/** Draws the edge `l` between its source's position `start` and its target's `end`. */
	placeEdge: (l: FGLink, ends: { start: { x: number; y: number; z: number }; end: { x: number; y: number; z: number } }) => void;
	/** The library's engine came to rest. */
	engineStopped: () => void;
	/** The pointer is over the edge `l`, or left the edge for none. */
	linkHovered: (l: FGLink | null) => void;
	linkChosen: (l: FGLink) => void;
};

/** Sets the library instance `g` up to draw the scene's nodes and edges. */
export function configureLibraryGraph(g: FGInstance, deps: TLibraryGraphDeps): void {
	g.nodeLabel((n) => n.name)
		.linkWidth(deps.linkWidth)
		.linkVisibility(deps.linkDrawn)
		.linkDirectionalParticleWidth(PARTICLE_WIDTH)
		.linkDirectionalParticleColor(deps.particleColor)
		// The scene's edge object replaces the library's line and arrowhead, so a line can end at a mark's edge rather than its centre.
		// The library writes its own line after this call unless the object replaces it and the call returns true.
		.linkThreeObjectExtend(false)
		.linkThreeObject(deps.edgeObject)
		.linkPositionUpdate((obj, ends, link) => {
			// The library sets a link object's renderOrder to 10, and three.js uses a group's renderOrder as its children's groupOrder, the primary sort key,
			// so edges would paint over the marks whatever their own orders state. Zeroing it lets the secondary renderOrder layer line (0), edge label (15) and mark (20).
			const edge = obj as { renderOrder: number };
			edge.renderOrder = 0;
			deps.placeEdge(link, ends);
			return true;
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
