/**
 * The polymorphic PAINT of the marks that aren't chips: translates a backend-neutral NodeMark (produced by a per-@type
 * presenter) into a three.js object, one builder per mark kind, dispatched by paintMarkScene. A chip (an instance, or a
 * schema Class's square token) is a troika chip the scene builds (`makeTroikaChip`). The mark carries the semantics (kind,
 * label, colour, box length); the deps carry only the medium config (the THREE namespace, a label factory, the theme text
 * colour, the rendering order), all injected so the geometry, positions and dimensions, is unit-tested with a recording
 * stub, not a GPU.
 */
import type { NodeMark } from "../domains/graph-scene.js";
import { GANTT_BAR_H, GANTT_BAR_D, GANTT_MIN_BAR_W, GANTT_LABEL_INSET } from "../derivations/gantt-layout.js";
import { chipTextHeight, collideRadius, type LayoutNode } from "../derivations/layout-forces.js";
import type { THalfExtent } from "../derivations/grouping.js";
import type { LabelVisual, TLitMark, TPlaneExtent } from "../domains/graph-types.js";
import { markColors, type TMarkColors, type TScenePalette } from "./scene-theme.js";
import type { TTextAnchor } from "./troika-label.js";

type V3 = { x: number; y: number; z: number; set(x: number, y: number, z: number): void };
type Obj3D = { position: V3; scale: V3; renderOrder: number; add(o: Obj3D): void };
type Mat = TLitMark & { depthTest: boolean; depthWrite: boolean };
type SpriteObj = Obj3D & { center: { set(x: number, y: number): void }; material: Mat };
/** The slice of THREE the shapes construct (the scene's own AFRAME.THREE at runtime, a stub in tests). */
export type ShapeThree = {
	Mesh: new (geometry: unknown, material: unknown) => Obj3D;
	BoxGeometry: new (w: number, h: number, d: number) => unknown;
	MeshBasicMaterial: new (params: Record<string, unknown>) => TColored;
	Sprite: new (material: unknown) => SpriteObj;
	SpriteMaterial: new (params: Record<string, unknown>) => unknown;
	CanvasTexture: new (canvas: unknown) => { needsUpdate: boolean };
	PlaneGeometry: new (w: number, h: number) => TTurnable<unknown>;
	Shape: new () => { moveTo(x: number, y: number): void; lineTo(x: number, y: number): void };
	ShapeGeometry: new (shapes: readonly unknown[]) => TTurnable<unknown>;
	DoubleSide: number;
	EdgesGeometry: new (geometry: unknown) => unknown;
	LineSegments: new (geometry: unknown, material: unknown) => Obj3D & { rotation: V3 };
	LineBasicMaterial: new (params: Record<string, unknown>) => TColored;
};
/** A material whose colour a highlight sets, and whose opacity its mark's light. */
type TColored = TLitMark & { color: { set(css: string): void } };
/** A plane geometry that turns about y, as THREE's does, returning itself. */
type TTurnable<G> = { rotateY(angle: number): G };

/** Returns the face a lane view's camera looks at, `w` long along time (z) and `h` tall: a plane turned from x onto z. A bar and a
 *  group's box in a lane view are drawn as this face alone, since a box's side faces would show past its outline. */
export const laneFace = <G>(three: { PlaneGeometry: new (w: number, h: number) => TTurnable<G> }, w: number, h: number): G => new three.PlaneGeometry(w, h).rotateY(Math.PI / 2);

/** A bar of a lane view: its offset from its mark's place across the lanes (dy) and along time (dz), and its length. */
type TBarAt = { dy: number; dz: number; zLen: number };
/** Returns the face of every bar of `bars` as one geometry, so a mark drawn at several places is picked, coloured and dimmed as one. */
function barsFace(three: ShapeThree, bars: readonly TBarAt[]): unknown {
	const rects = bars.map(({ dy, dz, zLen }) => {
		// The turn onto the time axis takes x to -z.
		const [left, right, bottom, top] = [-dz - zLen / 2, -dz + zLen / 2, dy - GANTT_BAR_H / 2, dy + GANTT_BAR_H / 2];
		const rect = new three.Shape();
		rect.moveTo(left, bottom);
		for (const [x, y] of [
			[right, bottom],
			[right, top],
			[left, top],
			[left, bottom],
		] as const)
			rect.lineTo(x, y);
		return rect;
	});
	return new three.ShapeGeometry(rects).rotateY(Math.PI / 2);
}

