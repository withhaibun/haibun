// The polymorphic's group-enclosure subsystem: the translucent type-coloured box + wire border + area title drawn around each
// group's members, plus the per-group ring anchors + footprint radii that drive the
// cohesion force. The boxes only ever TRACK the settled members: they never trigger a relayout, so the layout the user
// got is the layout that stays; geometry is drawn once after a data settle, not every frame.
//
// Wired like PolymorphicCamera/PolymorphicFocus: constructor-injected accessor deps read at CALL time, so a per-repaint-refreshed
// nodeMap, a theme-recoloured label colour, or the late-bound forcegraph parent is always current; the component keeps
// the leaf state it shares with the gantt/swimlane overlays (the shared unit geometries are owned here and read back via
// accessors) and delegates the enclosure concern entirely. (lovely-finding-babbage, step 2.)

import { catalog } from "../../controllers/catalog-controller.js";
import { valueAt } from "@haibun/core/lib/domains/item-at.js";
import { makeTroikaText } from "./troika-label.js";
import { laneFace, MARK_LAYER } from "./node-shapes.js";
import { colorForType } from "../derivations/type-colors.js";
import { derivedOnce } from "../derivations/derived-once.js";
import {
	groupKeyOf,
	groupTitles,
	shelfPack,
	groupBounds,
	type GroupAnchor,
	type GroupBox,
	type GroupKeyMode,
	ENCLOSURE_PAD,
	GROUP_GAP,
	ENCLOSURE_LABEL_HEIGHT,
	ENCLOSURE_LABEL_LINE_HEIGHT,
} from "../derivations/grouping.js";
import { type FGNode, type DrawnLabel, type TExtent, type XYZ, isPlaced } from "../domains/graph-types.js";
import { groupCellSize } from "../derivations/group-grid.js";
import { FOCUS_RENDER_ORDER } from "../controllers/focus-controller.js";
import type { LightTween } from "../machines/light-tween.js";

// Group enclosures: each group's members cohere toward a ring anchor (pure math in @haibun/shu/graph/grouping.ts), then a
// translucent type-coloured box with a wire border is drawn around them.
export const ENCLOSURE_FILL_OPACITY = 0.07;
export const ENCLOSURE_EDGE_OPACITY = 0.55;
export const ENCLOSURE_RENDER_ORDER = -1; // behind nodes/edges; depthWrite is off so it never occludes them
// Group titles render above everything except the focus pop: an area heading shouldn't be occluded by chips
// or edges, but the one thing the user is actively reading stays on top of it.
export const ENCLOSURE_LABEL_RENDER_ORDER = FOCUS_RENDER_ORDER - 0.5;

export type Disposable = { dispose(): void };
export type Vec3 = { x: number; y: number; z: number; set(x: number, y: number, z: number): void };
export type Obj3D = {
	position: Vec3;
	scale: Vec3;
	renderOrder: number;
	visible: boolean;
	parent: Obj3D | null;
	children: Obj3D[];
	/** A group holds meshes and the labels drawn beside them. */
	add(o: unknown): void;
	remove(o: unknown): void;
};
type EnclMaterial = Disposable & { color: { set(c: string): void }; opacity: number };
export interface EnclosureThree {
	Group: new () => Obj3D;
	Mesh: new (geometry: unknown, material: unknown) => Obj3D;
	LineSegments: new (geometry: unknown, material: unknown) => Obj3D;
	BoxGeometry: new (w: number, h: number, d: number) => Disposable;
	PlaneGeometry: new (w: number, h: number) => { rotateY(angle: number): Disposable };
	EdgesGeometry: new (geometry: unknown) => Disposable;
	MeshBasicMaterial: new (params: Record<string, unknown>) => EnclMaterial;
	LineBasicMaterial: new (params: Record<string, unknown>) => EnclMaterial;
	DoubleSide: number;
}

export type Enclosure = { box: Obj3D; boxMat: EnclMaterial; edges: Obj3D; edgeMat: EnclMaterial; label: DrawnLabel };

/** Live refs + queries the component exposes; every getter is read at CALL time so a per-repaint nodeMap or a
 *  theme-recoloured colour is always current, never copied. */
