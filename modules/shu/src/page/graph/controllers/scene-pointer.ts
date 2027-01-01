/**
 * Routes the pointer of a graph scene: a click opens a node or the mark of an object outside the picture, or clears the selection, a hover
 * focuses the node or the mark under the pointer, and leaving the canvas ends the hover. It also states which objects outside the picture are marked:
 * the neighbours of the hovered record, or without a hover of the selected one, and the hovered and the selected record themselves where the picture
 * leaves them outside. A pointer that leaves a node for a mark has the time that the marks
 * shimmer (`EFFECT_MS.leaves`) before the hover ends. It also records where a dropped node rests.
 */
import { EFFECT_MS } from "../domains/effects.js";
import { dispatchSubjectEvent } from "../../controllers/subject-controller.js";
import { SCOPE, entryOf } from "../../domains/current-subject.js";
import { appAccessLevel } from "../../controllers/view-query-controller.js";
import { isPlaced, type FGLink, type FGNode } from "../domains/graph-types.js";
import type { TClock } from "../../ports.js";
import type { OffscreenObjects } from "../components/offscreen-objects.js";
import type { TPicked } from "./pick-controller.js";
import { neighbourhoodOf } from "../derivations/offscreen-layout.js";

/** What the pointer's routing reads of the scene and calls on it, each at the call. */
export type TScenePointerDeps = {
	clock: TClock;
	/** The marks this pointer states, of the objects outside the picture that the hovered or the selected record names. */
	offscreen: Pick<OffscreenObjects, "show" | "leave" | "keep" | "hide" | "pick" | "testPointer">;
	/** The marks of the found nodes that a search states. */
	found: Pick<OffscreenObjects, "pick" | "testPointer">;
	nodeMap: () => Map<string, FGNode>;
	links: () => readonly FGLink[];
	hoverId: () => string | null;
	setHoverId: (id: string | null) => void;
	selectedId: () => string | null;
	/** Whether the picture shows a node. */
	shows: (id: string) => boolean;
	engineSettling: () => boolean;
	/** States the node or the edge the pointer is on, or neither, in words and by the cursor. */
	state: (picked: TPicked) => void;
	applyFocus: () => void;
	/** The click opens the node's column. */
	open: (node: FGNode, e?: MouseEvent) => void;
	/** The click opens what the edge states. */
	openEdge: (edge: FGLink) => void;
	/** Optional hit test for region polygons drawn behind nodes on the flat map plane. */
	pickRegion?: (e: MouseEvent) => FGNode | undefined;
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
	/** The record a hover is about: the hovered node, which stays while the pointer is on one of its marks. */
	#about: string | null = null;
	/** What is stated of the pointer: the node whose mark it is on, or the edge. A node stays stated for as long as its hover does, unless the pointer comes onto an edge. */
	#stated: TPicked = {};

	constructor(private readonly deps: TScenePointerDeps) {}

	clearGrace(): void {
		this.#graceTimer?.();
		this.#graceTimer = undefined;
	}

	/** Marks what lies outside the picture for `id`, the record a hover is about, or without one for the selected record. */
	about(id: string | null): void {
		this.clearGrace();
		this.#about = id;
		this.rest();
	}

	/** Marks the objects outside the picture as it is now. The scene calls it as its picture comes to rest. */
	rest(): void {
		const { offscreen, selectedId, nodeMap, links, shows, engineSettling } = this.deps;
		if (engineSettling()) return offscreen.hide();
		const named = [...new Set([this.#about, selectedId()])].flatMap((id) => {
			const node = id === null ? undefined : nodeMap().get(id);
			return node !== undefined && isPlaced(node) ? [node] : [];
		});
		const record = named.find(({ id }) => shows(id));
		const objects = record === undefined ? [] : neighbourhoodOf(record.id, nodeMap(), links());
		const alone = named.filter(({ id }) => !shows(id) && !objects.some(({ node }) => node.id === id));
		if (record === undefined && alone.length === 0) return offscreen.hide();
		offscreen.show({ ...(record && { record: { node: record } }), objects: [...alone.map((node) => ({ node })), ...objects] });
		if (this.#marksGo) offscreen.leave();
	}

	/** Reads the marks under the pointer: this pointer's own, then a search's. A mark is drawn over the scene's nodes, so its chip comes before `node`, the
	 *  node under the pointer. Without a node there, the space around a chip counts as the chip, and during a hover the spokes that lead to the chips do. */
	#marks<T>(
		node: FGNode | undefined,
		e: MouseEvent | undefined,
		read: (marks: TScenePointerDeps["found"], ...at: Parameters<OffscreenObjects["pick"]>) => T | undefined,
	): T | undefined {
		const { offscreen, found, hoverId } = this.deps;
		if (e === undefined) return undefined;
		const [at, reach] = [{ x: e.clientX, y: e.clientY }, node === undefined ? "chips" : "exact"] as const;
		return read(offscreen, at, node === undefined && hoverId() !== null ? "corridor" : reach) ?? read(found, at, reach);
	}

	readonly clicked = ({ node, edge }: TPicked, e?: MouseEvent): void => {
		const { open, openEdge, selectedId } = this.deps;
		this.clearGrace();
		const chosen = this.#marks(node, e, (marks, ...at) => marks.pick(...at)) ?? node ?? (edge === undefined && e !== undefined ? this.deps.pickRegion?.(e) : undefined);
		if (chosen) {
			this.#about = null; // the chosen record becomes the selected one, whose marks show from then on
			return open(chosen, e);
		}
		if (edge !== undefined) openEdge(edge);
		this.#endHover();
		this.deps.groundPressed();
		if (selectedId()) dispatchSubjectEvent({ type: "activate", scope: SCOPE.page, entry: entryOf([], appAccessLevel()) });
	};

	/** The pointer is on what is drawn on top there: a mark at the picture's edge, or else a node, or else an edge. */
	readonly hovered = ({ node, edge }: TPicked, e?: MouseEvent): void => {
		const { hoverId, nodeMap } = this.deps;
		if (this.deps.engineSettling()) return;
		const hit = this.#marks(node, e, (marks, ...at) => {
			const read = marks.testPointer(...at);
			return read.kind === "miss" ? undefined : read;
		});
		if (hit !== undefined) {
			this.#stay();
			// A mark, or the spoke that leads to it, focuses its object through the focus controller, as a hover on the object would.
			const object = nodeMap().get(hit.kind === "center" ? (hoverId() ?? "") : hit.objectId);
			if (object !== undefined) this.#focus(object);
			return;
		}
		if (node === undefined || !isPlaced(node)) {
			if (edge !== undefined || this.#stated.edge !== undefined) this.#state({ ...(edge && { edge }) });
			return this.#scheduleGrace();
		}
		this.#stay();
		if (this.#focus(node)) this.about(node.id);
	};

	/** The reader's focus is on `node`, or on none, without a pointer. */
	focused(node: FGNode | null): void {
		if (node === null) this.#unfocus();
		else this.#focus(node);
		this.about(node?.id ?? null);
	}

	/** What was hovered before the reader pointed at a link to a record, undefined while they point at none. */
	#beforeLink: string | null | undefined;

	/** The reader points at a link to the record of `node`, or at none, which returns to what was hovered before. */
	linked(node: FGNode | null): void {
		const before = this.#beforeLink;
		if (node === null) {
			if (before === undefined) return;
			this.#beforeLink = undefined;
			return this.focused(before === null ? null : (this.deps.nodeMap().get(before) ?? null));
		}
		if (before === undefined) this.#beforeLink = this.deps.hoverId();
		this.focused(node);
	}

	/** Ends what is stated of a record or an edge that left the graph. Returns whether a hover ended with it, whose light the graph takes back. */
	retain(): boolean {
		const { hoverId, setHoverId, nodeMap, links } = this.deps;
		const [{ node, edge }, id] = [this.#stated, hoverId()];
		if ((node !== undefined && !nodeMap().has(node.id)) || (edge !== undefined && !links().includes(edge))) this.#state({});
		if (id === null || nodeMap().has(id)) return false;
		setHoverId(null);
		return true;
	}

	#state(picked: TPicked): void {
		if (picked.node === this.#stated.node && picked.edge === this.#stated.edge) return;
		this.#stated = picked;
		this.deps.state(picked);
	}

	/** The pointer left the canvas: the hover ends, and its marks shimmer before they go. */
	readonly left = (): void => {
		this.#state({});
		this.#unfocus();
		this.#scheduleGrace();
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

	/** Ends the hover, and returns the marks to the selected record. */
	#endHover(): void {
		this.#unfocus();
		this.about(null);
	}

	/** The hover goes on: its end is called off, and the marks that were about to go stay. */
	#stay(): void {
		this.clearGrace();
		this.deps.offscreen.keep();
	}

	/** Whether the marks shown go as the hover ends. Those of the selected record stay. */
	get #marksGo(): boolean {
		return this.#graceTimer !== undefined && this.#about !== null && this.#about !== this.deps.selectedId();
	}

	#unfocus(): void {
		if (this.#stated.node !== undefined) this.#state({});
		if (this.deps.hoverId() === null) return;
		this.deps.setHoverId(null);
		this.deps.applyFocus();
	}

	/** Hovers `node`, and returns whether it wasn't hovered before. */
	#focus(node: FGNode): boolean {
		this.#state({ node });
		if (this.deps.hoverId() === node.id) return false;
		this.deps.setHoverId(node.id);
		this.deps.applyFocus();
		return true;
	}

	#scheduleGrace(): void {
		if (this.#graceTimer !== undefined || (this.deps.hoverId() === null && this.#about === null)) return;
		this.#graceTimer = this.deps.clock.after(EFFECT_MS.leaves, () => {
			this.#graceTimer = undefined;
			this.#endHover();
		});
		if (this.#marksGo) this.deps.offscreen.leave();
	}
}
