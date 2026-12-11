import { describe, it, expect, vi, afterEach } from "vitest";
import { paintMarkScene, boxShape, MARK_LAYER, type NodeShapeDeps, type ShapeThree, type TMarkLabel } from "./node-shapes.js";
import { INITIAL_PALETTE, markColors } from "./scene-theme.js";
import type { LabelVisual } from "../domains/graph-types.js";
import type { NodeMark } from "../domains/graph-scene.js";
import { GANTT_BAR_H, GANTT_BAR_D, GANTT_MIN_BAR_W, GANTT_LABEL_INSET } from "../derivations/gantt-layout.js";

const chipMark = (over: Partial<NodeMark> = {}): NodeMark => ({ id: "a", type: "Person", kind: "chip", label: "Alice", color: "colour:Person", role: { kind: "free" }, ...over });
const boxMark = (zExtent: number, over: Partial<NodeMark> = {}): NodeMark => ({
	id: "t1",
	type: "Task",
	kind: "box",
	label: "Design",
	color: "colour:Task",
	zExtent,
	role: { kind: "time", start: 0, end: 1 },
	...over,
});

// Recording stubs for THREE and the label factory: a 3D object is just numbers, so the paint's geometry (box dimensions,
// child offsets, colours) is asserted without a GPU. The scene injects the real AFRAME.THREE and makeTroikaText at runtime.
type RecBox = { geometry: { w: number; h: number; d?: number; turnedY?: number }; material: { color: string }; renderOrder: number; children: unknown[] };
type RecOutline = { geometry: { of: { w: number; h: number; turnedY: number } }; material: { color: string }; renderOrder: number };
type RecLabel = LabelVisual & Pick<TMarkLabel, "anchor" | "height" | "colors" | "renderOrder" | "fit"> & { width: number };

const v3 = () => {
	const v = {
		x: 0,
		y: 0,
		z: 0,
		set: (x: number, y: number, z: number) => {
			v.x = x;
			v.y = y;
			v.z = z;
		},
	};
	return v;
};

const harness = (): { deps: NodeShapeDeps; labels: RecLabel[] } => {
	const labels: RecLabel[] = [];
	// A canvas whose typeface draws one em per character, so a name measures its length times the height its label stands at.
	const measuring = { font: "", measureText: (text: string) => ({ width: text.length * Number(measuring.font.match(/(\d+(?:\.\d+)?)px/)?.[1] ?? 0) }) };
	vi.stubGlobal("document", { createElement: () => ({ width: 0, height: 0, getContext: () => measuring }) });
	const makeLabel = ({ text, height, colors, anchor, renderOrder, fit }: TMarkLabel): LabelVisual => {
		const label: RecLabel = {
			object: { position: v3(), scale: v3(), renderOrder },
			text,
			color: colors.text,
			opacity: 1,
			width: 0,
			faceCamera: () => undefined,
			dispose: () => undefined,
			anchor,
			height,
			colors,
			renderOrder,
			fit,
		};
		labels.push(label);
		return label;
	};
	class BoxGeometry {
		constructor(
			public w: number,
			public h: number,
			public d: number,
		) {}
	}
	class MeshBasicMaterial {
		constructor(public params: Record<string, unknown>) {}
	}
	class Mesh {
		position = v3();
		scale = v3();
		renderOrder = 0;
		children: unknown[] = [];
		material: { color: string };
		geometry: { w: number; h: number; d: number };
		constructor(geometry: BoxGeometry, material: MeshBasicMaterial) {
			this.geometry = geometry;
			this.material = { color: String(material.params.color) };
		}
		add(o: unknown): void {
			this.children.push(o);
		}
	}
	class Sprite {
		scale = { set: () => undefined };
		center = { set: () => undefined };
		renderOrder = 0;
		constructor(public material: Record<string, unknown>) {}
	}
	class SpriteMaterial {
		constructor(public params: Record<string, unknown>) {}
	}
	class CanvasTexture {}
	class PlaneGeometry {
		turnedY = 0;
		constructor(
			public w: number,
			public h: number,
		) {}
		rotateY(angle: number): PlaneGeometry {
			this.turnedY += angle;
			return this;
		}
	}
	class EdgesGeometry {
		constructor(public of: PlaneGeometry) {}
	}
	class LineSegments extends Mesh {}
	const three = {
		Mesh,
		BoxGeometry,
		MeshBasicMaterial,
		Sprite,
		SpriteMaterial,
		CanvasTexture,
		PlaneGeometry,
		EdgesGeometry,
		LineSegments,
		LineBasicMaterial: MeshBasicMaterial,
		DoubleSide: 2,
	} as unknown as ShapeThree;
	return {
		deps: {
			three,
			makeLabel,
			palette: { ...INITIAL_PALETTE, chipText: "#111", sceneText: "#eee", nodeBorder: "#ccc", background: "#000", fontFamily: "Theme Sans" },
			renderOrder: 20,
			showLabel: true,
			flat: false,
		},
		labels,
	};
};