type EnclosureDeps = {
	three: () => EnclosureThree | undefined; // the scene's OWN bundled THREE (AFRAME.THREE), null until the scene loads
	nodeMap: () => Map<string, FGNode>;
	groupBy: () => GroupKeyMode;
	grouped: () => boolean;
	/** The title of each record a group names that the view doesn't draw, by its id. */
	groupNames: () => ReadonlyMap<string, string>;
	edgeLabelColor: () => string;
	/** The scene's background, which a group's title is written on. */
	background: () => string;
	/** The camera looks straight at the plane the marks lie on, so a group's box is drawn as the one face it shows, as a bar is. */
	flat: () => boolean;
	/** The colour a group's box is drawn in, given its type's colour. */
	strokeOf: (typeColor: string) => string;
	/** What the mark a member is drawn as draws, which its group's box holds. */
	extentOf: (n: FGNode) => TExtent;
	/** The camera's screen axes in the world, right and up, where the camera is placed. */
	screenAxes: () => { right: XYZ; up: XYZ } | undefined;
	enclosureParent: () => Obj3D | undefined; // the forcegraph object3D the box group parents into (shared node coordinate space)
	/** The light the boxes come and go by. */
	light: LightTween;
	applyEnclosureFocus: () => void; // re-assert the active dim state on boxes created this pass
	laidOut: () => void; // a title's measured text arrived, so a resting scene draws it
};

/** The upward world axis and the rightward one of a camera that faces the layout plane. */
const FRONT_AXES = { right: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 } };

/** Returns the point of the box `b` at the screen's upper left under the screen axes `axes`: on each world axis, the side the screen's
 *  up and left lean to, and the middle on the axis the camera looks along. */
export function titleCorner(b: GroupBox, axes = FRONT_AXES): XYZ {
	const at = (c: number, size: number, right: number, up: number): number => c + (Math.sign(Math.round((up - right) * 1e6)) * size) / 2;
	return { x: at(b.cx, b.sx, axes.right.x, axes.up.x), y: at(b.cy, b.sy, axes.right.y, axes.up.y), z: at(b.cz, b.sz, axes.right.z, axes.up.z) };
}

export class EnclosureController {
	private groupAnchorsMap = new Map<string, GroupAnchor>();
	private groupSizesMap = new Map<string, { w: number; h: number }>(); // per-group footprint RECTANGLE, from recomputeGroupAnchors
	private enclosuresMap = new Map<string, Enclosure>();
	/** The boxes that go dark, released once they are. */
	private readonly goingOut = new Set<Enclosure>();
	private enclosureGroup?: Obj3D;
	/** The shared unit box and lane face, each with its outline; each enclosure scales one, so geometry is never rebuilt per frame. */
	private unit?: Record<"box" | "face", { solid: Disposable; edges: Disposable }>;
	/** Whether the enclosures drawn now are faces. */
	private drawnFlat = false;

