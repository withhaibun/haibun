/**
 * Routes the pointer of a graph scene: a click opens a node, a neighbour the ego overlay draws or clears the selection, a hover
 * focuses the node under the pointer or the neighbour the overlay's chip or spoke names, and leaving the canvas ends the hover. A
 * pointer that leaves the node for the overlay has a short grace before the overlay hides. It also records where a dropped node rests.
 */
import { dispatchSubjectEvent } from "../../controllers/subject-controller.js";
import { SCOPE, entryOf } from "../../domains/current-subject.js";
import { appAccessLevel } from "../../controllers/view-query-controller.js";
import { isPlaced, type FGLink, type FGNode, type XYZ } from "../domains/graph-types.js";
import type { TClock } from "../../ports.js";
import type { EgoOverlay } from "../components/ego-overlay.js";

/** How long the ego overlay stays after the pointer leaves the node, so the pointer can reach a chip. */
const EGO_GRACE_MS = 500;

/** What the pointer's routing reads of the scene and calls on it, each at the call. */
export type TScenePointerDeps = {
	clock: TClock;
	ego: Pick<EgoOverlay, "isVisible" | "show" | "hide" | "pickNeighbour" | "testPointer">;
	canvasRect: () => DOMRect | undefined;
	nodeMap: () => Map<string, FGNode>;
	links: () => readonly FGLink[];
	hoverId: () => string | null;
	setHoverId: (id: string | null) => void;
	selectedId: () => string | null;
	engineSettling: () => boolean;
	updateHoverInfo: (node: FGNode | null) => void;
	applyFocus: () => void;
	/** The click opens the node's column. */
	open: (node: FGNode, e: MouseEvent) => void;
	/** Optional hit test for region polygons drawn behind nodes on the flat map plane. */
	pickRegion?: (point: { x: number; y: number }, rect: DOMRect) => FGNode | undefined;
	/** The click was on empty space. */
	groundPressed: () => void;
	/** A node the reader dropped no longer follows the data pin. */
	releaseDataPin: (id: string) => void;
	/** Records where the reader left the node, for the host to persist. */
	pinByUser: (id: string, at: { x: number; y: number }) => void;
	markShown: () => void;
	emitChanged: () => void;
};

export class ScenePointer {
	#graceTimer?: () => void;

	constructor(private readonly deps: TScenePointerDeps) {}

	clearGrace(): void {
		this.#graceTimer?.();
		this.#graceTimer = undefined;
	}

	/** Shows the ego overlay for `node` on the canvas. */
	showEgo(node: FGNode & XYZ): void {
		const rect = this.deps.canvasRect();
		if (rect) this.deps.ego.show(node, this.deps.nodeMap(), this.deps.links(), rect);
	}

	readonly clicked = (node: FGNode | undefined, e: MouseEvent): void => {
		const { ego, canvasRect, open, selectedId } = this.deps;
		this.clearGrace();
		const rect = canvasRect();
		if (ego.isVisible && rect) {
			const egoNode = ego.pickNeighbour({ x: e.clientX, y: e.clientY }, rect);
			if (egoNode) return open(egoNode, e);
		}
		if (node) return open(node, e);
		if (rect) {
			const regionNode = this.deps.pickRegion?.({ x: e.clientX, y: e.clientY }, rect);
			if (regionNode) return open(regionNode, e);
		}
		ego.hide();
		this.deps.groundPressed();
		if (selectedId()) dispatchSubjectEvent({ type: "activate", scope: SCOPE.page, entry: entryOf([], appAccessLevel()) });
	};

	readonly hovered = (node: FGNode | undefined, e?: PointerEvent): void => {
		const { ego, canvasRect, hoverId } = this.deps;
		if (this.deps.engineSettling()) return;
		// A node under the pointer comes before the ego overlay's chips and spokes, which reach off-screen neighbours.
		if (node && isPlaced(node)) {
			if (hoverId() === node.id) return;
			this.clearGrace();
			this.#focus(node);
			this.showEgo(node);
			return;
		}
		const rect = canvasRect();
		const hit = e && rect ? ego.testPointer({ x: e.clientX, y: e.clientY }, rect) : undefined;
		if (hit === undefined || hit.kind === "miss") return this.#scheduleGrace();
		this.clearGrace();
		// A neighbour's chip or spoke focuses that neighbour through the focus controller, as a hover on it would.
		const neighbour = hit.kind === "center" ? undefined : this.deps.nodeMap().get(hit.neighbourId);
		if (neighbour === undefined || hoverId() === neighbour.id) return;
		this.#focus(neighbour);
	};

	readonly left = (): void => {
		this.clearGrace();
		this.deps.updateHoverInfo(null);
		this.deps.ego.hide();
		if (this.deps.hoverId()) {
			this.deps.setHoverId(null);
			this.deps.applyFocus();
		}
	};

	/** The reader dropped a node: its data pin ends and its place is recorded, so a reload pins it back here. The place is read from
	 *  the drag's own pin, where the pointer left the node, since x and y are written on the engine's next tick. */
	readonly dropped = (id: string): void => {
		const { nodeMap, releaseDataPin, pinByUser, markShown, emitChanged } = this.deps;
		releaseDataPin(id);
		const n = nodeMap().get(id);
		const x = n?.fx ?? n?.x;
		const y = n?.fy ?? n?.y;
		if (n && x != null && y != null) {
			pinByUser(id, { x, y });
			n.x = x;
			n.y = y;
			markShown();
		}
		emitChanged(); // the host persists the pin now
	};

	#focus(node: FGNode): void {
		this.deps.setHoverId(node.id);
		this.deps.updateHoverInfo(node);
		this.deps.applyFocus();
	}

	#scheduleGrace(): void {
		if (this.#graceTimer !== undefined) return;
		this.#graceTimer = this.deps.clock.after(EGO_GRACE_MS, () => {
			this.#graceTimer = undefined;
			this.deps.ego.hide();
			if (this.deps.hoverId()) {
				this.deps.setHoverId(null);
				this.deps.updateHoverInfo(null);
				this.deps.applyFocus();
			}
		});
	}
}
