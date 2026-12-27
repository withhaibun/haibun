/// <reference path="./troika-three-text.d.ts" />
/**
 * troika draws every label of the graph (SH28): a chip's text and its type's initials, a bar's name, an edge's predicate, a group's title and a gantt date. Every label
 * shares ONE glyph atlas texture, so a label takes a bit of glyph geometry instead of a canvas raster and GPU texture upload of its own. troika's Text is a
 * Mesh (not a billboard) and its glyph alpha rides fillOpacity (a shared material.opacity doesn't affect it), so a label carries its own faceCamera and opacity.
 *
 * troika imports its own `three`; esbuild dedupes it to the scene's single super-three instance, so a label is an object in the A-Frame scene. The text builds async on troika's
 * worker (off the main thread): sync() kicks it off and its callback reports the measured text bounds.
 */
import { Text, configureTextBuilder } from "troika-three-text";
import type { TCarriedLabelFont } from "../../../domains/hydration.js";
import { UNCOVERED_FLAGS, coveredText, symbolFonts } from "../../../derivations/carried-label-font.js";
import type { LabelVisual, Obj3D } from "../domains/graph-types.js";
import { LABEL_PLATE_PAD } from "../derivations/layout-forces.js";

/** The font of a page's labels. A served page reads the font shu serves beside its bundle, and troika looks up a character
 *  that font lacks at `fallbacks`, an absolute address, since troika reads it in a worker. A page that carries a record of
 *  actuality opens from a file, where the two addresses don't resolve, so it holds the label font and the symbols' font as data URLs
 *  with the patterns of the characters each draws. */
type TLabelFonts = { font: string; fallbacks: string } | TCarriedLabelFont;

/** The patterns of the characters a page's carried fonts don't draw, and of the symbols its symbols' font draws, with that font, or
 *  undefined on a served page, whose site serves troika's lookup of each character the label font lacks. */
let carried: { uncovered: RegExp; symbols: { font: string; drawn: RegExp } } | undefined;

/** Sets the font of every label, so the page draws its labels without a font service (CA3D10). troika's configuration holds
 *  for the page, so the scene sets it before it draws a label. */
export function configureLabelFonts(fonts: TLabelFonts): void {
	const served = "fallbacks" in fonts;
	carried = served
		? undefined
		: { uncovered: new RegExp(fonts.uncovered, UNCOVERED_FLAGS), symbols: { font: fonts.symbols.font, drawn: new RegExp(fonts.symbols.drawn, UNCOVERED_FLAGS) } };
	configureTextBuilder(served ? { defaultFontURL: fonts.font, unicodeFontsURL: fonts.fallbacks } : { defaultFontURL: fonts.font });
}

/** Returns `content` as troika draws it: on a page that carries its fonts, with each character they don't draw replaced. */
const drawnText = (content: string): string => (carried === undefined ? content : coveredText(content, carried.uncovered));

/** Sets `t` to draw `drawn`, a text as `drawnText` returns it: on a page that carries its fonts, each symbol from the symbols' font. */
function drawInto(t: Text, drawn: string): void {
	t.text = drawn;
	if (carried !== undefined) t.styleRanges = symbolFonts(drawn, carried.symbols);
}

/** Where a label's text stands against its position. */
export type TTextAnchor = { x: "left" | "center" | "right"; y: "top" | "middle" | "bottom" };

/** A chip's text starts at the node's point, its top-left corner, and flows right and down, so the point stays visible
 *  against the axes. A centred anchor places the point inside the chip. */
export const CHIP_ANCHOR: TTextAnchor = { x: "left", y: "top" };
/** A chip on a lane view's lane starts at its point and is centred on the lane, as every mark of a row is. */
export const LANE_CHIP_ANCHOR: TTextAnchor = { x: "left", y: "middle" };

/** Returns troika's SDF text of `content` in `color`, `fontSize` world units tall, standing at `anchor` against its position,
 *  drawn over the scene without depth. */
function depthlessText(content: string, d: { fontSize: number; color: string; renderOrder: number; anchor: TTextAnchor }): Text {
	const t = new Text();
	drawInto(t, drawnText(content));
	t.fontSize = d.fontSize;
	t.color = d.color;
	t.anchorX = d.anchor.x;
	t.anchorY = d.anchor.y;
	t.renderOrder = d.renderOrder;
	const mat = t.material as { depthTest?: boolean; depthWrite?: boolean };
	mat.depthTest = false;
	mat.depthWrite = false;
	return t;
}

