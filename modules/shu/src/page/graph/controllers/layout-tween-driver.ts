/**
 * Drives the ghost tween of a layout change: it begins the tween from the positions captured before the change, advances it each
 * frame, and at its end rests the nodes, freezes the engine and reports that the layout rests.
 */
import type { TClock } from "../../ports.js";
import type { FGNode, XYZ } from "../domains/graph-types.js";
import type { LayoutTween, TTurnPath } from "../machines/layout-tween.js";
import type { ISceneMode, TGraphEngine } from "../ports.js";

/** What the driver reads of the scene and calls on it, each at the call. */
export type TLayoutTweenDriverDeps = {
	tween: LayoutTween;
	engine: TGraphEngine;
	clock: TClock;
	reducedMotion: () => boolean;
	nodeOf: (id: string) => FGNode | undefined;
	nodes: () => Iterable<FGNode>;
	mode: () => Pick<ISceneMode, "placesByRecord">;
	/** The node the reader chose, whose place the tween holds. */
	selectedId: () => string | null;
	/** The path along which a globe that turns takes the records on it. */
	turning: () => TTurnPath | undefined;
	/** Whether the reader dropped the node where it is. */
	userPinned: (id: string) => boolean;
	/** Whether a node is hovered or selected, which a focus pass is to follow once the layout rests. */
	focused: () => boolean;
	requestFocusAtRest: () => void;
	/** The layout rests at its targets. */
	settled: () => void;
	updateEnclosures: () => void;
};

export class LayoutTweenDriver {
	constructor(private readonly deps: TLayoutTweenDriverDeps) {}

	get running(): boolean {
		return this.deps.tween.running;
	}

	/** Rewind every node to where it was and glide its pin to where the solved layout places it, keeping the engine ticking
	 *  so it applies the pins and redraws links and chips; pinned nodes ignore the forces, so only the eased motion shows.
	 *  The tween translates the layout so the chosen node holds its place, except in a mode that places each node by its record, as a
	 *  lane view does at its lane and time, where a translated layout would draw every node away from its place. */
	begin(from: Map<string, XYZ>, nodes: FGNode[]): void {
		const { tween, engine, clock, mode, selectedId, turning, focused, requestFocusAtRest } = this.deps;
		tween.begin(clock.now(), from, nodes, mode().placesByRecord ? null : selectedId(), turning());
		engine.hold();
		if (focused()) requestFocusAtRest();
	}

	/** Advance the tween one frame. At its end each node rests at its target, its pin released unless the reader dropped it
	 *  there or chose it, since a placement by hand is a decision and the reader's reference point mustn't drift. */
	update(): void {
		const { tween, engine, clock, reducedMotion, nodeOf, nodes, selectedId, userPinned, settled, updateEnclosures } = this.deps;
		if (!tween.running || !tween.step(clock.now(), nodeOf, reducedMotion())) return;
		tween.finish(nodes(), (id) => id === selectedId() || userPinned(id));
		engine.freeze(); // targets are an equilibrium; stop ticking so the graph rests
		settled(); // the queued view-type re-aim and the gantt ruler's redraw, now the layout rests at its targets
		clock.frame(updateEnclosures);
	}
}