afterEach(() => vi.unstubAllGlobals());

describe("polymorphic paint (mark → three.js geometry, GPU-free)", () => {
	it("boxShape spans z by mark.zExtent (time is the z axis), edged in the border colour, its label at the start face in the scene colour", () => {
		const { deps, labels } = harness();
		const painted = boxShape(boxMark(40), deps);
		const box = painted.object as unknown as RecBox;
		expect(box.geometry).toMatchObject({ w: GANTT_BAR_D, h: GANTT_BAR_H, d: 40 }); // depth (z) = duration; thin on x
		expect(box.material.color).toBe("colour:Task");
		const [label] = labels;
		expect(painted.labels).toEqual([label]); // the scene turns it to the camera
		const [outline] = box.children;
		expect(box.children).toEqual([outline, label?.object]);
		expect(label?.renderOrder, "the text is drawn over the fill and the outline").toBe(box.renderOrder + MARK_LAYER.text);
		expect(label?.object.position.z).toBe(-20 + GANTT_LABEL_INSET); // inset from the bar's start (earliest-z) face
		expect(label?.colors, "the swatch text colour, written on the bar's own fill").toEqual({ text: "#111" });
	});

	it("boxShape draws exactly one outline, the rectangle of the bar's face along its length, in the border colour", () => {
		const box = boxShape(boxMark(40), harness().deps).object as unknown as RecBox;
		const outlines = box.children.filter((child): child is RecOutline => child instanceof Object && "geometry" in child);
		expect(outlines).toHaveLength(1);
		const [outline] = outlines;
		expect(outline?.geometry.of).toMatchObject({ w: 40, h: GANTT_BAR_H, turnedY: Math.PI / 2 });
		expect(outline?.material.color).toBe("#ccc");
		expect(outline?.renderOrder).toBe(box.renderOrder + MARK_LAYER.outline);
	});

	it("boxShape draws a lane view's bar as the one face the camera looks at, without depth faces, and a free view's bar as a box", () => {
		const flat = boxShape(boxMark(40), { ...harness().deps, flat: true }).object as unknown as RecBox;
		expect(flat.geometry).toEqual({ w: 40, h: GANTT_BAR_H, turnedY: Math.PI / 2 });
		const deep = boxShape(boxMark(40), harness().deps).object as unknown as RecBox;
		expect(deep.geometry).toMatchObject({ w: GANTT_BAR_D, h: GANTT_BAR_H, d: 40 });
	});

	it("boxShape holds a name its bar is long enough for inside the bar, cut to its length inset from both ends, so it never crosses the outline", () => {
		const { deps, labels } = harness();
		boxShape(boxMark(40, { label: "Design" }), deps);
		expect([labels[0]?.fit, labels[0]?.object.position.z], "cut to the bar's length and inset from its start (earliest-z) face").toEqual([
			40 - 2 * GANTT_LABEL_INSET,
			-20 + GANTT_LABEL_INSET,
		]);
		const { text } = markColors(deps.palette, "colour:Task");
		expect(labels[0]?.colors, "a bar's name is written in the colour the contrast check reads on the fill (scene-theme.test.ts)").toEqual({ text });
	});

	it("boxShape states a name its bar is shorter than after the bar's end, at the full size and uncut where its lane holds no later bar", () => {
		const { deps, labels } = harness();
		boxShape(boxMark(40, { label: "Design" }), deps); // a bar that holds its name, for the size every bar's name stands at
		boxShape(boxMark(6, { label: "a name longer than its bar" }), deps);
		const [inside, outside] = labels;
		expect([outside?.object.position.z, outside?.fit], "past the bar's latest-z end face, uncured by the bar's own length").toEqual([6 / 2 + GANTT_LABEL_INSET, undefined]);
		expect([outside?.height, outside?.colors], "as large as, and written in the colour of, the name of a bar that holds its own").toEqual([inside?.height, inside?.colors]);
		expect(outside?.text, "the label holds the whole name, which the hover and the reading show").toBe("a name longer than its bar");
	});

	it("boxShape cuts a name that stands past its bar before the next bar of its lane", () => {
		const { deps, labels } = harness();
		boxShape(boxMark(6, { label: "a name longer than its bar", laneGap: 30 }), deps);
		expect(labels[0]?.object.position.z, "the name stands after its own bar's end").toBe(6 / 2 + GANTT_LABEL_INSET);
		expect(labels[0]?.fit, "the room from this bar's end to where the next bar of its lane starts, inset on both sides").toBe(30 - 2 * GANTT_LABEL_INSET);
	});

	it("boxShape doesn't cut a header label, which stands above the bar rather than on it", () => {
		const header = harness();
		boxShape(boxMark(40), { ...header.deps, headerLabel: true });
		expect(header.labels[0]?.fit).toBeUndefined();
	});

	it("boxShape floors a tiny zExtent to the minimum bar length", () => {
		expect((boxShape(boxMark(0), harness().deps).object as unknown as RecBox).geometry.d).toBe(GANTT_MIN_BAR_W);
	});

	it("boxShape places a headerLabel upright, centred above the bar's start face (a sequence participant's name); default reads along the bar", () => {
		const along = harness();
		boxShape(boxMark(40), along.deps);
		expect(along.labels[0]?.anchor).toEqual({ x: "left", y: "middle" }); // gantt row: reading along the bar
		expect(along.labels[0]?.object.position.z).toBe(-20 + GANTT_LABEL_INSET);
		const header = harness();
		boxShape(boxMark(40), { ...header.deps, headerLabel: true });
		expect(header.labels[0]?.anchor).toEqual({ x: "center", y: "bottom" }); // the upright name caps the lifeline
		expect(header.labels[0]?.object.position.z).toBe(-20); // exactly at the start (earliest-z) face: the lifeline's top on screen
	});

	it("paintMarkScene dispatches by mark.kind, refuses a chip (a troika chip), and fails fast on an unimplemented kind", () => {
		const { deps } = harness();
		expect((paintMarkScene(boxMark(40), deps).object as unknown as RecBox).geometry.d).toBe(40);
		expect(() => paintMarkScene(chipMark(), deps)).toThrow(/troika chip/);
		expect(() => paintMarkScene(chipMark({ kind: "mesh" }), deps)).toThrow(/not implemented/);
	});

	it("boxShape omits its child label when showLabel is false while preserving the coloured box geometry", () => {
		const { deps, labels } = harness();
		const painted = boxShape(boxMark(40), { ...deps, showLabel: false });
		const box = painted.object as unknown as RecBox;
		expect(box.geometry).toMatchObject({ w: GANTT_BAR_D, h: GANTT_BAR_H, d: 40 });
		expect(box.material.color).toBe("colour:Task");
		expect(painted.labels).toEqual([]);
		expect(labels).toEqual([]);
		expect(box.children).toHaveLength(1); // its outline
	});
});