/** A mark's label: its text, its height in world units, its text colour and its mark's fill, where it stands against its position, the
 *  render order of its text, and the width it is cut to on a mark with an extent, which a mark without one leaves undefined. */
export type TMarkLabel = { text: string; height: number; colors: Pick<TMarkColors, "text" | "fill">; anchor: TTextAnchor; renderOrder: number; fit: number | undefined };
export type NodeShapeDeps = {
	three: ShapeThree;
	/** Builds a plain text label on its plate. */
	makeLabel: (label: TMarkLabel) => LabelVisual;
	/** The colours and the typeface the scene draws with. */
	palette: TScenePalette;
	renderOrder: number;
	showLabel: boolean;
	headerLabel?: boolean; // a box mark's label stands upright, centred above the bar's start face: a sequence participant's name over its vertical lifeline
	/** The camera looks straight at the plane the marks lie on, so a bar is drawn as the one face it shows, without depth. */
	flat: boolean;
};

/** A painted mark: its object, its labels, the parts its light is drawn by (each material and label), its extent, the colours it was painted in, and the call that paints it in others. */
type TPainted = { object: Obj3D; labels: LabelVisual[]; lit: readonly TLitMark[]; shape: TPlaneExtent; colors: TMarkColors; recolor: (colors: TMarkColors) => void };
/** Returns the extent of a shape `width` wide and `height` tall centred on the mark's point. */
const centredShape = (width: number, height: number): TPlaneExtent => ({ right: [-width / 2, width / 2], up: [-height / 2, height / 2] });

/** The refusal for a mark kind that is a troika chip, which the scene builds rather than paints as a shape. */
export const unshapedMarkRefusal = (kind: string): string => `polymorphic paint: a ${kind} mark can't be painted as a shape. Build it with makeTroikaChip.`;

/** The refusal for a mark kind the paint doesn't implement yet. */
export const unimplementedMarkRefusal = (kind: string): string => `polymorphic paint: mark kind "${kind}" not implemented yet`;

/** How a mark's parts layer over its render order: its fill, then its one outline, then the plate a group's title stands on, then its
 *  text, so text is drawn over the fill whatever their depth order, as a focus pop that scales the mark toward the camera changes it. */
export const MARK_LAYER = { fill: 0, outline: 1, plate: 2, text: 3 } as const;

/** Returns the half-extents of the mark `mark` draws for the node `n`: a bar's height and half its time on the plane its outline is drawn
 *  on, and a chip's half-width and text height, which a billboard shows without depth. */
export const markHalfExtent = (mark: NodeMark, n: LayoutNode): THalfExtent =>
	mark.kind === "box" ? { rx: 0, ry: GANTT_BAR_H / 2, rz: Math.max(mark.zExtent ?? 0, GANTT_MIN_BAR_W) / 2 } : { rx: collideRadius(n), ry: chipTextHeight(n), rz: 0 };

/** A type-coloured duration bar spanning z by mark.zExtent, with one outline in the mark's border colour around the face the lane
 *  views look at, and its name from its start face, cut to its length, or to its first words where the bar is shorter than those. Where the camera
 *  looks straight at the marks' plane, the bar is that face alone, since a box's side faces would show past its outline. */
