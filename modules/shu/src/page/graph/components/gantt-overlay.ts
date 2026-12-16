/**
 * The overlays of the views that place records by date, the gantt and the calendar: the ruler, and the ghost a dragged bar wears, its outline and
 * the start its drop would set. Both are drawn in the node coordinate space, parented as the enclosures are, and built
 * from the scene's own THREE (SH21, CA3D5).
 */
import { formatInstant, readerZone } from "../../derivations/time-format.js";
import {
	ganttBarSpan,
	GANTT_BAR_D,
	GANTT_BAR_H,
	GANTT_DAY_W,
	GANTT_GHOST_PAD,
	GANTT_MIN_BAR_W,
	GANTT_ROW_H,
	GANTT_RULER_LABEL_Y,
	type GanttScale,
} from "../derivations/gantt-layout.js";
import type { TRuler } from "../derivations/interval-model.js";
import { isPlaced, type FGNode, type LabelVisual } from "../domains/graph-types.js";
import { makeTroikaText, type TTextAnchor } from "./troika-label.js";
import { ENCLOSURE_LABEL_HEIGHT } from "../derivations/grouping.js";
import { ENCLOSURE_LABEL_RENDER_ORDER, ENCLOSURE_RENDER_ORDER, disposeGroup, type Disposable, type EnclosureThree, type Obj3D } from "./enclosure.js";

/** The enclosures' slice of THREE and the line geometry the ruler builds. */
export type GanttThree = EnclosureThree & {
	BufferGeometry: new () => Disposable & { setAttribute(name: string, attr: unknown): void };
	Float32BufferAttribute: new (array: number[], itemSize: number) => unknown;
};

type TGanttOverlayDeps = {
	three: () => GanttThree | undefined;
	/** The object the overlays are parented to, which shares the nodes' coordinate space. */
	parent: () => Obj3D | undefined;
	/** The shared unit-box edges the ghost outlines a bar with, built on first use. */
	unitEdges: (three: GanttThree) => Disposable | undefined;
	/** The overlays' text colour and the ruler's and outline's accent. */
	colors: () => { text: string; accent: string };
	/** A label's measured text arrived, so a resting scene draws it. */
	laidOut: () => void;
};

type TGhost = { group: Obj3D; edges: Obj3D; label: LabelVisual };

export class GanttOverlay {
	#axis: Obj3D | undefined;
	#axisLabels: LabelVisual[] = [];
	#ghost: TGhost | undefined;

	constructor(private readonly deps: TGanttOverlayDeps) {}

	/** The overlays' labels, which the scene turns to the camera. */
	labels(): LabelVisual[] {
		return this.#ghost === undefined ? this.#axisLabels : [...this.#axisLabels, this.#ghost.label];
	}

	/** Draw the ruler the layout produced: a baseline along z, the time axis, with a tick and a label at each mark, and the label of each
	 *  row before its first day. Each section is drawn as its group's box, by the scene's one group mechanism.
	 *  The ruler is rebuilt, since its marks change with the data and the scale; a layout without dates clears it. */
	drawAxis(ruler: TRuler): void {
		this.clearAxis();
		const T = this.deps.three();
		const parent = this.deps.parent();
		if (!T || !parent) return;
		const { baseY, zMin, zMax, ticks } = ruler;
		const tickH = GANTT_ROW_H * 0.5;
		const group = new T.Group();
		(group as Obj3D & { name: string }).name = "shu-gantt-axis";
		const points = [0, baseY, zMin, 0, baseY, zMax];
		for (const tick of ticks) points.push(0, baseY, tick.z, 0, baseY + tickH, tick.z);
		const geometry = new T.BufferGeometry();
		geometry.setAttribute("position", new T.Float32BufferAttribute(points, 3));
		const lines = new T.LineSegments(geometry, new T.LineBasicMaterial({ color: this.deps.colors().accent, transparent: true, opacity: 0.7, depthWrite: false }));
		lines.raycast = () => undefined;
		lines.renderOrder = ENCLOSURE_RENDER_ORDER;
		group.add(lines);
		const place = (text: string, y: number, z: number): void => {
			const label = this.#label(text);
			label.object.position.set(0, y, z);
			group.add(label.object);
			this.#axisLabels.push(label);
		};
		for (const tick of ticks) place(tick.label, GANTT_RULER_LABEL_Y, tick.z); // above the ruler, which stands above the first lane
		for (const row of ruler.rows) place(row.label, row.y, zMin - GANTT_DAY_W / 2); // before the row's first day
		parent.add(group);
		this.#axis = group;
	}

	clearAxis(): void {
		if (this.#axis) disposeGroup(this.#axis, true); // the ruler owns its line geometry
		this.#axis = undefined;
		this.#axisLabels = [];
	}

	/** Outline a dragged bar at its live position, with the start its drop would set, updated each move. */
	drawGhost(node: FGNode, zExtent: number, scale: GanttScale): void {
		const T = this.deps.three();
		if (!T || !isPlaced(node)) return;
		const unitEdges = this.deps.unitEdges(T);
		const parent = this.deps.parent();
		if (!parent || !unitEdges) return;
		if (!this.#ghost) {
			const edges = new T.LineSegments(
				unitEdges,
				new T.LineBasicMaterial({ color: this.deps.colors().accent, transparent: true, opacity: 0.9, depthWrite: false, depthTest: false }),
			);
			edges.raycast = () => undefined;
			edges.renderOrder = ENCLOSURE_LABEL_RENDER_ORDER;
			const label = this.#label("");
			const group = new T.Group();
			group.add(edges);
			group.add(label.object);
			parent.add(group);
			this.#ghost = { group, edges, label };
		}
		const { edges, label } = this.#ghost;
		const { x, y } = node;
		edges.scale.set(GANTT_BAR_D + GANTT_GHOST_PAD, GANTT_BAR_H + GANTT_GHOST_PAD, Math.max(zExtent, GANTT_MIN_BAR_W) + GANTT_GHOST_PAD);
		edges.position.set(x, y, node.z);
		label.text = formatInstant(new Date(ganttBarSpan(node.z, zExtent, scale).start).toISOString(), new Date(), readerZone());
		label.object.position.set(x, y + GANTT_BAR_H, node.z);
	}

	clearGhost(): void {
		if (this.#ghost) disposeGroup(this.#ghost.group, false); // the ghost shares the enclosures' unit edges
		this.#ghost = undefined;
	}

	dispose(): void {
		this.clearAxis();
		this.clearGhost();
	}

	/** An overlay label: drawn on top, never hidden by depth, never picked. */
	#label(text: string, anchor: TTextAnchor = { x: "center", y: "middle" }): LabelVisual {
		return makeTroikaText(text, {
			fontSize: ENCLOSURE_LABEL_HEIGHT,
			color: this.deps.colors().text,
			renderOrder: ENCLOSURE_LABEL_RENDER_ORDER,
			anchor,
			emphasis: false,
			laidOut: this.deps.laidOut,
		});
	}
}
