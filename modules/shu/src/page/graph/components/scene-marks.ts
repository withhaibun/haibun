/**
 * What the scene draws from instances: the marks of the records, the edges between them, and the chips at the picture's edge. Each states its parts, and a
 * batch (`InstancedMarks`) draws every part of one shape and one draw order together. Just before each draw the scene brings the batches up to what
 * the marks state then, so a mark that moves, dims, grows or takes another colour is only told so, and one that rests takes no more than a comparison.
 */
import { CURVE_STEPS } from "../derivations/edge-curve.js";
import type { XYZ } from "../domains/graph-types.js";
import type { Obj3D } from "./enclosure.js";
import { bandMark, flatMark, InstancedMarks, type TInstancedBand, type TInstancedMark, type TMarkThree } from "./instanced-marks.js";

/** The shapes a part is drawn as: a flat mark, a band along a curve, and an arrowhead, which is a band of one run. */
export const SHAPE = { flat: "flat", band: "band", head: "head" } as const;
type TShape = (typeof SHAPE)[keyof typeof SHAPE];

/** Where a part is drawn among the scene's objects, as three.js orders them: by the order of its group, then by its own. */
export type TDrawOrder = { group: number; within: number };

type TBatch = { marks: InstancedMarks; group: Obj3D; items: Array<TInstancedMark | TInstancedBand> };

/** A part of what the scene draws, and once it is drawn the batch that holds it, the order it holds it in and its place there. */
export type TInstancedPart = { readonly mark: TInstancedMark | TInstancedBand; readonly shape: TShape; order: TDrawOrder; held?: { batch: TBatch; order: TDrawOrder; at: number } };

/** Something the scene draws from instances. */
export abstract class InstancedVisual {
	#parts: readonly TInstancedPart[] = [];
	/** How far along the camera's view it was drawn, by which the farther of two is drawn first. */
	depth = 0;
	/** Whether a part looks otherwise than it was drawn. */
	protected looksNew = false;
	/** Whether its parts are others than those drawn, or in another order. */
	protected regroups = false;

	get parts(): readonly TInstancedPart[] {
		return this.#parts;
	}

	protected set parts(parts: readonly TInstancedPart[]) {
		this.#parts = parts;
		this.regroups = true;
	}

	/** Reads what moved since it was last drawn, and returns its depth along the unit vector `forward`. */
	protected abstract settle(forward: XYZ): number;

	/** Brings the visual up to now, and returns what the scene draws again of it: its parts in their batches, or each batch with the parts it holds. */
	changes(forward: XYZ): "none" | "parts" | "batches" {
		const depth = this.settle(forward);
		const reordered = Math.abs(depth - this.depth) > DEPTH_NEAR;
		if (reordered) this.depth = depth;
		const change = reordered || this.regroups ? "batches" : this.looksNew ? "parts" : "none";
		this.looksNew = this.regroups = false;
		return change;
	}
}

/** The least difference of two depths that states an order. */
const DEPTH_NEAR = 1e-4;

export type TSceneMarksThree = TMarkThree & { Group: new () => Obj3D };

export type TSceneMarksDeps = {
	three: () => TSceneMarksThree | undefined;
	parent: () => Obj3D | undefined;
	/** What the scene draws from instances now, in the order it states them. */
	drawn: () => Iterable<InstancedVisual>;
	/** The unit vector the camera looks along, undefined until the scene has a camera. */
	forward: () => XYZ | undefined;
};

export class SceneMarks {
	readonly #batches = new Map<string, TBatch>();
	/** The visuals drawn last, as the scene stated them, and the farthest first. */
	#stated: InstancedVisual[] = [];
	#ordered: InstancedVisual[] = [];

	constructor(private readonly deps: TSceneMarksDeps) {}

	/** Brings the batches up to what the scene's marks state now. The scene calls it as it draws. */
	update(): void {
		const [three, parent, forward] = [this.deps.three(), this.deps.parent(), this.deps.forward()];
		if (three === undefined || parent === undefined || forward === undefined) return;
		const changed: InstancedVisual[] = [];
		let [count, others, regroups] = [0, false, false];
		for (const visual of this.deps.drawn()) {
			if (this.#stated[count] !== visual) {
				this.#stated[count] = visual;
				others = true;
			}
			count++;
			const change = visual.changes(forward);
			if (change === "batches") regroups = true;
			else if (change === "parts") changed.push(visual);
		}
		others ||= this.#stated.length !== count;
		this.#stated.length = count;
		if (others) this.#ordered = [...this.#stated];
		if (others || regroups) this.#regroup(three, parent);
		else for (const { parts } of changed) for (const { held } of parts) held?.batch.marks.write(held.at);
	}

	/** Gives each batch its parts again. A part isn't tested against the depth of the scene, so the farther of two is drawn first, under the nearer. */
	#regroup(three: TSceneMarksThree, parent: Obj3D): void {
		this.#ordered.sort((a, b) => b.depth - a.depth);
		for (const batch of this.#batches.values()) batch.items = [];
		for (const { parts } of this.#ordered)
			for (const part of parts) {
				const { held, order } = part;
				const batch = held?.order === order ? held.batch : this.#batchOf(part, three, parent);
				const at = batch.items.push(part.mark) - 1;
				if (held === undefined) part.held = { batch, order, at };
				else [held.batch, held.order, held.at] = [batch, order, at];
			}
		for (const { marks, group, items } of this.#batches.values()) {
			const { mesh, replaced } = marks.update(items);
			if (replaced !== undefined) group.remove(replaced);
			if (mesh !== undefined && !group.children.includes(mesh)) group.add(mesh);
			group.visible = items.length > 0;
		}
	}

	#batchOf({ shape, order }: TInstancedPart, three: TSceneMarksThree, parent: Obj3D): TBatch {
		const key = `${shape} ${order.group} ${order.within}`;
		const held = this.#batches.get(key);
		if (held !== undefined) return held;
		const { geometry, material } = shape === SHAPE.flat ? flatMark(three) : bandMark(three, shape === SHAPE.band ? CURVE_STEPS : 1);
		const group = new three.Group();
		group.renderOrder = order.group;
		parent.add(group);
		const batch = { marks: new InstancedMarks(three, geometry, material, { name: `shu-marks ${key}`, renderOrder: order.within }), group, items: [] };
		this.#batches.set(key, batch);
		return batch;
	}

	dispose(): void {
		for (const { marks, group } of this.#batches.values()) {
			marks.dispose();
			group.parent?.remove(group);
		}
		this.#batches.clear();
		[this.#stated, this.#ordered] = [[], []];
	}
}
