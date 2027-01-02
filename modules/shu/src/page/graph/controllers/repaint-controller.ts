/**
 * Repaints the graph scene: it coalesces data changes and layout changes into a trailing timer, builds the nodes and links
 * of the visible model, places them and gives them to the renderer. A model or inputs that the last repaint saw again aren't fed,
 * since a feed reheats the layout. A change of the layout leaves the picture as it is until every node has its place, and draws the change from then on.
 * Each step of a repaint is a task of its own, so the page answers between them. A part of a read in progress is drawn where its nodes are seeded, and
 * they are placed once the read has ended, since each placement takes as long as the graph is large.
 */
import type { TClock } from "../../ports.js";
import type { FGLink, FGNode, XYZ } from "../domains/graph-types.js";
import { isSupersededLayout } from "../domains/layout.js";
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
	/** Builds the visible model of the scene's inputs. */
	buildModel: () => void;
	/** Lets the browser answer a reader's act before what follows. */
	pause: () => Promise<void>;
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
	/** Ends the placement that is computed now, if there is one, which fails as superseded. */
	endPlacing: () => void;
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
	/** Whether a repaint is under way. The scene repaints for a later change once it ends. */
	#repainting = false;
	/** Whether data that the graph shows changed during the repaint under way, some of whose steps read it before the change. */
	#outdated = false;
	/** Whether what the scene shows is a part of a read in progress. */
	#reading = false;
	/** Whether a read that the reader waits for is under way. */
	#awaitsRead = false;
	/** The nodes drawn where they were seeded, which the first repaint after the read places. */
	readonly #seeded = new Set<string>();
	/** What waits for the part it gave to be drawn. */
	#drawn: (() => void)[] = [];

	constructor(private readonly deps: TRepaintDeps) {}

	/** Whether a read the reader waits for, a repaint or a relayout is scheduled or under way. A scheduled repaint for data that the graph doesn't show leaves the picture as it is, so nothing waits for it: actuality's own
	 *  records arrive for as long as it runs. */
	get pending(): boolean {
		return this.#awaitsRead || this.#repainting || this.#dataShown || this.#layoutTimer !== undefined;
	}

	/** Whether a layout change is chosen and not drawn yet, so the picture is still the one before it. A change whose placement failed stays so until the graph is laid out again. */
	get arranging(): boolean {
		return this.#arranging;
	}

	/** Whether a repaint welcomes each node it adds, as one that arrived while the reader looks: not the nodes of the first repaint, or of a read. */
	get welcomes(): boolean {
		return this.#modelHash !== undefined && !this.#reading && this.#seeded.size === 0;
	}

	/** Whether the scene shows nodes of a read in parts that aren't placed yet. */
	get unplaced(): boolean {
		return this.#seeded.size > 0;
	}

	/** A read that the reader waits for has started, so what the scene shows changes until `readEnded`, whatever else is drawn meanwhile. */
	awaitRead(): void {
		this.#awaitsRead = true;
		this.deps.busy(true);
	}

	/** The read that the reader waited for has ended, whether or not it returned records. */
	readEnded(): void {
		this.#awaitsRead = false;
	}

	/** Repaints for a part of a read in progress, and resolves once the part is drawn. */
	drawPart(): Promise<void> {
		this.#reading = true;
		return new Promise((resolve) => {
			this.#drawn.push(resolve);
			this.repaint();
		});
	}

	/** The read of what the scene shows has ended. */
	endRead(): void {
		this.#reading = false;
	}

	/** New or removed streamed nodes: a short trailing coalesce so the newcomer shows promptly, with positions preserved. The
	 *  schedule itself doesn't draw: the repaint draws when the visible model changed. `shown` states whether the graph shows any of the data. */
	scheduleData(shown = true): void {
		if (shown && !this.#dataShown) this.deps.busy(true);
		this.#dataShown ||= shown;
		this.#outdated ||= shown && this.#repainting;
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
		if (!d.canFeed() || d.layoutHeld() || this.#repainting) return this.scheduleData(shown);
		if (d.awaitsView()) return;
		// A layout change draws the data as it is by then.
		if (this.#arranging) return this.#layoutTimer === undefined ? this.repaintLayout() : undefined;
		this.#run(() => this.#feed());
	}

	/** Runs `repainting`. A repaint that fails is an error of the page, which leaves the graph as it was drawn and has the next repaint feed it whole. One whose data changed
	 *  between its steps has the next build the model again, whatever the inputs are by then. */
	#run(repainting: () => Promise<void>): void {
		this.#repainting = true;
		repainting()
			.catch((cause: unknown) => {
				[this.#inputHash, this.#modelHash] = [undefined, undefined];
				reportError(cause);
			})
			.finally(() => {
				if (this.#outdated) this.#inputHash = undefined;
				[this.#repainting, this.#outdated] = [false, false];
				this.#partDrawn();
			});
	}

	#partDrawn(): void {
		for (const drawn of this.#drawn.splice(0)) drawn();
	}

	async #feed(): Promise<void> {
		const d = this.deps;
		const places = !this.#reading || this.#modelHash === undefined;
		const pending = (): boolean => d.rebuildPending() || (places && this.#seeded.size > 0);
		// A batch that leaves the scene's inputs as they were doesn't build a model; a pending shape rebuild still feeds.
		const inputHash = d.inputHash();
		if (inputHash === this.#inputHash && !pending()) return;
		this.#inputHash = inputHash;
		await d.pause();
		d.buildModel(); // once for a repaint, so the modes' layouts are computed again
		await d.pause();
		const firstFeed = this.#modelHash === undefined; // the from-scratch layout is springy; later feeds are incremental clumps, damped
		const existing = new Set(d.nodes().map((n) => n.id)); // before toGraphData rebuilds the map
		const { nodes, links, freshLinks } = d.toGraphData(false);
		await d.pause();
		// Feeding graphData reheats the layout, so a model the changed inputs left as it was isn't fed, such as a property that
		// the chips leave unshown. In gantt the time z is part of the model, so a reschedule repaints.
		const hash = d.hashModel(nodes, links);
		if (hash === this.#modelHash && !pending()) return;
		d.markDirty("data"); // the visible model changed: draw it
		d.fed(links);
		await d.pause();
		d.groupAnchors(nodes); // before the feed reheats the engine, so the cohesion force targets the current group set
		if (places) {
			for (const id of this.#seeded) existing.delete(id); // where a node was seeded isn't its place
			// Hold the placed nodes across the feed, since the library reheats on graphData and would visibly move them. Only the new
			// nodes settle in; these pins release at the next engine stop.
			d.pinPlaced(existing, nodes);
			// Place before the feed: the placed nodes are pinned, so only newcomers move, from their seeds, damped. The first feed
			// places from scratch and rests at equilibrium, so a later focus pass moves an at-rest layout by zero.
			const settle = await this.#places(nodes, links, !firstFeed && !d.reducedMotion(), () => this.repaint());
			if (settle === undefined) return;
			settle();
		} else for (const { id } of nodes) if (!existing.has(id)) this.#seeded.add(id);
		this.#modelHash = hash;
		d.markDirty("data");
		d.settle();
		if (d.rebuildPending()) d.rebuildNodes();
		d.draw(nodes, links);
		d.afterFeed(freshLinks);
		await d.pause();
	}

	/** Computes the places of the nodes, and returns what takes them there. The nodes of `stands`, those a layout change moves, stay where they are until then. A layout that fails returns undefined and
	 *  leaves the graph as it was drawn, and the next repaint, or `again`, which the refusal offers, feeds it whole. */
	async #places(nodes: FGNode[], links: FGLink[], damped: boolean, again: () => void, stands?: ReadonlyMap<string, XYZ>): Promise<(() => void) | undefined> {
		let settle: () => void;
		try {
			settle = await this.deps.place(nodes, links, damped, stands);
		} catch (cause) {
			[this.#inputHash, this.#modelHash] = [undefined, undefined]; // nothing was fed, so the next repaint feeds the same inputs again
			if (!isSupersededLayout(cause)) this.deps.laidOut({ cause, again });
			return undefined;
		}
		this.#seeded.clear();
		this.deps.laidOut();
		return settle;
	}

	/** A layout change: rebuild the model, solve the final layout apart from the page, then glide every surviving node from where it is to
	 *  where it lands over one eased tween, without physics moving the nodes. A new node appears at its target. Until the places are there the picture is the one before the change, and a glide under way goes on. */
	repaintLayout(): void {
		const d = this.deps;
		if (this.#repainting) {
			d.endPlacing(); // the chosen layout places every node, so nothing waits for the one before it
			return this.scheduleLayout();
		}
		if (d.awaitsView()) return;
		this.#arranging = false;
		if (!d.canFeed()) return;
		d.resetForLayout(); // a layout change moves everything: the parked positions and the link objects are stale
		// A model without a node to lay out, such as a persisted grouping restored before any data, doesn't run an empty solve,
		// whose engine stop would consume the one-time initial warmup on which the first real feed relies.
		if (d.empty()) {
			this.#partDrawn();
			return d.begins();
		}
		this.#arranging = true;
		this.#run(() => this.#arrange());
	}

	async #arrange(): Promise<void> {
		const d = this.deps;
		d.buildModel();
		await d.pause();
		const stands = d.capturePositions(); // the old set, before toGraphData rebuilds the map
		d.releasePins(); // a drag-pin's lifetime ends at a major redraw
		// The anchors come from the current group-by before the feed, since a grouping toggle changes the keys and the pins
		// against the previous anchors would miss and leave the members to the force.
		d.groupAnchors(d.nodes());
		const { nodes, links } = d.toGraphData(true); // a deliberate re-place re-fits the depth scale to the new layout
		const placing = this.#places(nodes, links, false, () => this.repaintLayout(), stands); // in the task that arranged the nodes, so no frame draws them there before
		await d.pause();
		const [model, input] = [d.hashModel(nodes, links), d.inputHash()];
		await d.pause();
		const settle = await placing;
		if (settle === undefined) return;
		[this.#modelHash, this.#inputHash] = [model, input];
		if (this.#layoutTimer !== undefined || d.awaitsView()) return; // a later change overtook this one
		const from = new Map([...d.capturePositions()].filter(([id]) => stands.has(id))); // where a glide under way has taken them by now
		this.#arranging = false;
		d.begins(); // while each node stands where the picture draws it
		settle();
		d.fed(links);
		d.beginTween(from, nodes);
		if (d.rebuildPending()) d.rebuildNodes(); // chip and box on a view switch, or resized gantt bars
		d.draw(nodes, links);
	}
}
