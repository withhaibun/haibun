/**
 * Repaints the graph scene: it coalesces data changes and layout changes into a trailing timer, builds the nodes and links
 * of the visible model, places them and gives them to the renderer. A model or inputs that the last repaint saw again aren't fed,
 * since a feed reheats the layout. A change of the layout leaves the picture as it is until every node has its place, and draws the change from then on.
 */
import type { TClock } from "../../ports.js";
import type { FGLink, FGNode, XYZ } from "../domains/graph-types.js";
import type { TWakeCause } from "../../../domains/graph-blips.js";

/** How long a data change waits for the next, so a stream of them collapses into one repaint. */
const DATA_DEBOUNCE_MS = 500;
/** How long a layout change waits for the next, so a burst of toggles collapses into one tween. */
const LAYOUT_DEBOUNCE_MS = 450;

/** What the graph data pipeline gives for one repaint. */
export type TGraphFeed = { nodes: FGNode[]; links: FGLink[]; freshLinks: FGLink[] };

/** What the repaint reads of the scene and calls on it, each at the call. */
export type TRepaintDeps = {
	clock: TClock;
	reducedMotion: () => boolean;
	busy: (changing: boolean) => void;
	/** Whether the scene can draw data yet. */
	canFeed: () => boolean;
	/** Whether the code of the chosen view is on its way. Nothing is laid out until then, since the layout of a view follows from its code; what ends the wait schedules the layout. */
	awaitsView: () => boolean;
	/** Whether a tween or a drag owns the layout. */
	layoutHeld: () => boolean;
	/** The fingerprint of the scene's inputs. */
	inputHash: () => number;
	/** Whether a node's shape changed without its identity. */
	rebuildPending: () => boolean;
	/** Re-runs the shape factory for every node, and clears the pending rebuild. */
	rebuildNodes: () => void;
	/** Drops the visible model, so the next read builds it again. */
	invalidateModel: () => void;
	/** Whether the scene holds no node and no quad to lay out. */
	empty: () => boolean;
	/** The nodes drawn before this feed. */
	nodes: () => FGNode[];
	toGraphData: (rearrange: boolean) => TGraphFeed;
	hashModel: (nodes: FGNode[], links: FGLink[]) => number;
	/** Where each node is, before the feed rebuilds the maps. */
	capturePositions: () => Map<string, XYZ>;
	/** Clears the positions and link objects of the layout the change replaces. */
	resetForLayout: () => void;
	/** Releases a drag-pin before the solve. */
	releasePins: () => void;
	/** Refreshes the group anchors of the nodes before the feed. */
	groupAnchors: (nodes: FGNode[]) => void;
	/** Pins the nodes already placed across a data feed; the pins release at the next engine stop. */
	pinPlaced: (existing: ReadonlySet<string>, nodes: FGNode[]) => void;
	/** Computes the nodes' places from where they are, and returns what takes them there. With `stands`, a node that has a place there stays at it until then. */
	place: (nodes: FGNode[], links: FGLink[], damped: boolean, stands?: ReadonlyMap<string, XYZ>) => Promise<() => void>;
	settle: () => void;
	draw: (nodes: FGNode[], links: FGLink[]) => void;
	markDirty: (cause: TWakeCause) => void;
	/** The scene keeps the links it drew and announces the change. */
	fed: (links: FGLink[]) => void;
	/** What follows a data feed: the selection, the fresh links' welcome, the focus and the embed scope. */
	afterFeed: (freshLinks: FGLink[]) => void;
	/** The picture leaves the view before the change, and draws the chosen one from now on. */
	begins: () => void;
	beginTween: (from: Map<string, XYZ>, nodes: FGNode[]) => void;
	/** States that a layout failed, and what lays the graph out again, or that the last one didn't. */
	laidOut: (failed?: TFailedWork) => void;
};

/** Work of the scene that failed: why, and what does it again. */
export type TFailedWork = { cause: unknown; again: () => void };