/** The outline that emphasises a label, in the label's own colour, as a share of its font size: troika reads one font, so
 *  weight is drawn rather than read from a bold face. */
const EMPHASIS_OUTLINE = "3%";

/** One unit plane shared by every plate, which scales it. */
let sharedPlane: unknown;

/** The slice of THREE a label's plate is built from. */
export type PlateThree = {
	Mesh: new (geometry: unknown, material: unknown) => Obj3D;
	PlaneGeometry: new (w: number, h: number) => unknown;
	MeshBasicMaterial: new (params: Record<string, unknown>) => { opacity: number };
};

/** A surface drawn behind a label's text in `color`, at `renderOrder`, so the text reads against it whatever is drawn under the label. */
export type TLabelPlate = { three: PlateThree; color: string; renderOrder: number };

/** Returns the size and centre of a label's plate, in the text's own space: its measured `textBounds` with a margin on every side. */
export function plateGeometry(textBounds: readonly [number, number, number, number], fontSize: number): { w: number; h: number; cx: number; cy: number } {
	const [minX, minY, maxX, maxY] = textBounds;
	const pad = fontSize * LABEL_PLATE_PAD;
	return { w: maxX - minX + 2 * pad, h: maxY - minY + 2 * pad, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2 };
}

/** The words of a name a label cut to its mark's width always keeps. */
export const LABEL_MIN_WORDS = 3;

/** The character a label that is cut to its mark's width ends with. */
export const LABEL_ELLIPSIS = "\u2026";

/** Returns how many leading characters of a laid-out text end within `fit` with an ellipsis `ellipsisWidth` wide after them: 0 where not
 *  even the ellipsis fits. `ends` holds each character's end, measured from the text's start. */
export const fittedLength = (ends: readonly number[], fit: number, ellipsisWidth: number): number => {
	const over = ends.findIndex((end) => end + ellipsisWidth > fit);
	return over === -1 ? ends.length : over;
};

/** Returns the end of each character of troika's laid-out text, measured from the text's start, from its caret positions (start, end,
 *  bottom and top of each character). */
const caretEnds = (carets: Float32Array): number[] => Array.from({ length: carets.length / 4 }, (_, i) => (carets[i * 4 + 1] ?? 0) - (carets[0] ?? 0));

/** Returns `drawn` cut to `length` characters, without a trailing space or half of a surrogate pair, followed by the ellipsis. */
const cutText = (drawn: string, length: number): string => {
	const kept = drawn.slice(0, /[\uD800-\uDBFF]/.test(drawn.charAt(length - 1)) ? length - 1 : length).trimEnd();
	return length <= 0 ? "" : `${kept}${drawnText(LABEL_ELLIPSIS)}`;
};

/** Returns how many characters of `text` its first `LABEL_MIN_WORDS` words end within: all of them where it holds no more words than that.
 *  A word holds a letter or a digit, so a mark before a name, such as a task's state, doesn't count as one. */
export const leastLength = (text: string): number => {
	const last = [...text.matchAll(/\S+/g)].filter(([word]) => /[\p{L}\p{N}]/u.test(word))[LABEL_MIN_WORDS - 1];
	return last === undefined ? text.length : last.index + last[0].length;
};

/** The width of the outline drawn around a label's glyphs in its `halo` colour, as a share of its font size. */
const HALO_OUTLINE = "15%";

/** A plain text label: troika's SDF text in `color`, `fontSize` world units tall, standing at `anchor` against its position,
 *  drawn over the scene without depth and not picked. `emphasis` draws it heavier, as a heading, or by the outline it states. A `plate` is drawn behind the text,
 *  sized to its measured bounds. A label given a `fit` stands on a mark that wide: where its measured text is wider, it is cut and ends
 *  with an ellipsis, measured again, and cut further until it is within `fit`, while `text` still returns the whole text. It keeps its first
 *  `LABEL_MIN_WORDS` words whatever the width, so on a narrow mark it runs past the mark. A `halo` outlines its glyphs in that colour, so
 *  the text reads where it runs past its mark onto the scene. The scene turns
 *  it to the camera each frame through `faceCamera`. `laidOut` runs once its measured text arrives, off the main thread, so a resting
 *  scene draws it. */