export function boxShape(mark: NodeMark, d: NodeShapeDeps): TPainted {
	if (mark.zExtent === undefined) throw new Error(`boxShape: box mark ${mark.id} has no zExtent. Its presenter must supply one, which assertNodeMark checks.`);
	const zLen = Math.max(mark.zExtent, GANTT_MIN_BAR_W);
	const own: TBarAt = { dy: 0, dz: 0, zLen };
	const bars = [own, ...(mark.repeats ?? []).map(({ dy, dz, zExtent }) => ({ dy, dz, zLen: Math.max(zExtent, GANTT_MIN_BAR_W) }))];
	const colors = markColors(d.palette, mark.color);
	// Time is the z axis: the bar spans z by its duration, GANTT_BAR_H tall on y (its lane).
	const face = bars.length === 1 ? laneFace(d.three, zLen, GANTT_BAR_H) : barsFace(d.three, bars);
	const fill = new d.three.MeshBasicMaterial({ color: colors.fill, transparent: true, depthWrite: false, side: d.three.DoubleSide });
	const box = new d.three.Mesh(d.flat ? face : new d.three.BoxGeometry(GANTT_BAR_D, GANTT_BAR_H, zLen), fill);
	box.renderOrder = d.renderOrder + MARK_LAYER.fill;
	// The outline gives a bar its shape where its fill is near the scene's colour, as a pale type colour or a monochrome bar is. It is
	// the one rectangle of the plane through the bar's middle that the lane views face, since the edges of the whole box drew its front
	// and back faces apart under perspective, as two outlines.
	const edge = new d.three.LineBasicMaterial({ color: colors.outline, transparent: true, depthWrite: false });
	const outline = new d.three.LineSegments(new d.three.EdgesGeometry(face), edge);
	outline.renderOrder = d.renderOrder + MARK_LAYER.outline;
	box.add(outline);
	const shape: TPlaneExtent = {
		right: [Math.min(...bars.map((bar) => bar.dz - bar.zLen / 2)), Math.max(...bars.map((bar) => bar.dz + bar.zLen / 2))],
		up: [Math.min(...bars.map(({ dy }) => dy)) - GANTT_BAR_H / 2, Math.max(...bars.map(({ dy }) => dy)) + GANTT_BAR_H / 2],
	};
	const labels: LabelVisual[] = [];
	const recolor = (next: TMarkColors): void => {
		fill.color.set(next.fill);
		edge.color.set(next.outline);
		// A label's halo is the fill it stands on, so a recoloured label keeps its text apart from the new fill.
		for (const label of labels) {
			label.color = next.text;
			if (label.halo !== undefined) label.halo = next.fill;
		}
	};
	if (!d.showLabel) return { object: box, labels, lit: [fill, edge], shape, colors, recolor };
	// A sequence participant's name is an upright HEADER centred above its vertical lifeline (screen-up is earliest-z
	// there), as a sequence diagram reads. The label faces the camera, so the name stays legible from any orbit. A gantt row's name
	// reads along its bar from the bar's start face and is cut to the bar's length. A bar too short for the name's first words keeps them,
	// past the bar's end, on the bar's own lane, which no other bar shares.
	const anchor: TTextAnchor = d.headerLabel ? { x: "center", y: "bottom" } : { x: "left", y: "middle" };
	const renderOrder = d.renderOrder + MARK_LAYER.text;
	const height = chipTextHeight(mark);
	for (const bar of bars) {
		const start = bar.dz - bar.zLen / 2;
		const name = d.headerLabel ? { z: start, fit: undefined } : { z: start + GANTT_LABEL_INSET, fit: Math.max(bar.zLen - 2 * GANTT_LABEL_INSET, 0) };
		const label = d.makeLabel({ text: mark.label, height, colors: { text: colors.text, fill: colors.fill }, anchor, renderOrder, fit: name.fit });
		label.object.position.set(0, bar.dy, name.z);
		box.add(label.object as unknown as Obj3D);
		labels.push(label);
	}
	return { object: box, labels, lit: [fill, edge, ...labels], shape, colors, recolor };
}

/** How much of a faint lozenge's fill is drawn: a property the data doesn't use reads as present and unused. */
const FAINT_FILL = 0.35;