export class RepaintController {
	#dataTimer?: () => void;
	/** Whether data that the queued repaint draws is of a type that the graph shows. */
	#dataShown = false;
	#layoutTimer?: () => void;
	#arranging = false;
	#modelHash?: number;
	#inputHash?: number;
	/** Whether the nodes are being placed. The scene repaints for a later change once they are. */
	#placing = false;

	constructor(private readonly deps: TRepaintDeps) {}

	/** Whether a repaint or a relayout is scheduled, or places its nodes. A repaint for data that the graph doesn't show leaves the picture as it is, so nothing waits for it: actuality's own records
	 *  arrive for as long as it runs. */
	get pending(): boolean {
		return this.#placing || this.#dataShown || this.#layoutTimer !== undefined;
	}

	/** Whether a layout change is chosen and not drawn yet, so the picture is still the one before it. A change whose placement failed stays so until the graph is laid out again. */
	get arranging(): boolean {
		return this.#arranging;
	}

	/** The hash of the model the last repaint fed. */
	get modelHash(): number | undefined {
		return this.#modelHash;
	}

	/** New or removed streamed nodes: a short trailing coalesce so the newcomer shows promptly, with positions preserved. The
	 *  schedule itself doesn't draw: the repaint draws when the visible model changed. `shown` states whether the graph shows any of the data. */
	scheduleData(shown = true): void {
		if (shown && !this.#dataShown) this.deps.busy(true);
		this.#dataShown ||= shown;
		this.#dataTimer ??= this.deps.clock.after(DATA_DEBOUNCE_MS, () => this.flush());
	}

	/** A layout change (flatten, dag, group, type filter): a longer trailing coalesce so a burst of toggles collapses into one tween. */
	scheduleLayout(): void {
		this.#arranging = true;
		this.deps.markDirty("arrange");
		this.#layoutTimer?.();
		this.#layoutTimer = this.deps.clock.after(LAYOUT_DEBOUNCE_MS, () => {
			this.#layoutTimer = undefined;
			this.repaintLayout();
		});
	}

	/** Cancels the queued data repaint and repaints now. */
	flush(): void {
		this.#dataTimer?.();
		this.#dataTimer = undefined;
		const shown = this.#dataShown;
		this.#dataShown = false;
		this.repaint(shown);
	}

	repaint(shown = true): void {
		const d = this.deps;
		// The scene boots asynchronously; a model set before it can draw data retries here until it can.
		// A tween or an active drag owns the layout, so a merge waits: it would re-place under the drag and overwrite the dragged bar's z.
		if (!d.canFeed() || d.layoutHeld() || this.#placing) return this.scheduleData(shown);
		if (d.awaitsView()) return;
		// A layout change draws the data as it is by then.
		if (this.#arranging) return this.#layoutTimer === undefined ? this.repaintLayout() : undefined;
		// A batch that leaves the scene's inputs as they were doesn't build a model; a pending shape rebuild still feeds.
		const inputHash = d.inputHash();
		if (inputHash === this.#inputHash && !d.rebuildPending()) return;
		this.#inputHash = inputHash;
		d.invalidateModel(); // a fresh repaint: rebuild the model and its sequence nodes once, so the modes' layouts are computed again
		const firstFeed = this.#modelHash === undefined; // the from-scratch layout is springy; later feeds are incremental clumps, damped
		const existing = new Set(d.nodes().map((n) => n.id)); // before toGraphData rebuilds the map
		const { nodes, links, freshLinks } = d.toGraphData(false);
		// Feeding graphData reheats the layout, so a model the changed inputs left as it was isn't fed, such as a property that
		// the chips leave unshown. In gantt the time z is part of the model, so a reschedule repaints.
		const hash = d.hashModel(nodes, links);
		if (hash === this.#modelHash && !d.rebuildPending()) return;
		this.#modelHash = hash;
		d.markDirty("data"); // the visible model changed: draw it
		d.fed(links);
		d.groupAnchors(nodes); // before the feed reheats the engine, so the cohesion force targets the current group set
		// Hold the placed nodes across the feed, since the library reheats on graphData and would visibly move them. Only the new
		// nodes settle in; these pins release at the next engine stop.
		d.pinPlaced(existing, nodes);
		// Place before the feed: the placed nodes are pinned, so only newcomers move, from their seeds, damped. The first feed
		// places from scratch and rests at equilibrium, so a later focus pass moves an at-rest layout by zero.
		void this.#place(
			nodes,
			links,
			!firstFeed && !d.reducedMotion(),
			(settle) => {
				settle();
				d.markDirty("data");
				d.settle();
				if (d.rebuildPending()) d.rebuildNodes();
				d.draw(nodes, links);
				d.afterFeed(freshLinks);
			},
			() => this.repaint(),
		);
	}

	/** Places the nodes, and then draws them by `draw`, which is given what takes them to their places. The nodes of `stands`, those a layout change moves, stay where they are until then, and one that a
	 *  later change overtook isn't drawn. A layout that fails leaves the graph as it was drawn, and the next repaint, or `again`, which the refusal offers, feeds it whole. */
	async #place(nodes: FGNode[], links: FGLink[], damped: boolean, draw: (settle: () => void) => void, again: () => void, stands?: ReadonlyMap<string, XYZ>): Promise<void> {
		this.#placing = true;
		let settle: () => void;
		try {
			settle = await this.deps.place(nodes, links, damped, stands);
		} catch (cause) {
			[this.#inputHash, this.#modelHash] = [undefined, undefined];
			return this.deps.laidOut({ cause, again });
		} finally {
			this.#placing = false;
		}
		this.deps.laidOut();
		if (stands === undefined || (this.#layoutTimer === undefined && !this.deps.awaitsView())) draw(settle);
	}

	/** A layout change: rebuild the model, solve the final layout apart from the page, then glide every surviving node from where it is to
	 *  where it lands over one eased tween, without physics moving the nodes. A new node appears at its target. Until the places are there the picture is the one before the change, and a glide under way goes on. */
	repaintLayout(): void {
		const d = this.deps;
		if (this.#placing) return this.scheduleLayout();
		if (d.awaitsView()) return;
		this.#arranging = false;
		if (!d.canFeed()) return;
		d.resetForLayout(); // a layout change moves everything: the parked positions and the link objects are stale
		// A model without a node to lay out, such as a persisted grouping restored before any data, doesn't run an empty solve,
		// whose engine stop would consume the one-time initial warmup on which the first real feed relies.
		if (d.empty()) return d.begins();
		this.#arranging = true;
		d.invalidateModel();
		const stands = d.capturePositions(); // the old set, before toGraphData rebuilds the map
		d.releasePins(); // a drag-pin's lifetime ends at a major redraw
		// The anchors come from the current group-by before the feed, since a grouping toggle changes the keys and the pins
		// against the previous anchors would miss and leave the members to the force.
		d.groupAnchors(d.nodes());
		const { nodes, links } = d.toGraphData(true); // a deliberate re-place re-fits the depth scale to the new layout
		this.#modelHash = d.hashModel(nodes, links);
		this.#inputHash = d.inputHash();
		void this.#place(
			nodes,
			links,
			false,
			(settle) => {
				const from = new Map([...d.capturePositions()].filter(([id]) => stands.has(id))); // where a glide under way has taken them by now
				this.#arranging = false;
				d.begins(); // while each node stands where the picture draws it
				settle();
				d.fed(links);
				d.beginTween(from, nodes);
				if (d.rebuildPending()) d.rebuildNodes(); // chip and box on a view switch, or resized gantt bars
				d.draw(nodes, links);
			},
			() => this.repaintLayout(),
			stands,
		);
	}
}
