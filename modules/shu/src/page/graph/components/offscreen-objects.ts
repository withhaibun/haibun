/**
 * OffscreenObjects: the marks of objects outside the picture, drawn in the scene's world space. The scene and the camera don't move. Each object
 * gets a chip at the picture's edge (`offscreen-layout.ts`), framed by a dashed outline and badged `~` before its type's initials, readable
 * on the screen whatever the zoom, and smaller the farther the object is from the picture. The objects may be joined to one record, such as the neighbours of a hovered record: then a dashed spoke on
 * each link's curve, labelled with its predicate, joins the chip to the record, and a count chip above the record states the neighbours past
 * `MAX_MARKED` outside the picture. An object may also stand alone, such as a followed record that the reader moved out of the picture. An object inside the picture is
 * drawn by the scene, so it isn't marked. Where the record is one the scene never draws, such as a search's node (`label`), its chip is drawn too, with
 * a link to every joined object inside the picture. The marks come and go by `derivations/presence.ts`: they shimmer before
 * they go, and the scene draws only while they move. Every chip can be picked (`pick`).
 */
import { HIT_REACH, offscreenHitAt, type TOffscreenHit, type TOffscreenTarget } from "../derivations/offscreen-hit.js";
import {
	drawnLinks,
	OFFSCREEN_CHIP_HEIGHT,
	offscreenChipWidth,
	placeOffscreen,
	type TOffscreenObject,
	type TOffscreenPlaced,
	type TOffscreenView,
} from "../derivations/offscreen-layout.js";
import { FULL_BURN } from "../derivations/highlight.js";
import { cameraBasis, ndcToClient, type TCanvasRect } from "../derivations/project.js";
import type { TRect } from "../machines/camera.js";
import type { TSceneCamera } from "../ports.js";
import { teleportStation } from "../derivations/teleport-transition.js";
import { typeAvatar } from "../derivations/type-avatar.js";
import { ABSENT, entering, goes, going, leaving, lightAt, presenceEnded, shareAt, type TPresence } from "../derivations/presence.js";
import { READABLE_LABEL_PX } from "../derivations/readable-labels.js";
import type { TWakeCause } from "../../../domains/graph-blips.js";
import type { NodeMark } from "../domains/graph-scene.js";
import type { FGNode, LabelVisual, Obj3D, XYZ } from "../domains/graph-types.js";
import { disposeGroup } from "./enclosure.js";
import { NODE_RENDER_ORDER } from "../controllers/focus-controller.js";
import { ChipVisual, type NodeThree } from "./node-visual.js";
import { CHIP_ANCHOR, makeTroikaText } from "./troika-label.js";
import type { TMarkColors } from "./scene-theme.js";

const OFFSCREEN_RENDER_ORDER = 800;
const CHIP_TEXT_HEIGHT = 3;
const PREDICATE_TEXT_HEIGHT = CHIP_TEXT_HEIGHT * 0.75;
/** The opacity of a chip, and of a spoke, that is fully present. */
const CHIP_OPACITY = 0.9;
const SPOKE_OPACITY = 0.85;
/** The dashes of spokes and chip frames, in world units. */
const DASH = { dashSize: 1.8, gapSize: 1 } as const;
/** The space between a chip and its frame, and the frame's depth in front of the chip, in world units. */
const FRAME_PAD = 0.35;
const FRAME_DEPTH = 0.05;
/** The share of the chip's text height that the chip's text starts in from its point. */
const CHIP_MARGIN = CHIP_TEXT_HEIGHT * 0.12;
/** The distance from the record up to the count chip, in chip heights. */
const COUNT_RISE = 2;
/** The share of its spoke past which a pointer on a spoke picks the object. */
const PICK_SPOKE_SHARE = 0.6;
/** The least size of the record's box and of a chip's box in the hit test, in client pixels, and none where the box is as drawn. */
const MIN_RECORD_PX = { width: 100, height: 32 } as const;
const MIN_CHIP_PX = { width: 80, height: 28 } as const;
const NO_LEAST = { width: 0, height: 0 } as const;
const VIRTUAL_BADGE = "~";

