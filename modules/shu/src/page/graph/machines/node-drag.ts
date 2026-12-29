// The node-drag state machine, lifted out of the polymorphic view component so its geometry + pin behaviour is unit-tested with
// stubs, without a GPU, a raycaster or a rendered scene. A press that stays put is a click; one that crosses the threshold pins
// the layout and drags the picked node together with its associated nodes (e.g. its connected component) rigidly; release leaves
// every moved node pinned while freeing the rest.
import { isPlaced, type XYZ } from "../domains/graph-types.js";
import type { FGNode } from "../domains/graph-types.js";
import { DRAG_THRESHOLD_PX } from "../../../domains/elements.js";

/** The interfaces the drag needs from its host: the pick + projection (THREE-backed in the component, stubbed in tests), the
 *  node set, the engine hold/freeze, the camera-controls toggle, optional associated-node resolver, and the gantt reschedule hooks. */
export type NodeDragDeps = {
	pick: (e: PointerEvent) => FGNode | undefined; // press-time pick against the resting footprint
	makePlane: (node: FGNode) => unknown; // the camera-facing plane through the node, fixed at press time
	planeHit: (e: PointerEvent, plane: unknown) => XYZ | null; // where the pointer ray crosses that plane
	nodes: () => Iterable<FGNode>;
	associated?: (node: FGNode, e: PointerEvent) => Iterable<FGNode>; // extra nodes dragged rigidly alongside the picked node
	onDragMoved?: (movedIds: ReadonlySet<string>, dx: number, dy: number) => void; // called on each move delta for route/enclosure sync
	hold: () => void; // engine: apply the pins each tick, keep links tracking
	freeze: () => void; // engine: rest
	setControlsEnabled: (on: boolean) => void; // camera controls off during a press so it never pans
	dragReschedules: () => boolean; // gantt: z IS time, so a drag slides the bar along z instead of pinning x/y
	updateGhost: (node: FGNode) => void; // gantt: drag outline + the new date-time
	clearGhost: () => void;
	commit: (node: FGNode) => void; // gantt: rewrite the dragged bar's scheduled time
	selectedId: () => string | null; // the selected node stays pinned while selected
	dropDataPin: (id: string) => void; // each dragged node becomes a PERSISTENT pin, out of the transient data-feed set
};

type TMember = { node: FGNode; dx: number; dy: number };

export class NodeDrag {
	private pendingState?: { node: FGNode; plane: unknown; off: XYZ; downX: number; downY: number };
	private activeState?: { node: FGNode; plane: unknown; off: XYZ; members: TMember[]; memberIds: Set<string>; lastPos: { x: number; y: number } };
	constructor(private readonly d: NodeDragDeps) {}

	/** The press crossed the threshold: the layout is held and a node (with its associated set) follows the pointer. */
	get dragging(): boolean {
		return !!this.activeState;
	}
	/** The id of the node currently being dragged, or null, for the host's inspect/paint. */
	get draggedId(): string | null {
		return this.activeState === undefined ? null : this.activeState.node.id;
	}
	/** The id of a captured-but-not-yet-dragging press, or null. */
	get pendingId(): string | null {
		return this.pendingState === undefined ? null : this.pendingState.node.id;
	}

	down(e: PointerEvent): void {
		const node = this.d.pick(e);
		if (!node || !isPlaced(node)) return; // a node the layout hasn't placed isn't drawn, so it isn't dragged
		// In a view whose drag reschedules, the bars cover most of the plane, so a press on a bar the reader hasn't opened pans the
		// camera, as one on the empty plane does; the bar the reader opened, whose record its column reads, drags.
		if (this.d.dragReschedules() && node.id !== this.d.selectedId()) return;
		const plane = this.d.makePlane(node);
		const hit = this.d.planeHit(e, plane);
		if (!hit) return;
		// Disable controls now, but do NOT pin/hold yet: a press that stays put is a CLICK (it opens the node's column).
		// The drag begins only once the pointer crosses the threshold (see move), so a click never reheats the layout.
		this.d.setControlsEnabled(false);
		this.pendingState = { node, plane, off: { x: node.x - hit.x, y: node.y - hit.y, z: node.z - hit.z }, downX: e.clientX, downY: e.clientY };
	}

	move(e: PointerEvent): void {
		if (!this.activeState) {
			const p = this.pendingState;
			if (!p || Math.hypot(e.clientX - p.downX, e.clientY - p.downY) <= DRAG_THRESHOLD_PX) return; // still a potential click
			const root = p.node;
			const rootX = root.x ?? 0;
			const rootY = root.y ?? 0;
			const memberIds = new Set<string>([root.id]);
			const members: TMember[] = [{ node: root, dx: 0, dy: 0 }];
			if (!this.d.dragReschedules() && this.d.associated !== undefined) {
				for (const other of this.d.associated(root, e)) {
					if (memberIds.has(other.id) || !isPlaced(other)) continue;
					memberIds.add(other.id);
					members.push({ node: other, dx: other.x - rootX, dy: other.y - rootY });
				}
			}
			// Threshold crossed → promote to a real drag: NOW pin every node and hold the engine so non-dragged nodes don't move.
			for (const n of this.d.nodes()) {
				n.fx = n.x;
				n.fy = n.y;
			}
			this.d.hold();
			this.activeState = { node: root, plane: p.plane, off: p.off, members, memberIds, lastPos: { x: rootX, y: rootY } };
			this.pendingState = undefined;
		}
		const hit = this.d.planeHit(e, this.activeState.plane);
		if (!hit) return;
		const n = this.activeState.node;
		if (this.d.dragReschedules()) {
			n.z = hit.z + this.activeState.off.z; // gantt: z IS time, set z directly so the bar follows live (the 2D simulation leaves z alone)
			this.d.updateGhost(n);
		} else {
			const nx = hit.x + this.activeState.off.x;
			const ny = hit.y + this.activeState.off.y; // z stays put: it is the recorded-time depth, not a position the user moves
			const stepDx = nx - this.activeState.lastPos.x;
			const stepDy = ny - this.activeState.lastPos.y;
			this.activeState.lastPos = { x: nx, y: ny };
			for (const m of this.activeState.members) {
				m.node.fx = nx + m.dx;
				m.node.fy = ny + m.dy;
			}
			this.d.onDragMoved?.(this.activeState.memberIds, stepDx, stepDy);
		}
	}

	up(): void {
		const wasClick = !this.activeState && !!this.pendingState; // a press that never crossed the threshold
		this.pendingState = undefined;
		if (wasClick) {
			this.d.setControlsEnabled(true); // re-enable the camera controls; the canvas click listener opens the node's column
			return;
		}
		if (!this.activeState) return;
		const { node: dragged, members } = this.activeState;
		const kept = new Set(members.map((m) => m.node));
		for (const n of this.d.nodes()) {
			if (kept.has(n) || n.id === this.d.selectedId()) continue; // moved pins persist; the selected node stays pinned while selected
			n.fx = undefined;
			n.fy = undefined;
		}
		for (const m of members) this.d.dropDataPin(m.node.id); // every moved node is now a persistent pin
		this.d.freeze();
		this.d.setControlsEnabled(true);
		this.activeState = undefined;
		this.d.clearGhost();
		this.d.commit(dragged); // gantt: a dragged bar's new z rewrites its scheduled time
	}
}
