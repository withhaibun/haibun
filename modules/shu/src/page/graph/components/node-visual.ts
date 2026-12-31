/**
 * The visual of a graph node: a mark the node's type presents, painted for the scene. Every kind is the same thing: flat parts, which the scene's batches draw
 * (`SceneMarks`), and troika labels, which stand on the mark's own object. A chip (a record, a schema Class's square token, or the lozenge of a schema Property) faces the camera
 * and is sized by its measured text. A bar stands on the plane of the lanes, as long as its time.
 */
import type { NodeMark } from "../domains/graph-scene.js";
import type { NodeVisual, Obj3D, TPlaneExtent, TQuat4, TReach, XYZ } from "../domains/graph-types.js";
import { GANTT_BAR_H, GANTT_LABEL_INSET, GANTT_MIN_BAR_W } from "../derivations/gantt-layout.js";
import { depthAlong, groupOf } from "../derivations/draw-order.js";
import { type TBurn, swellAt } from "../derivations/highlight.js";
import { chipTextHeight } from "../derivations/layout-forces.js";
import { typeAvatar } from "../derivations/type-avatar.js";
import { NODE_RENDER_ORDER } from "../controllers/focus-controller.js";
import { AVATAR_PAD_X, avatarLeadX, chipGeometry, compactChipGeometry, glowOf, lozengeGeometry, type TQuad } from "./chip-geometry.js";
import { MARK_LAYER } from "./node-shapes.js";
import { InstancedVisual, SHAPE, type TDrawOrder, type TInstancedPart } from "./scene-marks.js";
import { highlightRecolor, markColors, type TMarkColors, type TScenePalette } from "./scene-theme.js";
import type { SceneLabel, SceneLabels } from "./scene-labels.js";
import { CHIP_ANCHOR, LANE_CHIP_ANCHOR, type TTextAnchor } from "./troika-label.js";

type NodeObject = Obj3D & { quaternion: TQuat4 & { copy(q: TQuat4): unknown } };
/** The slice of THREE a node's object is built from: three.js draws what a Group holds together, by the Group's order, and what a plain object holds among the whole scene. */
export type NodeThree = { Group: new () => NodeObject; Object3D: new () => NodeObject };

/** The turn from the camera's plane onto the plane of the lanes, whose right is later time (z) and whose up is y. */
export const LANE_PLANE: TQuat4 = { x: 0, y: -Math.SQRT1_2, z: 0, w: Math.SQRT1_2 };

/** Where a mark's glow stands over its render order, behind the mark. */
const GLOW_LAYER = -1;
/** How a chip's parts layer over its render order: its shape, which is drawn whole before the next chip's, so a chip on top hides all of one beneath it, then its text, then its initials. */
const CHIP_LAYER = { shape: 1, text: 2, initials: 3 } as const;

/** A flat part of a mark, whose look its visual changes. */
type TPart = Omit<TInstancedPart, "mark"> & {
	readonly layer: number;
	readonly mark: {
		position: XYZ;
		quaternion: TQuat4;
		scale: XYZ;
		offset: { x: number; y: number };
		k: { x: number; y: number };
		color: string;
		light: number;
		cap?: number;
		line?: number;
		soft?: boolean;
	};
	/** The share of the mark's light the part is drawn in. */
	readonly share: number;
};

/** The colour a mark's part takes of the mark's colours, and what it states besides. */
type TPartLook = { color: string; layer: number; share?: number; cap?: number; line?: number; soft?: boolean };

/** Where a mark was drawn last. */
type TDrawnAt = { at: XYZ; scale: XYZ; turn: TQuat4; order: number };

abstract class MarkVisual extends InstancedVisual implements NodeVisual {
	/** The multipliers of the object's scale that the mark's right and up take. */
	readonly #k = { x: 1, y: 1 };
	#light = 1;
	#glow: TPart | undefined;
	#shapes: readonly TPart[] = [];
	#drawnAt: TDrawnAt | undefined;
	/** The labels that stand on the mark, which its light also draws. */
	readonly labels: SceneLabel[] = [];
	/** The rectangles a pointer picks the mark by. */
	protected abstract readonly faces: readonly TQuad[];
	readonly #recolor: (on: boolean) => void;

