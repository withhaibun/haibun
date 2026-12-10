import { describe, it, expect, vi, afterEach } from "vitest";
import { paintMarkScene, boxShape, MARK_LAYER, type NodeShapeDeps, type ShapeThree } from "./node-shapes.js";
import type { TTextAnchor } from "./troika-label.js";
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
type RecBox = { geometry: { w: number; h: number; d: number }; material: { color: string }; renderOrder: number; children: unknown[] };
type RecOutline = { geometry: { of: { w: number; h: number } }; rotation: { x: number; y: number; z: number }; material: { color: string }; renderOrder: number };
type RecLabel = LabelVisual & { anchor: TTextAnchor; height: number };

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
	const makeLabel = (text: string, height: number, color: string, anchor: TTextAnchor): LabelVisual => {
		const label: RecLabel = {
			object: { position: v3(), scale: v3(), renderOrder: 0 },
			text,
			color,
			opacity: 1,
			width: 0,
			faceCamera: () => undefined,
			dispose: () => undefined,
			anchor,
			height,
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
		constructor(
			public w: number,
			public h: number,
		) {}
	}
	class EdgesGeometry {
		constructor(public of: PlaneGeometry) {}
	}
	class LineSegments extends Mesh {
		rotation = v3();
	}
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
	} as unknown as ShapeThree;
	return {
		deps: {
			three,
			makeLabel,
			textColor: "#111",
			sceneTextColor: "#eee",
			borderColor: "#ccc",
			surfaceOf: (color: string) => color,
			fontFamily: "Theme Sans",
			renderOrder: 20,
			showLabel: true,
		},
		labels,
	};
};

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
		expect(label?.object.renderOrder, "the text is drawn over the fill and the outline").toBe(box.renderOrder + MARK_LAYER.text);
		expect(label?.object.position.z).toBe(-20 + GANTT_LABEL_INSET); // inset from the bar's start (earliest-z) face
		expect(label?.color).toBe("#eee"); // off-chip text → the SCENE colour (white-on-black in dark), not the chip's dark
	});

	it("boxShape draws exactly one outline, the rectangle of the bar's face along its length, in the border colour", () => {
		const box = boxShape(boxMark(40), harness().deps).object as unknown as RecBox;
		const outlines = box.children.filter((child): child is RecOutline => child instanceof Object && "rotation" in child);
		expect(outlines).toHaveLength(1);
		const [outline] = outlines;
		expect(outline?.geometry.of).toMatchObject({ w: 40, h: GANTT_BAR_H });
		expect(outline?.rotation).toMatchObject({ x: 0, y: Math.PI / 2, z: 0 });
		expect(outline?.material.color).toBe("#ccc");
		expect(outline?.renderOrder).toBe(box.renderOrder + MARK_LAYER.outline);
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
		vi.stubGlobal("document", { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) });
		paintMarkScene({ ...chipMark({ kind: "lozenge" }), faint }, harness().deps);
		return written;
	};
	afterEach(() => vi.unstubAllGlobals());

	it("writes its name in the theme's typeface", () => {
		expect(painted(false).fonts.every((font) => font.endsWith("Theme Sans"))).toBe(true);
	});

	it("fades a faint lozenge's fill alone and writes its name whole in the scene's text colour", () => {
		expect(painted(true)).toMatchObject({ fills: [expect.any(Number)], texts: ["#eee@1"] });
		expect(painted(true).fills[0]).toBeLessThan(1);
		expect(painted(false)).toMatchObject({ fills: [1], texts: ["#111@1"] });
	});
});