	readonly #titlesOf = derivedOnce(
		(nodes: ReadonlyMap<string, FGNode>, axis: GroupKeyMode, read: ReadonlyMap<string, string>): ReadonlyMap<string, string> =>
			groupTitles(nodes.values(), axis, (edge) => catalog().roleNoun(edge), read),
	);

	constructor(private deps: EnclosureDeps) {}

	/** The title of each group the picture draws, by the group's key, and none where it doesn't draw groups. */
	get titles(): ReadonlyMap<string, string> {
		return this.deps.grouped() ? this.#titlesOf(this.deps.nodeMap(), this.deps.groupBy(), this.deps.groupNames()) : new Map();
	}

	/** Live views for inspect()/the cohesion force/the focus subsystem: the controller owns the maps, callers only read. */
	get anchors(): Map<string, GroupAnchor> {
		return this.groupAnchorsMap;
	}
	get sizes(): Map<string, { w: number; h: number }> {
		return this.groupSizesMap;
	}
	get enclosures(): Map<string, Enclosure> {
		return this.enclosuresMap;
	}
	/** The shared unit outline of a box, or of a lane face where `flat`, reused by the component's gantt drag ghost (kept here so there's one owner). */
	unitEdges(flat: boolean): Disposable | undefined {
		return this.unit?.[flat ? "face" : "box"].edges;
	}

	/** Each group's enclosure is placed by a RECTANGLE shelf-pack over its real {w,h} footprint, so the boxes can't
	 * overlap AND one wide chip can't shove the others away (the old √Σradius² disc squared a wide member into a giant
	 * square in both axes). The footprint is a √count grid of the members' ACTUAL collide size, bounded by
	 * MAX_LABEL_CHARS, so one long id can't inflate it, so the FIRST packing is the final one, without a correction round. */
	recomputeGroupAnchors(nodes: FGNode[]): void {
		const groupBy = this.deps.groupBy();
		const byGroup = new Map<string, FGNode[]>();
		for (const n of nodes) {
			const k = groupKeyOf(n, groupBy);
			const arr = byGroup.get(k);
			if (arr) arr.push(n);
			else byGroup.set(k, [n]);
		}
		const sizes = new Map<string, { w: number; h: number }>();
		for (const [k, members] of [...byGroup.entries()].sort(([a], [b]) => a.localeCompare(b))) sizes.set(k, groupCellSize(members));
		this.groupSizesMap = sizes; // members pin to a deterministic grid (gridSlot) inside this footprint (see toGraphData)
		this.groupAnchorsMap = shelfPack(sizes, GROUP_GAP);
	}

	/** The shared unit box and lane face with their outlines, scaled per use. Built once, reused by the enclosures and the gantt
	 *  drag ghost; disposed on teardown. */
	ensureUnitBox(T: EnclosureThree): void {
		if (this.unit) return;
		const [box, face] = [new T.BoxGeometry(1, 1, 1), laneFace(T, 1, 1)];
		this.unit = { box: { solid: box, edges: new T.EdgesGeometry(box) }, face: { solid: face, edges: new T.EdgesGeometry(face) } };
	}

	/** Lazily build the shared geometries + the group that holds every enclosure, parented to the forcegraph object (re-attached if a relayout rebuilt it). Returns false until the scene is ready. */
	private ensureEnclosureRoot(): boolean {
		const T = this.deps.three();
		if (!T) return false;
		this.ensureUnitBox(T);
		if (!this.enclosureGroup) {
			this.enclosureGroup = new T.Group();
			(this.enclosureGroup as Obj3D & { name: string }).name = "shu-group-enclosures";
		}
		if (!this.enclosureGroup.parent) {
			const parent = this.deps.enclosureParent();
			if (!parent) return false;
			parent.add(this.enclosureGroup);
		}
		return true;
	}

	private createEnclosure(T: EnclosureThree, key: string, labelText: string): Enclosure {
		const color = this.deps.strokeOf(colorForType(key));
		const unit = this.unit?.[this.drawnFlat ? "face" : "box"];
		if (unit === undefined) throw new Error("enclosure: the shared unit geometry isn't built yet, so a group's box can't be made. Call ensureUnitBox first.");
		const boxMat = new T.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, side: T.DoubleSide });
		const box = new T.Mesh(unit.solid, boxMat);
		const edgeMat = new T.LineBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false });
		const edges = new T.LineSegments(unit.edges, edgeMat);
		// The group title is distinct from node chips by typography alone: larger, heavier text in the theme's label colour,
		// on the scene's background without a border: an area heading, quiet enough not to compete with the nodes. It stands on the box's
		// upper-left corner, reads above the box but under node chips, and never depth-hides.
		const label = makeTroikaText(labelText, {
			fontSize: ENCLOSURE_LABEL_HEIGHT,
			lineHeight: ENCLOSURE_LABEL_LINE_HEIGHT,
			color: this.deps.edgeLabelColor(),
			renderOrder: ENCLOSURE_LABEL_RENDER_ORDER,
			anchor: { x: "left", y: "bottom" },
			emphasis: true,
			laidOut: this.deps.laidOut,
			// The title stands on a plate in the scene's background, drawn over the edges, so an edge that passes under it doesn't cross its text.
			plate: { three: T, color: this.deps.background(), renderOrder: ENCLOSURE_LABEL_RENDER_ORDER - MARK_LAYER.text + MARK_LAYER.plate },
		});
		// Box + border draw behind the graph.
		for (const o of [box, edges]) {
			o.renderOrder = ENCLOSURE_RENDER_ORDER;
		}
		label.opacity = 0; // the pass that draws the box lights it by the focus, from dark
		return { box, boxMat, edges, edgeMat, label };
	}

	private disposeEnclosure(e: Enclosure): void {
		for (const o of [e.box, e.edges, e.label.object]) this.enclosureGroup?.remove(o);
		e.boxMat.dispose();
		e.edgeMat.dispose();
		e.label.dispose();
	}

	/** Lets each box go dark where it stands, and releases it. */
	clearEnclosures(): void {
		for (const key of this.enclosuresMap.keys()) this.letGo(key);
	}

	private letGo(key: string): void {
		const e = this.enclosuresMap.get(key);
		if (e === undefined) return;
		this.enclosuresMap.delete(key);
		this.goingOut.add(e);
		this.deps.light.goOut([e.boxMat, e.edgeMat, e.label], () => {
			this.goingOut.delete(e);
			this.disposeEnclosure(e);
		});
	}

	/** Box geometry per group (sampled, not every frame): bounds, mesh placement, title at the box's world
	 * upper-left, lifecycle. The boxes only ever TRACK the members: they never trigger relayouts, so the layout
	 * the user got is the layout that stays. */
	updateEnclosureGeometry(): void {
		if (!this.deps.grouped()) {
			if (this.enclosuresMap.size) this.clearEnclosures();
			return;
		}
		const T = this.deps.three();
		if (!T || !this.ensureEnclosureRoot() || !this.enclosureGroup) return;
		if (this.deps.flat() !== this.drawnFlat) {
			this.clearEnclosures();
			this.drawnFlat = this.deps.flat();
		}
		const groupBy = this.deps.groupBy();
		const byKey = new Map<string, FGNode[]>();
		for (const n of this.deps.nodeMap().values()) {
			const arr = byKey.get(groupKeyOf(n, groupBy));
			if (arr) arr.push(n);
			else byKey.set(groupKeyOf(n, groupBy), [n]);
		}
		const { titles } = this;
		for (const [key, members] of byKey) {
			const b = groupBounds(members.filter(isPlaced), ENCLOSURE_PAD, this.deps.extentOf);
			if (!b) continue;
			const title = valueAt(titles, key, "the group titles");
			let e = this.enclosuresMap.get(key);
			if (!e) {
				e = this.createEnclosure(T, key, title);
				this.enclosuresMap.set(key, e);
				for (const o of [e.box, e.edges, e.label.object]) this.enclosureGroup.add(o);
			} else e.label.text = title; // a party's name that arrives later retitles its box
			e.box.position.set(b.cx, b.cy, b.cz);
			e.box.scale.set(b.sx, b.sy, b.sz);
			e.edges.position.set(b.cx, b.cy, b.cz);
			e.edges.scale.set(b.sx, b.sy, b.sz);
			// The title stands on the box's corner at the screen's upper left, where the view starts: a point ON the box, so it moves
			// with its group, and it faces the camera, so the text always reads.
			const corner = titleCorner(b, this.deps.screenAxes());
			e.label.object.position.set(corner.x, corner.y, corner.z);
		}
		for (const key of this.enclosuresMap.keys()) if (!byKey.has(key)) this.letGo(key);
		this.deps.applyEnclosureFocus(); // enclosures created this pass adopt the active dim state
	}

	/** The area titles, which the scene turns to the camera each frame. */
	labels(): Iterable<DrawnLabel> {
		return [...this.enclosuresMap.values(), ...this.goingOut].map((e) => e.label);
	}

	/** Teardown: drop the boxes + the shared geometries (the component's overlays already disposed their own copies). */
	dispose(): void {
		this.clearEnclosures();
		this.deps.light.end();
		for (const unit of Object.values(this.unit ?? {})) for (const geometry of [unit.solid, unit.edges]) geometry.dispose();
		this.unit = undefined;
	}
}

/** A scene object as its release reads it: its parts and its parent. */
type TReleasable = { children?: unknown[]; parent?: { remove?(child: unknown): void } | null };
/** A part as its release reads it: its geometry, its material, and its own release. */
type TPart = TReleasable & { geometry?: Partial<Disposable>; material?: Partial<Disposable> & { map?: Partial<Disposable> | null }; dispose?: () => void };

/** Detaches a group from its parent and releases each of its parts, and theirs: each material once with its picture, each label's text, and
 *  each geometry where the group owns it. Parts may share one material. */
export function disposeGroup(group: TReleasable, ownsGeometry: boolean): void {
	const released = new Set<unknown>();
	const release = (node: TReleasable): void => {
		if (node.children !== undefined)
			for (const child of [...node.children] as TPart[]) {
				release(child);
				if (ownsGeometry) child.geometry?.dispose?.();
				if (child.material !== undefined && !released.has(child.material)) {
					released.add(child.material);
					child.material.map?.dispose?.();
					child.material.dispose?.();
				}
				child.dispose?.(); // a troika label owns its text's geometry
			}
	};
	release(group);
	group.parent?.remove?.(group);
}