	constructor(
		readonly object: NodeObject,
		readonly onLanes: boolean,
		private readonly look: { glow: string; colors: TMarkColors; highlighted: TMarkColors | undefined },
	) {
		super();
		this.#recolor = highlightRecolor(look.colors, look.highlighted, (colors) => {
			this.paint(colors);
			this.looksNew = true;
		});
	}

	/** Returns where the scene draws a part of the layer `layer` while the mark's object stands at `order`. */
	protected abstract orderOf(layer: number, order: number): TDrawOrder;

	/** Draws the parts and the labels in `colors`. */
	protected abstract paint(colors: TMarkColors): void;

	abstract faceCamera(q: TQuat4): void;
	abstract drawn(): TPlaneExtent;

	protected part({ x, y, w, h }: TQuad, { color, layer, share = 1, ...form }: TPartLook): TPart {
		const { position, quaternion } = this.object;
		const mark = {
			position,
			quaternion: this.onLanes ? LANE_PLANE : quaternion,
			scale: { x: w, y: h, z: 1 },
			offset: { x, y },
			k: this.#k,
			color,
			light: this.#light * share,
			...form,
		};
		return { mark, shape: SHAPE.flat, layer, share, order: this.orderOf(layer, this.object.renderOrder) };
	}

	/** Draws the mark as `shapes`, in place of what it was drawn as. */
	protected set shapes(shapes: readonly TPart[]) {
		this.#shapes = shapes;
		this.#glow = this.#burn && this.#glowPart(this.#burn);
		this.#compose();
	}

	#compose(): void {
		this.parts = this.#glow === undefined ? this.#shapes : [this.#glow, ...this.#shapes];
	}

	/** Returns the glow behind the mark's own face, undefined until the mark has one. */
	#glowPart({ intensity, color = this.look.glow }: TBurn): TPart | undefined {
		const [face] = this.faces;
		if (face === undefined) return undefined;
		const [{ x, y, w, h }, swell] = [glowOf(face), swellAt(intensity)];
		const glow = this.part({ x, y, w: w * swell, h: h * swell }, { color, layer: GLOW_LAYER, soft: true });
		glow.mark.light = intensity;
		return glow;
	}

	/** How the glow burns while the mark wears it. */
	#burn: TBurn | undefined;
	get hasHighlight(): boolean {
		return this.#burn !== undefined;
	}

	setHighlighted(on: boolean, burn: TBurn): void {
		this.#burn = on ? { ...this.#burn, ...burn } : undefined;
		const [was, glow] = [this.#glow, this.#burn && this.#glowPart(this.#burn)];
		this.#recolor(on);
		if (was !== undefined && glow !== undefined) {
			Object.assign(was.mark, glow.mark);
			this.looksNew = true;
		} else if (was !== glow) {
			this.#glow = glow;
			this.#compose();
		}
	}

	get opacity(): number {
		return this.#light;
	}

	set opacity(light: number) {
		this.#light = light;
		for (const { mark, share } of this.#shapes) mark.light = light * share;
		for (const label of this.labels) label.opacity = light;
		this.looksNew = true;
	}

	covers(right: number, up: number, k: number): boolean {
		const [x, y] = [this.onLanes ? right : right / k, up / k];
		return this.faces.some((face) => Math.abs(x - face.x) <= face.w / 2 && Math.abs(y - face.y) <= face.h / 2);
	}

	protected override settle(forward: XYZ): number {
		const { position: at, scale, quaternion: turn, renderOrder: order } = this.object;
		const was = this.#drawnAt;
		if (was === undefined || was.order !== order) {
			for (const part of this.#glow === undefined ? this.#shapes : [this.#glow, ...this.#shapes]) part.order = this.orderOf(part.layer, order);
			this.regroups = true;
		}
		if (was === undefined || !same(was.at, at) || !same(was.scale, scale) || (!this.onLanes && !(same(was.turn, turn) && was.turn.w === turn.w))) this.looksNew = true;
		if (was === undefined || this.looksNew || this.regroups) {
			[this.#k.x, this.#k.y] = [this.onLanes ? scale.z : scale.x, scale.y];
			this.#drawnAt = { at: { x: at.x, y: at.y, z: at.z }, scale: { x: scale.x, y: scale.y, z: scale.z }, turn: { x: turn.x, y: turn.y, z: turn.z, w: turn.w }, order };
		}
		return depthAlong(at, forward);
	}
}

const same = (a: XYZ, b: XYZ): boolean => a.x === b.x && a.y === b.y && a.z === b.z;

type TChipDeps = {
	fontSize: number; // world height of the glyphs
	renderOrder: number;
	colors: TMarkColors;
	badge: { surface: string; text: string }; // the avatar badge's surface and its initials, a contrasting pair of the theme's
	highlightColor: string; // the colour the active-node glow is drawn in when the chip wears one (setHighlighted)
	highlighted: TMarkColors | undefined; // the colours the chip takes while highlighted, where the palette states them (highlightRecolor)
	avatar?: string; // the type's initials, badged at the chip's leading edge; absent for a chip without a type to show
	showLabel: boolean; // false collapses the chip to a compact coloured marker centred on its point
	anchor: TTextAnchor; // where the chip's text stands against its point
	centred: boolean; // whether the chip's middle stands on its point, as a layout that places boxes places it
	/** A chip with pointed ends, centred on its point: a relation reads as a distinct SHAPE. A faint one fades its shape alone and writes its name in `text`, the scene's own text
	 *  colour, so the name holds its contrast against the scene in either theme where dark text on a faded fill would sink into a dark scene. */
	lozenge?: { faint: false } | { faint: true; text: string };
	labels: SceneLabels; // the scene's labels, which hold the chip's
};

/** The outline that gives a chip's text a crisp medium weight without clogging counters at small sizes. */
const CHIP_OUTLINE = "1%";
/** How much of a faint lozenge is drawn: a property the data doesn't use reads as present and unused. */
const FAINT_FILL = 0.35;
/** The width of a lozenge's outline, in its heights. */
const LOZENGE_LINE = 0.05;

/** A chip: a neutral theme-coloured interior behind an SDF text label, framed by a type-coloured border and leading avatar badge.
 *  The node's exact point sits at the chip's top-left corner (content flows right + down, so the point stays eyeball-able against
 *  the axes). The chip is drawn around what its text measures. */
export class ChipVisual extends MarkVisual {
	protected readonly faces: readonly TQuad[];
	/** The chip's body and its outer edge, as they are drawn. */
	readonly body: TQuad;
	readonly #border: TQuad;
	readonly #initials: SceneLabel | undefined;
	readonly #text: SceneLabel | undefined;
	readonly #parts: { fill: TPart; edge: TPart };

	constructor(
		label: string,
		three: NodeThree,
		private readonly d: TChipDeps,
	) {
		super(new three.Group(), false, { glow: d.highlightColor, colors: d.colors, highlighted: d.highlighted });
		this.object.renderOrder = d.renderOrder;
		const { fontSize, lozenge, colors, badge: badged } = d;
		const compactBadged = !d.showLabel && lozenge === undefined && d.avatar !== undefined;
		let geometry: ReturnType<typeof chipGeometry>;
		if (d.showLabel) {
			// The badge sets itself apart by its surface alone, a plain block beside the type-coloured body, so the initials keep
			// the label's own dark colour and don't need a second colour per type.
			this.#initials = d.avatar ? this.#write(d.avatar, badged.text, CHIP_LAYER.initials, fontSize * AVATAR_PAD_X) : undefined;
			const initials = this.#initials?.bounds;
			const leadX = initials === undefined ? 0 : avatarLeadX(initials[2] - initials[0], fontSize);
			this.#text = this.#write(label, lozenge?.faint ? lozenge.text : colors.text, CHIP_LAYER.text, leadX);
			const { bounds } = this.#text;
			geometry = lozenge === undefined ? chipGeometry(bounds, leadX, fontSize) : lozengeGeometry(bounds[2] - bounds[0], fontSize);
		} else if (lozenge === undefined && d.avatar !== undefined) {
			this.#initials = this.#write(d.avatar, badged.text, CHIP_LAYER.initials, 0, { x: "center", y: "middle" });
			const iw = this.#initials.bounds[2] - this.#initials.bounds[0];
			geometry = compactChipGeometry(fontSize, iw);
		} else geometry = lozenge === undefined ? compactChipGeometry(fontSize) : lozengeGeometry(undefined, fontSize);
		if (d.centred && d.showLabel && lozenge === undefined) geometry = this.#centre(geometry);
		const { body, border, badge, cap } = geometry;
		[this.faces, this.body, this.#border] = [[body], body, border];
		const [share, layer] = [lozenge?.faint ? FAINT_FILL : 1, CHIP_LAYER.shape];
		const edge = this.part(border, { color: colors.outline, layer, share, cap, ...(lozenge && { line: LOZENGE_LINE }) });
		// Unlabelled chips with type initials render as a centred badge; unbadged compact markers keep the outline colour on the body.
		const fill = this.part(body, { color: d.showLabel ? colors.fill : compactBadged ? badged.surface : colors.outline, layer, share, cap });
		this.#parts = { fill, edge };
		// A chip's edge is one part behind its body, which draws over its middle, leaving the hairline; a lozenge's is a line on it.
		this.shapes = lozenge ? [fill, edge] : [edge, fill, ...(badge === undefined ? [] : [this.part(badge, { color: badged.surface, layer })])];
	}

	/** Returns `geometry` with the middle of its body on the chip's point, and moves the chip's labels with it. */
	#centre({ body, border, badge, cap }: ReturnType<typeof chipGeometry>): ReturnType<typeof chipGeometry> {
		const moved = (quad: TQuad): TQuad => ({ ...quad, x: quad.x - body.x, y: quad.y - body.y });
		for (const label of this.labels) label.place({ x: label.at.x - body.x, y: label.at.y - body.y, z: label.at.z });
		return { body: moved(body), border: moved(border), ...(badge && { badge: moved(badge) }), cap };
	}

	#write(text: string, color: string, layer: number, x: number, anchor: TTextAnchor = this.d.anchor): SceneLabel {
		const { fontSize, renderOrder, labels } = this.d;
		const label = labels.label(text, {
			parent: this.object,
			at: { x, y: 0, z: 0 },
			fontSize,
			color,
			renderOrder: renderOrder + layer,
			anchor,
			emphasis: CHIP_OUTLINE,
			turns: false,
		});
		this.labels.push(label);
		return label;
	}

	protected override orderOf(layer: number, order: number): TDrawOrder {
		return { group: groupOf(this.onLanes, order), within: this.d.renderOrder + layer };
	}

	protected override paint(colors: TMarkColors): void {
		const { fill, outline, text } = colors;
		if (!this.d.showLabel && this.d.lozenge === undefined && this.#initials !== undefined) {
			const resting = colors === this.d.colors;
			this.#parts.fill.mark.color = resting ? this.d.badge.surface : fill;
			this.#parts.edge.mark.color = outline;
			this.#initials.color = resting ? this.d.badge.text : text;
			return;
		}
		[this.#parts.fill.mark.color, this.#parts.edge.mark.color] = [fill, outline];
		if (this.#text !== undefined && !this.d.lozenge?.faint) this.#text.color = text;
	}

	/** Turns the chip, and its text with it, to the camera. */
	faceCamera(q: TQuat4): void {
		this.object.quaternion.copy(q);
	}

	drawn(): TPlaneExtent {
		return extentOf(this.#border);
	}
}

const extentOf = ({ x, y, w, h }: TQuad): TPlaneExtent => ({ right: [x - w / 2, x + w / 2], up: [y - h / 2, y + h / 2] });
const reach = (a: TReach, b: TReach): TReach => [Math.min(a[0], b[0]), Math.max(a[1], b[1])];
const joined = (a: TPlaneExtent, b: TPlaneExtent): TPlaneExtent => ({ right: reach(a.right, b.right), up: reach(a.up, b.up) });

type TBarDeps = { palette: TScenePalette; highlightColor: string; showLabel: boolean; headerLabel: boolean; labels: SceneLabels };

/** A type-coloured duration bar as long as its mark's time, with one outline a pixel wide. Its name runs from its start, cut to its length, or to its first words in a shorter bar.
 *  A mark that repeats is drawn as a bar at each place. */
export class BarVisual extends MarkVisual {
	protected readonly faces: readonly TQuad[];
	readonly #bars: ReadonlyArray<{ fill: TPart; edge: TPart }>;

	constructor(mark: NodeMark, three: NodeThree, d: TBarDeps) {
		if (mark.zExtent === undefined) throw new Error(`the bar of ${mark.id} has no zExtent. Its presenter must supply one, which assertNodeMark checks.`);
		const colors = markColors(d.palette, mark.color);
		super(new three.Object3D(), true, { glow: d.highlightColor, colors, highlighted: d.palette.highlighted });
		this.object.renderOrder = NODE_RENDER_ORDER;
		const places = [{ dy: 0, dz: 0, zExtent: mark.zExtent }, ...(mark.repeats ?? [])];
		this.faces = places.map(({ dy, dz, zExtent }) => ({ x: dz, y: dy, w: Math.max(zExtent, GANTT_MIN_BAR_W), h: GANTT_BAR_H }));
		// The outline gives a bar its shape where its fill is near the scene's colour, as a pale type colour or a monochrome bar is.
		this.#bars = this.faces.map((face) => ({
			fill: this.part(face, { color: colors.fill, layer: MARK_LAYER.fill }),
			edge: this.part(face, { color: colors.outline, layer: MARK_LAYER.outline, line: -1 }),
		}));
		this.shapes = this.#bars.flatMap(({ fill, edge }) => [fill, edge]);
		if (!d.showLabel) return;
		// A sequence participant's name is an upright HEADER centred above its vertical lifeline (screen-up is earliest-z
		// there), as a sequence diagram reads. The label faces the camera, so the name stays legible from any orbit. A gantt row's name
		// reads along its bar from the bar's start face and is cut to the bar's length. A bar too short for the name's first words keeps them,
		// past the bar's end, on the bar's own lane, which no other bar shares.
		const anchor: TTextAnchor = d.headerLabel ? { x: "center", y: "bottom" } : { x: "left", y: "middle" };
		for (const { x, y, w } of this.faces) {
			const name = d.headerLabel ? { inset: 0, fit: undefined } : { inset: GANTT_LABEL_INSET, fit: Math.max(w - 2 * GANTT_LABEL_INSET, 0) };
			const label = d.labels.label(mark.label, {
				parent: this.object,
				at: { x: 0, y, z: x - w / 2 + name.inset },
				turns: true,
				fontSize: chipTextHeight(mark),
				color: colors.text,
				renderOrder: NODE_RENDER_ORDER + MARK_LAYER.text,
				anchor,
				emphasis: false,
				...(name.fit !== undefined && { fit: name.fit }),
				halo: colors.fill, // the fill it stands on, so the text reads where it runs past the bar
			});
			this.labels.push(label);
		}
	}

	/** A bar's parts are drawn among the scene's objects by their own orders, under a group's title, and a focused bar's fill by the order the focus gives the bar. */
	protected override orderOf(layer: number, order: number): TDrawOrder {
		return { group: groupOf(this.onLanes, order), within: layer === MARK_LAYER.fill ? order : NODE_RENDER_ORDER + layer };
	}

	protected override paint({ fill, outline, text }: TMarkColors): void {
		for (const bar of this.#bars) [bar.fill.mark.color, bar.edge.mark.color] = [fill, outline];
		for (const label of this.labels) [label.color, label.halo] = [text, fill];
	}

	faceCamera(): void {
		// The bar stays on its lane, and the scene turns its names with every label that stands on its own.
	}

	/** What the bar and its names draw. A name reaches its bounds from where it stands on the plane of the lanes, whose right is z and whose up is y. */
	drawn(): TPlaneExtent {
		const names = this.labels.map(({ bounds, at }): TPlaneExtent => ({ right: [at.z + bounds[0], at.z + bounds[2]], up: [at.y + bounds[1], at.y + bounds[3]] }));
		return [...this.faces.map(extentOf), ...names].reduce(joined);
	}
}

/** What a node's visual reads of the scene. `highlightColor` is the glow's colour before the frame cycle reaches it, `headerLabel` stands a bar's name upright over its start,
 *  `flat` states that the view's marks stand on lanes, and `labels` are the scene's. */
export type TNodeLook = { palette: TScenePalette; highlightColor: string; showLabel: boolean; headerLabel: boolean; flat: boolean; centred: boolean; labels: SceneLabels };

/** The refusal for a mark kind the scene doesn't draw yet. */
export const unimplementedMarkRefusal = (kind: string): string => `the graph's scene doesn't draw a mark of the kind "${kind}" yet`;

/** Builds the visual of `mark`, labelled `chipLabel` where it is a chip. Every visual is built highlight-capable, and the focus pass glows the active node, so the highlight
 *  follows the selection without rebuilding an object. A drag-pin doesn't carry a highlight: a pin is a position the reader chose, and it persists across queries. */
export function nodeVisualOf(mark: NodeMark, chipLabel: string, three: NodeThree, look: TNodeLook): NodeVisual & InstancedVisual {
	const { palette, highlightColor, showLabel, headerLabel, flat, centred, labels } = look;
	if (mark.kind === "box") return new BarVisual(mark, three, { palette, highlightColor, showLabel, headerLabel, labels });
	const lozenge = mark.kind === "lozenge";
	// An image mark keeps its label chip beside the picture plane a spatial surface draws for it.
	if (!lozenge && mark.kind !== "chip" && mark.kind !== "square" && mark.kind !== "image") throw new Error(unimplementedMarkRefusal(mark.kind));
	return new ChipVisual(lozenge ? mark.label : chipLabel, three, {
		fontSize: chipTextHeight(mark),
		renderOrder: NODE_RENDER_ORDER,
		colors: markColors(palette, mark.color),
		badge: palette.badgeOf(mark.color),
		highlightColor,
		highlighted: palette.highlighted,
		showLabel,
		centred,
		labels,
		...(lozenge
			? { anchor: { x: "center", y: "middle" }, lozenge: mark.faint ? { faint: true, text: palette.sceneText } : { faint: false } }
			: { anchor: flat ? LANE_CHIP_ANCHOR : CHIP_ANCHOR, avatar: typeAvatar(mark.type) }),
	});
}
