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
import type { LabelVisual } from "../domains/graph-types.js";
import { markColors, type TMarkColors, type TScenePalette } from "./scene-theme.js";
import type { TTextAnchor } from "./troika-label.js";

type V3 = { x: number; y: number; z: number; set(x: number, y: number, z: number): void };
type Obj3D = { position: V3; scale: V3; renderOrder: number; add(o: Obj3D): void };
type Mat = { depthTest: boolean; depthWrite: boolean };
type SpriteObj = Obj3D & { center: { set(x: number, y: number): void }; material: Mat };
/** The slice of THREE the shapes construct (the scene's own AFRAME.THREE at runtime, a stub in tests). */
export type ShapeThree = {
	Mesh: new (geometry: unknown, material: unknown) => Obj3D;
	BoxGeometry: new (w: number, h: number, d: number) => unknown;
	MeshBasicMaterial: new (params: Record<string, unknown>) => unknown;
	Sprite: new (material: unknown) => SpriteObj;
	SpriteMaterial: new (params: Record<string, unknown>) => unknown;
	CanvasTexture: new (canvas: unknown) => unknown;
	PlaneGeometry: new (w: number, h: number) => TTurnable<unknown>;
	DoubleSide: number;
	EdgesGeometry: new (geometry: unknown) => unknown;
	LineSegments: new (geometry: unknown, material: unknown) => Obj3D & { rotation: V3 };
	LineBasicMaterial: new (params: Record<string, unknown>) => unknown;
};
/** A plane geometry that turns about y, as THREE's does, returning itself. */
type TTurnable<G> = { rotateY(angle: number): G };

/** Returns the face a lane view's camera looks at, `w` long along time (z) and `h` tall: a plane turned from x onto z. A bar and a
 *  group's box in a lane view are drawn as this face alone, since a box's side faces would show past its outline. */
export const laneFace = <G>(three: { PlaneGeometry: new (w: number, h: number) => TTurnable<G> }, w: number, h: number): G => new three.PlaneGeometry(w, h).rotateY(Math.PI / 2);

/** A mark's label: its text, its height in world units, its text and plate colours, where it stands against its position, and the render
 *  orders of its plate and its text. */
export type TMarkLabel = {
	text: string;
	height: number;
	colors: Pick<TMarkColors, "text" | "plate">;
	anchor: TTextAnchor;
	renderOrder: { plate: number; text: number };
	/** Places the label against its mark, each time its text is measured. */
	measured: (label: LabelVisual) => void;
};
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

/** What a mark paints: its object, and the labels the scene turns to the camera each frame. */
type TPainted = { object: Obj3D; labels: LabelVisual[] };

/** How a mark's parts layer over its render order: its fill, then its one outline, then its label's plate, then its text, so the text
 *  is drawn on its plate over the fill whatever their depth order, as a focus pop that scales the mark toward the camera changes it. */
export const MARK_LAYER = { fill: 0, outline: 1, plate: 2, text: 3 } as const;

/** Returns the half-extents of the mark `mark` draws for the node `n`: a bar's height and half its time on the plane its outline is drawn
 *  on, and a chip's half-width and text height, which a billboard shows without depth. */
export const markHalfExtent = (mark: NodeMark, n: LayoutNode): THalfExtent =>
	mark.kind === "box" ? { rx: 0, ry: GANTT_BAR_H / 2, rz: Math.max(mark.zExtent ?? 0, GANTT_MIN_BAR_W) / 2 } : { rx: collideRadius(n), ry: chipTextHeight(n), rz: 0 };

/** Returns where a label starts along a mark's span of `length`, from the span's start: `inset` inside the span where the label's
 *  measured `width` fits, or `inset` past the span's end where it doesn't, so the label never crosses the mark's outline. */
export const labelStart = (length: number, width: number, inset: number): number => (width + 2 * inset <= length ? inset : length + inset);

/** A type-coloured duration bar spanning z by mark.zExtent, with one outline in the mark's border colour around the face the lane
 *  views look at, and a plain text label on its plate at its start face. Where the camera looks straight at the marks' plane, the
 *  bar is that face alone, since a box's side faces would show past its outline. */