describe("a lozenge's canvas", () => {
	/** What a lozenge's canvas wrote: its font, and the colour and alpha of each fill and text. */
	type TWritten = { fonts: string[]; fills: number[]; texts: string[] };
	const painted = (faint: boolean): TWritten => {
		const written: TWritten = { fonts: [], fills: [], texts: [] };
		const ctx = {
			globalAlpha: 1,
			fillStyle: "",
			set font(font: string) {
				written.fonts.push(font);
			},
			measureText: () => ({ width: 100 }),
			beginPath: () => undefined,
			moveTo: () => undefined,
			lineTo: () => undefined,
			closePath: () => undefined,
			stroke: () => undefined,
			fill() {
				written.fills.push(ctx.globalAlpha);
			},
			fillText() {
				written.texts.push(`${ctx.fillStyle}@${ctx.globalAlpha}`);
			},
		};
		const { deps } = harness();
		// The canvas this lozenge draws on: built after the harness stubbed a canvas that only measures, so the paint reads this one.
		vi.stubGlobal("document", { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) });
		paintMarkScene({ ...chipMark({ kind: "lozenge" }), faint }, deps);
		return written;
	};

	it("writes its name in the theme's typeface", () => {
		expect(painted(false).fonts.every((font) => font.endsWith("Theme Sans"))).toBe(true);
	});

	it("fades a faint lozenge's fill alone and writes its name whole in the scene's text colour", () => {
		expect(painted(true)).toMatchObject({ fills: [expect.any(Number)], texts: ["#eee@1"] });
		expect(painted(true).fills[0]).toBeLessThan(1);
		expect(painted(false)).toMatchObject({ fills: [1], texts: ["#111@1"] });
	});
});
