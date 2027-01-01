/**
 * The labels of a graph's marks and edges, as its picture draws them. `drawn-labels.ts` selects which, again at a steady cadence while the scene draws and once more as its marks
 * come to rest, and `SceneLabels` holds their texts. What the selection reads of a label is what is drawn: where its mark stands on the screen, and how large.
 */
import { depthAlong, rankOf } from "../derivations/draw-order.js";
import { labelsToDraw, mayDraw, type TLabelCandidate, type TLabelNeed } from "../derivations/drawn-labels.js";
import { chipTextHeight, EDGE_LABEL_TEXT_HEIGHT } from "../derivations/layout-forces.js";
import type { TPxBox, TScreen } from "../derivations/project.js";
import type { TDrawnLabel } from "../derivations/readable-labels.js";
import { drawnK, isPlaced, linkEndId, type FGLink, type FGNode, type MarkLabel, type XYZ } from "../domains/graph-types.js";
import { EDGE_LABEL_RENDER_ORDER } from "./library-config.js";

/** The least time between two selections while the scene draws, in ms. */
const SELECT_EVERY_MS = 100;

export type TLabelControllerDeps = {
	nodes: () => Iterable<FGNode>;
	links: () => readonly FGLink[];
	/** Whether the picture draws a link, whose label it may then draw. */
	draws: (link: FGLink) => boolean;
	/** The labels of the marks at the picture's edge, all of which are drawn. */
	atEdge: () => Iterable<MarkLabel>;
	/** How much a person needs the label of each node and of each link now. */
	needs: () => { node: (node: FGNode) => TLabelNeed; link: (link: FGLink) => TLabelNeed };
	groupOf: (node: FGNode) => string;
	screen: () => TScreen | undefined;
	now: () => number;
	/** Draws the labels stated and no other, and returns whether that changes what is drawn. */
	draw: (labels: ReadonlySet<MarkLabel>) => boolean;
	/** The labels drawn are others than before, which the scene draws. */
	changed: () => void;
};

type TPlaced = FGNode & XYZ;

export class LabelController {
	#selectedAt = Number.NEGATIVE_INFINITY;
	#linked: { of: readonly FGLink[]; counts: ReadonlyMap<string, number> } = { of: [], counts: new Map() };

	constructor(private readonly deps: TLabelControllerDeps) {}

	/** Has the next frame select again: a mark is built anew, or what a person needs changed. */
	stale(): void {
		this.#selectedAt = Number.NEGATIVE_INFINITY;
	}