export function boxShape(mark: NodeMark, d: NodeShapeDeps): TPainted {
	if (mark.zExtent === undefined) throw new Error(`boxShape: box mark ${mark.id} lacks the zExtent its presenter supplies (assertNodeMark)`);
	const zLen = Math.max(mark.zExtent, GANTT_MIN_BAR_W);
	const colors = markColors(d.palette, mark.color, mark.kind);
	// Time is the z axis: the bar spans z by its duration, GANTT_BAR_H tall on y (its lane).
	const face = laneFace(d.three, zLen, GANTT_BAR_H);
	const box = new d.three.Mesh(
		d.flat ? face : new d.three.BoxGeometry(GANTT_BAR_D, GANTT_BAR_H, zLen),
		new d.three.MeshBasicMaterial({ color: colors.fill, transparent: true, depthWrite: false, side: d.three.DoubleSide }),
	);
	box.renderOrder = d.renderOrder + MARK_LAYER.fill;
	// The outline gives a bar its shape where its fill is near the scene's colour, as a pale type colour or a monochrome bar is. It is
	// the one rectangle of the plane through the bar's middle that the lane views face, since the edges of the whole box drew its front
	// and back faces apart under perspective, as two outlines.
	const outline = new d.three.LineSegments(new d.three.EdgesGeometry(face), new d.three.LineBasicMaterial({ color: colors.outline, transparent: true, depthWrite: false }));
	outline.renderOrder = d.renderOrder + MARK_LAYER.outline;
	box.add(outline);
	if (!d.showLabel) return { object: box, labels: [] };
	// The label stands on its plate, so it reads over the bar's fill, its outline, its glow and the scene past the bar's end.
	// A sequence participant's name is an upright HEADER centred above its vertical lifeline (screen-up is earliest-z
	// there), as a sequence diagram reads. The label faces the camera, so the name stays legible from any orbit. A gantt row's
	// label reads along the bar from its start, or after its end where the bar is shorter than the name.
	const anchor: TTextAnchor = d.headerLabel ? { x: "center", y: "bottom" } : { x: "left", y: "middle" };
	const renderOrder = { plate: d.renderOrder + MARK_LAYER.plate, text: d.renderOrder + MARK_LAYER.text };
	const place = (l: LabelVisual) => l.object.position.set(0, 0, -zLen / 2 + (d.headerLabel ? 0 : labelStart(zLen, l.width, GANTT_LABEL_INSET)));
	const label = d.makeLabel({ text: mark.label, height: chipTextHeight(mark), colors, anchor, renderOrder, measured: place });
	place(label);
	box.add(label.object as unknown as Obj3D);
	return { object: box, labels: [label] };
}

/** How much of a faint lozenge's fill is drawn: a property the data doesn't use reads as present and unused. */
const FAINT_FILL = 0.35;

/** The merged ontology's Property (predicate) as an elongated diamond / lozenge: a solid token, the name centred, the
 *  ends drawn to points: a relation reads as a distinct SHAPE, not a chip. A canvas-textured billboard (always faces the
 *  camera, sized so the name matches a chip's text height). */
function lozengeShape(mark: NodeMark, d: NodeShapeDeps): TPainted {
	const T = d.three;
	const colors = markColors(d.palette, mark.color, mark.kind);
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
	ctx.fillStyle = colors.fill;
	ctx.fill();
	ctx.lineWidth = 2;
	ctx.strokeStyle = colors.outline;
	ctx.stroke();
	ctx.globalAlpha = 1;
	if (d.showLabel) {
		ctx.fillStyle = mark.faint ? d.palette.sceneText : colors.text;
		ctx.fillText(mark.label, w / 2, h / 2 + font * 0.05);
	}
	const sprite = new T.Sprite(new T.SpriteMaterial({ map: new T.CanvasTexture(canvas), transparent: true, depthTest: false, depthWrite: false }));
	const worldH = chipTextHeight(mark) * (h / font); // scale so the NAME renders at the same world height as a chip's text
	sprite.scale.set(worldH * (w / h), worldH, 1);
	sprite.center.set(0.5, 0.5);
	sprite.renderOrder = d.renderOrder;
	sprite.material.depthTest = false;
	sprite.material.depthWrite = false;
	return { object: sprite, labels: [] };
}

/** Translate a backend-neutral NodeMark into a polymorphic three.js object: one builder per kind. A chip is the scene's
 *  troika chip, and unimplemented kinds throw (fail-fast) rather than rendering an empty object. */
export function paintMarkScene(mark: NodeMark, d: NodeShapeDeps): TPainted {
	switch (mark.kind) {
		case "chip":
		case "square":
			throw new Error(`polymorphic paint: a ${mark.kind} mark is a troika chip (makeTroikaChip), not a painted shape`);
		case "lozenge":
			return lozengeShape(mark, d);
		case "box":
			return boxShape(mark, d);
		case "image":
		case "mesh":
		case "marker":
			throw new Error(`polymorphic paint: mark kind "${mark.kind}" not implemented yet`);
		default:
			throw new Error(`polymorphic paint: unknown mark kind "${(mark as { kind: string }).kind}"`);
	}
}