/** The merged ontology's Property (predicate) as an elongated diamond / lozenge: a solid token, the name centred, the
 *  ends drawn to points: a relation reads as a distinct SHAPE, not a chip. A canvas-textured billboard (always faces the
 *  camera, sized so the name matches a chip's text height). */
function lozengeShape(mark: NodeMark, d: NodeShapeDeps): TPainted {
	const T = d.three;
	const colors = markColors(d.palette, mark.color);
	const font = 64; // canvas-space font; the sprite scale below maps the text back to chipTextHeight world units
	const canvas = document.createElement("canvas");
	const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
	ctx.font = `bold ${font}px ${d.palette.fontFamily}`;
	const padX = font * 0.35,
		padY = font * 0.22;
	const rectW = d.showLabel ? ctx.measureText(mark.label).width + 2 * padX : 0; // the flat middle that holds the name
	const h = font + 2 * padY;
	const cap = h * 0.55; // the pointed left/right ends: the "diamond"
	const w = rectW + 2 * cap;
	canvas.width = Math.ceil(w);
	canvas.height = Math.ceil(h);
	const paint = (painted: TMarkColors): void => {
		ctx.clearRect(0, 0, canvas.width, canvas.height);
		ctx.font = `bold ${font}px ${d.palette.fontFamily}`; // resizing the canvas reset the 2D context state
		ctx.textAlign = "center";
		ctx.textBaseline = "middle";
		ctx.beginPath();
		ctx.moveTo(0, h / 2);
		ctx.lineTo(cap, 0);
		ctx.lineTo(cap + rectW, 0);
		ctx.lineTo(w, h / 2);
		ctx.lineTo(cap + rectW, h);
		ctx.lineTo(cap, h);
		ctx.closePath();
		// A faint lozenge (a property the data doesn't use) fades its fill alone and writes its name in the scene's own text colour, so
		// the name holds its contrast against the scene in either theme where dark text on a faded fill would sink into a dark scene.
		ctx.globalAlpha = mark.faint ? FAINT_FILL : 1;
		ctx.fillStyle = painted.fill;
		ctx.fill();
		ctx.lineWidth = 2;
		ctx.strokeStyle = painted.outline;
		ctx.stroke();
		ctx.globalAlpha = 1;
		if (d.showLabel) {
			ctx.fillStyle = mark.faint ? d.palette.sceneText : painted.text;
			ctx.fillText(mark.label, w / 2, h / 2 + font * 0.05);
		}
	};
	paint(colors);
	const texture = new T.CanvasTexture(canvas);
	const recolor = (next: TMarkColors): void => {
		paint(next);
		texture.needsUpdate = true;
	};
	const sprite = new T.Sprite(new T.SpriteMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false }));
	const worldH = chipTextHeight(mark) * (h / font); // scale so the NAME renders at the same world height as a chip's text
	sprite.scale.set(worldH * (w / h), worldH, 1);
	sprite.center.set(0.5, 0.5);
	sprite.renderOrder = d.renderOrder;
	sprite.material.depthTest = false;
	sprite.material.depthWrite = false;
	return { object: sprite, labels: [], lit: [sprite.material], shape: centredShape(sprite.scale.x, sprite.scale.y), colors, recolor };
}

/** Translate a backend-neutral NodeMark into a polymorphic three.js object: one builder per kind. A chip is the scene's
 *  troika chip, and unimplemented kinds throw (fail-fast) rather than rendering an empty object. */
export function paintMarkScene(mark: NodeMark, d: NodeShapeDeps): TPainted {
	switch (mark.kind) {
		case "chip":
		case "square":
			throw new Error(unshapedMarkRefusal(mark.kind));
		case "lozenge":
			return lozengeShape(mark, d);
		case "box":
			return boxShape(mark, d);
		case "image":
		case "mesh":
		case "marker":
			throw new Error(unimplementedMarkRefusal(mark.kind));
		default:
			throw new Error(`polymorphic paint: unknown mark kind "${(mark as { kind: string }).kind}"`);
	}
}