/** The point a chip's text starts from, for a chip of `w` × `h` drawn at `scale` with its middle at `at` in the camera's plane. The chip reaches
 *  `CHIP_MARGIN` past that point, to its left and above it. */
const textPointOf = (at: XYZ, w: number, h: number, scale: number, { right, up }: { right: XYZ; up: XYZ }): XYZ => {
	const [across, rise] = [(w / 2 - CHIP_MARGIN) * scale, (h / 2 - CHIP_MARGIN) * scale];
	return { x: at.x - right.x * across + up.x * rise, y: at.y - right.y * across + up.y * rise, z: at.z - right.z * across + up.z * rise };
};

export type OffscreenThree = NodeThree & {
	Vector3: new () => { set(x: number, y: number, z: number): void; project(camera: unknown): { x: number; y: number; z: number } };
	BufferGeometry: new () => { setAttribute(name: string, attr: unknown): void; dispose(): void };
	Float32BufferAttribute: new (array: number[], itemSize: number) => unknown;
	LineSegments: new (g: unknown, m: unknown) => Obj3D & { computeLineDistances(): void };
	LineDashedMaterial: new (opts: Record<string, unknown>) => { opacity: number; dispose(): void };
};

/** What to mark: the objects, and the record they are joined to where there is one. A record that the scene never
 *  draws states its words as `label`, and is drawn with the marks. */
export type TOffscreenContent = { record?: { node: FGNode & XYZ; label?: string }; objects: readonly TOffscreenObject[] };

/** What is marked, which the graph's reading states: the objects at the edge, and the record they are joined to. */
export type TOffscreenShown = { record?: string; objects: ReadonlySet<string> };

export type TOffscreenObjectsDeps = {
	three: () => OffscreenThree | undefined;
	camera: () => TSceneCamera | undefined;
	/** The canvas the picture is drawn on, in client pixels. */
	canvasRect: () => TCanvasRect | undefined;
	/** Returns what states whether the picture shows a node now. */
	picture: () => (id: string) => boolean;
	/** The world length of one client pixel at a point, null until the camera is ready. */
	worldPerPxAt: (pos: XYZ) => number | null;
	/** The point the camera looks at, from which objects that stand alone are placed. */
	aim: () => XYZ | undefined;
	/** What covers the picture, in client pixels, which the marks stand clear of. */
	covers: () => readonly TRect[];
	parent: () => Obj3D | undefined;
	clock: { now: () => number };
	/** Whether decorative motion may run now. */
	decorates: () => boolean;
	/** Whether the reader takes motion: without it the marks are there and gone at once. */
	moves: () => boolean;
	colors: () => { text: string; highlight: string; highlighted: TMarkColors | undefined; accent: string; badge: { surface: string; text: string } };
	markFor: (node: FGNode) => NodeMark;
	chipLabelOf: (node: FGNode, mark: NodeMark) => string;
	markDirty: (cause: TWakeCause) => void;
	/** Called where the marks change, so the graph's reading states them. */
	shownChanged: () => void;
};

type TMark = { placed: TOffscreenPlaced; visual: ChipVisual; corner: XYZ; size: { width: number; height: number }; predicate?: LabelVisual };

/** The shown marks: what they were drawn for, their group, the chip of a record the scene never draws, the labels to turn, and what to release. */
type TActive = {
	content: TOffscreenContent;
	view: TOffscreenView;
	group: Obj3D;
	marks: TMark[];
	recordChip: ChipVisual | undefined;
	faced: Array<ChipVisual | LabelVisual>;
	geometries: Array<{ dispose(): void }>;
	spokes: { opacity: number };
};

/** What the marks are about, by which a change of picture redraws them without their coming in again. */
const subjectOf = ({ record, objects }: TOffscreenContent): string => record?.node.id ?? objects.map(({ node }) => node.id).join(" ");

/** The marks of objects outside the picture, and the hit test of their chips and spokes. */
export class OffscreenObjects {
	#active: TActive | undefined;
	#presence: TPresence = ABSENT;
	/** Whether the marks come or go, which the scene draws. */
	#moving = false;

	constructor(private readonly deps: TOffscreenObjectsDeps) {}