export function makeTroikaText(
	content: string,
	d: {
		fontSize: number;
		color: string;
		renderOrder: number;
		anchor: TTextAnchor;
		emphasis: boolean | string;
		laidOut: () => void;
		plate?: TLabelPlate;
		fit?: number | undefined;
		halo?: string;
		/** The height of a line in font size units, where the room the label takes is reserved for it. */
		lineHeight?: number;
	},
): LabelVisual {
	let shown = content;
	const t = depthlessText(content, d);
	if (d.lineHeight !== undefined) t.lineHeight = d.lineHeight;
	if (d.emphasis !== false) {
		t.outlineWidth = d.emphasis === true ? EMPHASIS_OUTLINE : d.emphasis;
		t.outlineColor = d.color;
	}
	let halo = d.halo;
	if (halo !== undefined) {
		t.outlineWidth = HALO_OUTLINE;
		t.outlineColor = halo;
	}
	const plate = d.plate === undefined ? undefined : platedBehind(t, d.plate);
	const measured = () => {
		const info = t.textRenderInfo;
		const ellipsis = drawnText(LABEL_ELLIPSIS);
		const cut = t.text.endsWith(ellipsis) ? t.text.length - ellipsis.length : undefined;
		const least = leastLength(drawnText(shown));
		if (d.fit !== undefined && info !== undefined && (cut ?? t.text.length) > least && info.blockBounds[2] - info.blockBounds[0] > d.fit) {
			// A text cut before ends with its ellipsis, whose measured width the next cut uses, and loses at least one more character.
			const ends = caretEnds(info.caretPositions);
			const ellipsisWidth = cut === undefined ? d.fontSize : (ends.at(-1) ?? 0) - (ends[cut - 1] ?? 0);
			const fitted = cut === undefined ? fittedLength(ends, d.fit, ellipsisWidth) : Math.min(fittedLength(ends.slice(0, cut), d.fit, ellipsisWidth), cut - 1);
			drawInto(t, cutText(t.text, Math.max(fitted, least)));
			t.sync(measured);
			return;
		}
		if (plate && info) {
			const g = t.text === "" ? { w: 0, h: 0, cx: 0, cy: 0 } : plateGeometry(info.blockBounds, d.fontSize);
			plate.mesh.scale.set(g.w, g.h, 1);
			plate.mesh.position.set(g.cx, g.cy, 0);
		}
		d.laidOut();
	};
	t.sync(measured);
	return {
		object: t as unknown as Obj3D,
		get text() {
			return shown;
		},
		set text(content: string) {
			if (content === shown) return;
			shown = content;
			drawInto(t, drawnText(content));
			t.sync(measured);
		},
		get color() {
			return String(t.color);
		},
		set color(color: string) {
			t.color = color;
			if (d.emphasis !== false) t.outlineColor = color;
		},
		get halo() {
			return halo;
		},
		set halo(color: string | undefined) {
			if (halo === undefined || color === undefined)
				throw new Error(`the label "${content}" was drawn ${halo === undefined ? "without" : "with"} a halo, and that can't be changed after the label is made`);
			halo = color;
			t.outlineColor = color;
		},
		get opacity() {
			return t.fillOpacity;
		},
		set opacity(o: number) {
			t.fillOpacity = o;
			t.outlineOpacity = o; // troika drives the glyph alpha from fill and outline, not the material
			if (plate) plate.material.opacity = o;
			t.visible = o > 0;
		},
		get bounds() {
			return t.textRenderInfo?.blockBounds;
		},
		faceCamera(q) {
			t.quaternion.copy(q);
		},
		dispose: () => t.dispose(),
	};
}

/** Adds `plate` to the text `t` as its child, so it follows the text's place, turn and scale. It is held at zero size until the text is measured. */
function platedBehind(t: Text, plate: TLabelPlate): { mesh: Obj3D; material: { opacity: number } } {
	if (!sharedPlane) sharedPlane = new plate.three.PlaneGeometry(1, 1);
	const material = new plate.three.MeshBasicMaterial({ color: plate.color, transparent: true, depthTest: false, depthWrite: false });
	const mesh = new plate.three.Mesh(sharedPlane, material);
	mesh.renderOrder = plate.renderOrder;
	mesh.scale.set(0, 0, 1);
	t.add(mesh);
	return { mesh, material };
}