	/** Selects again where the last selection is old enough. A frame of the scene calls it. */
	frame(): void {
		if (this.deps.now() - this.#selectedAt >= SELECT_EVERY_MS) this.select();
	}

	/** Draws the labels the picture has room for as it is now. */
	select(): void {
		const screen = this.deps.screen();
		if (screen === undefined) return;
		this.#selectedAt = this.deps.now();
		const selected = labelsToDraw([...this.#ofNodes(screen), ...this.#ofLinks(screen)], screen.canvas);
		if (this.deps.draw(new Set([...selected.flat(), ...this.deps.atEdge()]))) this.deps.changed();
	}

	/** The label of each placed node as the picture draws it at its natural size. */
	natural(screen: TScreen): TDrawnLabel[] {
		return [...this.#placed(screen)].flatMap(({ node, perPx }) => {
			const extent = node.__visual?.drawn();
			if (extent === undefined) return [];
			const reach: TPxBox = { x: [extent.right[0] / perPx, extent.right[1] / perPx], y: [-extent.up[1] / perPx, -extent.up[0] / perPx] };
			return [
				{
					id: node.id,
					group: this.deps.groupOf(node),
					links: this.#linksOf(node.id),
					noted: node.note?.lines.some(({ drawn }) => drawn !== undefined) === true,
					textPx: chipTextHeight(node) / perPx,
					at: screen.drawsAt(node),
					reach,
				},
			];
		});
	}

	*#placed(screen: TScreen): Iterable<{ node: TPlaced; perPx: number }> {
		for (const node of this.deps.nodes()) {
			const perPx = isPlaced(node) ? screen.worldPerPxAt(node) : null;
			if (isPlaced(node) && perPx !== null) yield { node, perPx };
		}
	}

	*#ofNodes(screen: TScreen): Iterable<TLabelCandidate<readonly MarkLabel[]>> {
		const [needOf, forward] = [this.deps.needs().node, forwardOf(screen)];
		for (const { node, perPx } of this.#placed(screen)) {
			const { __visual: visual, id } = node;
			if (visual === undefined || visual.labels.length === 0 || visual.opacity <= 0) continue;
			const [need, k] = [needOf(node), node.__baseScale === undefined ? 1 : drawnK(node)];
			if (!mayDraw(need, (chipTextHeight(node) * k) / perPx)) continue;
			const stated = { id, need, links: this.#linksOf(id), rank: rankOf(visual, node, forward) };
			// A chip's labels are drawn together on the chip, which faces the camera. Each name of a bar stands on its own place of the lanes and faces the camera itself.
			if (visual.onLanes)
				for (const label of visual.labels) {
					const { x, y, z } = label.at;
					yield { ...stated, of: [label], box: boxOf(screen, { x: node.x + x, y: node.y + y * k, z: node.z + z }, label.bounds, k / perPx), covers: false };
				}
			else {
				const { right, up } = visual.drawn();
				yield { ...stated, of: visual.labels, box: boxOf(screen, node, [right[0], up[0], right[1], up[1]], k / perPx), covers: true };
			}
		}
	}

	*#ofLinks(screen: TScreen): Iterable<TLabelCandidate<readonly MarkLabel[]>> {
		const [needOf, forward] = [this.deps.needs().link, forwardOf(screen)];
		for (const link of this.deps.links()) {
			const { __label: label, __curve: drawn } = link;
			if (label === undefined || drawn === undefined || label.opacity <= 0 || !this.deps.draws(link)) continue;
			const [need, perPx] = [needOf(link), screen.worldPerPxAt(label.at)];
			if (perPx === null || !mayDraw(need, EDGE_LABEL_TEXT_HEIGHT / perPx)) continue;
			const [from, to] = [linkEndId(link.source), linkEndId(link.target)];
			yield {
				of: [label],
				id: `${from} ${link.predicate} ${to}`,
				need,
				links: Math.min(this.#linksOf(from), this.#linksOf(to)),
				rank: { group: 0, order: EDGE_LABEL_RENDER_ORDER, depth: depthAlong(label.at, forward) },
				box: boxOf(screen, label.at, label.bounds, 1 / perPx),
				covers: false,
			};
		}
	}

	/** How many links a node holds, counted once for each feed. */
	#linksOf(id: string): number {
		const links = this.deps.links();
		if (this.#linked.of !== links) {
			const counts = new Map<string, number>();
			for (const { source, target } of links) for (const end of [linkEndId(source), linkEndId(target)]) counts.set(end, (counts.get(end) ?? 0) + 1);
			this.#linked = { of: links, counts };
		}
		return this.#linked.counts.get(id) ?? 0;
	}
}

/** The unit vector the camera looks along: from its right and its up, away from it. */
const forwardOf = ({ right, up }: TScreen): XYZ => ({ x: up.y * right.z - up.z * right.y, y: up.z * right.x - up.x * right.z, z: up.x * right.y - up.y * right.x });

/** The pixels that `bounds`, left, bottom, right and top about `at` on the screen's plane, cover at `scale` pixels to a unit. */
const boxOf = (screen: TScreen, at: XYZ, [left, bottom, right, top]: readonly [number, number, number, number], scale: number): TPxBox => {
	const { x, y } = screen.drawsAt(at);
	return { x: [x + left * scale, x + right * scale], y: [y - top * scale, y - bottom * scale] };
};