	get shown(): TOffscreenShown | undefined {
		const active = this.#active;
		if (active === undefined) return undefined;
		const { record } = active.content;
		const joined = active.marks.some(({ placed }) => placed.spoke !== undefined);
		return { ...(record && joined && { record: record.node.id }), objects: new Set(active.marks.map(({ placed }) => placed.node.id)) };
	}

	get isVisible(): boolean {
		return this.#active !== undefined;
	}

	get moving(): boolean {
		return this.#moving;
	}

	/** The chips and labels to turn toward the camera. */
	labels(): ReadonlyArray<ChipVisual | LabelVisual> {
		return this.#active === undefined ? [] : this.#active.faced;
	}

	/** The chips, which the scene draws from instances. */
	visuals(): readonly ChipVisual[] {
		return this.labels().flatMap((label) => (label instanceof ChipVisual ? [label] : []));
	}

	/** Marks the objects of `content` that the picture leaves outside, and fades the marks in. Marks of the same record, or of the
	 *  same objects, stay as present as they are. Without an object outside the picture nothing shows, unless the record is one the scene never draws. */
	show(content: TOffscreenContent): void {
		const presence = this.#active !== undefined && subjectOf(this.#active.content) === subjectOf(content) ? this.#presence : ABSENT;
		this.#draw(content, entering(presence, this.deps.clock.now(), this.deps.moves()));
	}

	/** Draws the marks again for the picture and in the colours of the theme as they are now. */
	redraw(): void {
		if (this.#active !== undefined) this.#draw(this.#active.content, this.#presence);
	}

	/** Takes away the marks of what left the graph: those of each object that `holds` states isn't in it, or all where the record they are joined to isn't. */
	retain(holds: (id: string) => boolean): void {
		if (this.#active === undefined) return;
		const { record, objects } = this.#active.content;
		if (record !== undefined && record.label === undefined && !holds(record.node.id)) return this.hideImmediate();
		const held = objects.filter(({ node }) => holds(node.id));
		if (held.length < objects.length) this.#draw({ ...(record && { record }), objects: held }, this.#presence);
	}

	#draw(content: TOffscreenContent, presence: TPresence): void {
		this.hideImmediate();
		const { record, objects } = content;
		const [T, parent, from] = [this.deps.three(), this.deps.parent(), record?.node ?? this.deps.aim()];
		if (!T || !parent || !from) return;
		const view = this.#view(T, from);
		if (view === undefined) return;
		const { placed, more } = placeOffscreen(from, objects, view);
		if (placed.length === 0 && record?.label === undefined) return;
		const [colors, { unit, basis }] = [this.deps.colors(), view];
		const group = new T.Group();
		// A chip's frame is scaled with its chip, and a spoke isn't, so a spoke's dashes take the chips' scale themselves.
		const dashed = (scale: number) =>
			new T.LineDashedMaterial({
				color: colors.accent,
				dashSize: DASH.dashSize * scale,
				gapSize: DASH.gapSize * scale,
				transparent: true,
				opacity: SPOKE_OPACITY,
				depthWrite: false,
				depthTest: false,
			});
		const [frames, spokes] = [dashed(1), dashed(unit)];
		const geometries: Array<{ dispose(): void }> = [];
		const lines = (points: number[], material: unknown, renderOrder: number) => {
			const geometry = new T.BufferGeometry();
			geometries.push(geometry);
			const line = new T.LineSegments(geometry, material);
			const draw = (at: number[]): void => {
				geometry.setAttribute("position", new T.Float32BufferAttribute(at, 3));
				line.computeLineDistances();
			};
			draw(points);
			line.renderOrder = renderOrder;
			return { line, draw };
		};
		// A chip's frame surrounds its box: the estimate of its text's width until the measured text lands, then its
		// background's measured box.
		const frame = (w: number, h: number, cx: number, cy: number): number[] => {
			const [x1, x2, y1, y2, z] = [cx - w / 2 - FRAME_PAD, cx + w / 2 + FRAME_PAD, cy - h / 2 - FRAME_PAD, cy + h / 2 + FRAME_PAD, FRAME_DEPTH];
			return [x1, y2, z, x2, y2, z, x2, y2, z, x2, y1, z, x2, y1, z, x1, y1, z, x1, y1, z, x1, y2, z];
		};
		/** Draws a chip that reads `text`, `scale` world units to one of its own, with its middle at `at`. */
		const chip = (text: string, color: string, avatar: string, at: XYZ, scale: number) => {
			const [w, h] = [offscreenChipWidth(text), OFFSCREEN_CHIP_HEIGHT];
			const outline = lines(frame(w, h, w / 2 - CHIP_MARGIN, CHIP_MARGIN - h / 2), frames, OFFSCREEN_RENDER_ORDER + 1);
			const visual = new ChipVisual(text, T, {
				fontSize: CHIP_TEXT_HEIGHT,
				renderOrder: OFFSCREEN_RENDER_ORDER + 1,
				colors: { fill: color, text: colors.text, outline: colors.accent },
				badge: colors.badge,
				highlightColor: colors.highlight,
				highlighted: colors.highlighted,
				avatar,
				anchor: CHIP_ANCHOR,
				showLabel: true,
				laidOut: () => {
					const { body } = visual;
					if (body !== undefined) outline.draw(frame(body.w, body.h, body.x, body.y));
					this.deps.markDirty("label");
				},
			});
			visual.object.add?.(outline.line);
			visual.object.scale.set(scale, scale, scale);
			visual.object.renderOrder = OFFSCREEN_RENDER_ORDER; // the renderer orders a group before what it holds, so without it the chip is drawn beneath the scene's own
			const size = { width: w * scale, height: h * scale };
			const corner = textPointOf(at, w, h, scale, basis);
			visual.object.position.set(corner.x, corner.y, corner.z);
			group.add?.(visual.object);
			return { visual, corner, size };
		};
		const marks = placed.map((p): TMark => {
			const mark = this.deps.markFor(p.node);
			const drawn = chip(this.deps.chipLabelOf(p.node, mark), mark.color, `${VIRTUAL_BADGE}${typeAvatar(mark.type)}`, p.pos, unit * p.scale);
			if (p.spoke === undefined) return { placed: p, ...drawn };
			const predicate = makeTroikaText(p.spoke.predicate, {
				fontSize: PREDICATE_TEXT_HEIGHT,
				color: colors.accent,
				renderOrder: OFFSCREEN_RENDER_ORDER + 2,
				anchor: { x: "center", y: "middle" },
				emphasis: false,
				laidOut: () => this.deps.markDirty("label"),
			});
			predicate.object.scale.set(unit, unit, unit);
			group.add?.(predicate.object);
			return { placed: p, ...drawn, predicate };
		});
		// The spokes, and the links of a record the scene never draws, share one dashed line, and each run drops its first point so segments don't double.
		const runOf = (s: XYZ[]): number[] => s.slice(1).flatMap((b, i) => [s[i], b].flatMap((p) => (p === undefined ? [] : [p.x, p.y, p.z])));
		const runs = [...placed.flatMap(({ spoke }) => (spoke ? [spoke.points] : [])), ...(record?.label === undefined ? [] : drawnLinks(from, objects, view))];
		// A spoke is drawn behind the marks, as an edge is, so it doesn't cross a bar's text.
		if (runs.length > 0) group.add?.(lines(runs.flatMap(runOf), spokes, NODE_RENDER_ORDER - 1).line);
		const recordChip = record?.label === undefined ? undefined : chip(record.label, colors.accent, VIRTUAL_BADGE, from, 1).visual;
		const rise = OFFSCREEN_CHIP_HEIGHT * COUNT_RISE * unit;
		const above = { x: from.x + basis.up.x * rise, y: from.y + basis.up.y * rise, z: from.z + basis.up.z * rise };
		const counted = more > 0 ? [chip(`+${more}`, colors.accent, VIRTUAL_BADGE, above, unit).visual] : [];
		const faced = [...marks.flatMap(({ visual, predicate }) => (predicate ? [visual, predicate] : [visual])), ...counted, ...(recordChip ? [recordChip] : [])];
		this.#active = { content, view, group, marks, recordChip, faced, geometries, spokes };
		parent.add?.(group);
		this.deps.shownChanged();
		this.#become(presence);
		this.tick();
	}

	/** Fades the marks out; they are released once they are gone. */
	hide(): void {
		this.#become(going(this.#presence, this.deps.clock.now(), this.deps.moves()));
	}

	/** The marks are about to go: they shimmer for `EFFECT_MS.leaves` and then fade out, unless they are kept. */
	leave(): void {
		this.#become(leaving(this.#presence, this.deps.clock.now(), this.deps.moves()));
	}

	/** Keeps the marks, which are about to go or fade out, from what they are now. */
	keep(): void {
		this.#become(entering(this.#presence, this.deps.clock.now(), this.deps.moves()));
	}

	/** Draws each chip and label as present as the marks are now, and releases the marks once they are gone. */
	tick(): void {
		const active = this.#active;
		if (active === undefined) return;
		const [now, moves] = [this.deps.clock.now(), this.deps.moves()];
		const [share, light] = [shareAt(this.#presence, now, moves), lightAt(this.#presence, now, this.deps.decorates())];
		for (const { placed, visual, corner, predicate } of active.marks) {
			const chip = teleportStation(placed.node, corner, share);
			visual.object.position.set(chip.pos.x, chip.pos.y, chip.pos.z);
			visual.opacity = chip.opacity * CHIP_OPACITY * light;
			if (predicate === undefined || placed.spoke === undefined) continue;
			const label = teleportStation(placed.node, placed.spoke.predicatePos, share);
			predicate.object.position.set(label.pos.x, label.pos.y, label.pos.z);
			predicate.opacity = label.opacity * light;
		}
		if (active.recordChip) active.recordChip.opacity = share * light * CHIP_OPACITY;
		active.spokes.opacity = share * light * SPOKE_OPACITY;
		this.#moving = !presenceEnded(this.#presence, now, moves);
		if (!this.#moving && this.#presence.to === 0) this.hideImmediate();
	}

	/** Releases the marks at once. */
	hideImmediate(): void {
		const active = this.#active;
		if (active === undefined) return;
		disposeGroup(active.group, false);
		for (const geometry of active.geometries) geometry.dispose();
		this.#active = undefined;
		[this.#presence, this.#moving] = [ABSENT, false];
		this.deps.shownChanged();
	}

	/** Returns the pixels that the chip of each mark covers, which other marks stand clear of: none once the marks fade out. */
	chips(): TRect[] {
		const [active, pixels] = [this.#active, this.#pixels()];
		if (active === undefined || goes(this.#presence) || pixels === undefined) return [];
		return active.marks.map((mark) => {
			const { x, y, width, height } = pixels.box(...this.#drawn(active.view, mark), NO_LEAST);
			return { left: x - width / 2, right: x + width / 2, top: y - height / 2, bottom: y + height / 2 };
		});
	}

	/** Returns the middle and the size of the chip of a mark: as drawn once its text is measured, and as estimated before. */
	#drawn({ basis: { right, up }, unit: smallest }: TOffscreenView, { placed, visual, corner, size }: TMark): [XYZ, { width: number; height: number }] {
		const drawn = visual.drawn();
		if (drawn === undefined) return [placed.pos, size];
		const unit = smallest * placed.scale;
		const [x, y] = [((drawn.right[0] + drawn.right[1]) / 2) * unit, ((drawn.up[0] + drawn.up[1]) / 2) * unit];
		const middle = { x: corner.x + right.x * x + up.x * y, y: corner.y + right.y * x + up.y * y, z: corner.z + right.z * x + up.z * y };
		return [middle, { width: (drawn.right[1] - drawn.right[0]) * unit, height: (drawn.up[1] - drawn.up[0]) * unit }];
	}

	/** Returns what reads a point of the scene in client pixels, and a box about one, at least as large as `least`. Undefined until the scene has a camera and a canvas. */
	#pixels() {
		const [T, camera, rect] = [this.deps.three(), this.deps.camera(), this.deps.canvasRect()];
		if (!T || !camera || !rect) return undefined;
		const v = new T.Vector3();
		const client = (p: XYZ) => {
			v.set(p.x, p.y, p.z);
			return ndcToClient(v.project(camera), rect);
		};
		const box = (at: XYZ, size: { width: number; height: number }, least: { width: number; height: number }) => {
			const perPx = this.deps.worldPerPxAt(at);
			const px = (world: number, min: number): number => (perPx === null ? min : Math.max(min, world / perPx));
			return { ...client(at), width: px(size.width, least.width), height: px(size.height, least.height) };
		};
		return { client, box };
	}

	/** Returns what of the marks the client point `pointer` hits, and lights the chip of an object it hits.
	 *  `reach` is how far the hit test reaches: "corridor" as a pointer travels from the record to a chip, which also hits the record, the spokes and
	 *  the space around a chip; "chips" the chips and the space around them; "exact" the chips alone, as they are drawn, as the pointer is on a node of the scene. */
	testPointer(pointer: { x: number; y: number }, reach: "corridor" | "chips" | "exact"): TOffscreenHit {
		const [active, pixels] = [this.#active, this.#pixels()];
		if (active === undefined || pixels === undefined) return { kind: "miss" };
		const targets = active.marks.map(
			(mark): TOffscreenTarget => ({
				id: mark.placed.node.id,
				box: pixels.box(...this.#drawn(active.view, mark), reach === "exact" ? NO_LEAST : MIN_CHIP_PX),
				spokePoints: reach === "corridor" ? (mark.placed.spoke?.points.map(pixels.client) ?? []) : [],
			}),
		);
		const { record } = active.content;
		const travelsFrom = reach === "corridor" && record !== undefined && record.label === undefined ? record.node : undefined;
		const recordBox = travelsFrom && pixels.box(travelsFrom, { width: offscreenChipWidth(travelsFrom.name), height: OFFSCREEN_CHIP_HEIGHT }, MIN_RECORD_PX);
		const hit = offscreenHitAt(pointer, recordBox, targets, reach === "exact" ? 0 : HIT_REACH.chipPadding);
		const lit = hit.kind === "chip" || hit.kind === "spoke" ? hit.objectId : undefined;
		for (const { placed, visual } of active.marks) visual.setHighlighted(placed.node.id === lit, FULL_BURN);
		this.deps.markDirty("offscreen");
		return hit;
	}

	/** Returns the object whose chip, or whose spoke past `PICK_SPOKE_SHARE`, the client point `pointer` hits within `reach`. */
	pick(...at: Parameters<OffscreenObjects["testPointer"]>): FGNode | undefined {
		const hit = this.testPointer(...at);
		const picked = hit.kind === "chip" || (hit.kind === "spoke" && hit.t > PICK_SPOKE_SHARE) ? hit.objectId : undefined;
		return this.#active?.marks.find(({ placed }) => placed.node.id === picked)?.placed.node;
	}

	#become(presence: TPresence): void {
		if (this.#active === undefined || presence === this.#presence) return;
		[this.#presence, this.#moving] = [presence, true];
		this.deps.markDirty("offscreen");
	}

	/** Returns the picture as the layout reads it at `from`, undefined until the camera is ready. */
	#view(T: OffscreenThree, from: XYZ): TOffscreenView | undefined {
		const [camera, rect] = [this.deps.camera(), this.deps.canvasRect()];
		if (camera === undefined || rect === undefined) return undefined;
		camera.updateMatrixWorld?.(true);
		const [perPx, matrix] = [this.deps.worldPerPxAt(from), camera.matrixWorld];
		if (perPx === null || matrix === undefined) return undefined;
		const v = new T.Vector3();
		const project = (p: XYZ) => {
			v.set(p.x, p.y, p.z);
			const ndc = v.project(camera);
			return { x: ndc.x, y: ndc.y, inFront: Math.abs(ndc.z) < 1 };
		};
		const half = { width: (rect.width / 2) * perPx, height: (rect.height / 2) * perPx };
		const [midX, midY] = [rect.left + rect.width / 2, rect.top + rect.height / 2];
		const covers = this.deps
			.covers()
			.map(({ left, right, top, bottom }) => ({
				sx: ((left + right) / 2 - midX) * perPx,
				sy: (midY - (top + bottom) / 2) * perPx,
				w: (right - left) * perPx,
				h: (bottom - top) * perPx,
			}));
		return { basis: cameraBasis(matrix.elements), project, shows: this.deps.picture(), half, covers, unit: (READABLE_LABEL_PX * perPx) / CHIP_TEXT_HEIGHT };
	}
}
