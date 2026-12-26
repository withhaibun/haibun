import { describe, it, expect, vi, afterEach } from "vitest";
import { paintMarkScene, boxShape, MARK_LAYER, unimplementedMarkRefusal, unshapedMarkRefusal, type NodeShapeDeps, type ShapeThree, type TMarkLabel } from "./node-shapes.js";
import { INITIAL_PALETTE, markColors } from "./scene-theme.js";
import type { LabelVisual } from "../domains/graph-types.js";
import type { NodeMark } from "../domains/graph-scene.js";
import { GANTT_BAR_H, GANTT_BAR_D, GANTT_MIN_BAR_W, GANTT_LABEL_INSET } from "../derivations/gantt-layout.js";

const chipMark = (over: Partial<NodeMark> = {}): NodeMark => ({ id: "a", type: "Person", kind: "chip", label: "Alice", color: "colour:Person", ...over });
const boxMark = (zExtent: number, over: Partial<NodeMark> = {}): NodeMark => ({ id: "t1", type: "Task", kind: "box", label: "Design", color: "colour:Task", zExtent, ...over });

// Recording stubs for THREE and the label factory: a 3D object is just numbers, so the paint's geometry (box dimensions,
// child offsets, colours) is asserted without a GPU. The scene injects the real AFRAME.THREE and makeTroikaText at runtime.
type RecBox = { geometry: { w: number; h: number; d?: number; turnedY?: number }; material: { color: string }; renderOrder: number; children: unknown[] };
type RecOutline = { geometry: { of: { w: number; h: number; turnedY: number } }; material: { color: string }; renderOrder: number };
type RecLabel = LabelVisual & Pick<TMarkLabel, "anchor" | "height" | "colors" | "renderOrder" | "fit">;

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
	const makeLabel = ({ text, height, colors, anchor, renderOrder, fit }: TMarkLabel): LabelVisual => {
		const label: RecLabel = {
			object: { position: v3(), scale: v3(), renderOrder },
			text,
			color: colors.text,
			halo: colors.fill,
			opacity: 1,
			bounds: undefined,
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
		color = { set: (css: string) => (this.params.color = css) };
	}
	class Mesh {
		position = v3();
		scale = v3();
		renderOrder = 0;
		children: unknown[] = [];
		geometry: { w: number; h: number; d: number };
		constructor(
			geometry: BoxGeometry,
			private readonly painted: MeshBasicMaterial,
		) {
			this.geometry = geometry;
		}
		/** The colour the mesh draws in now, which a highlight sets. */
		get material(): { color: string } {
			return { color: String(this.painted.params.color) };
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
	class CanvasTexture {
		needsUpdate = false;
	}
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
	class Shape {
		points: [number, number][] = [];
		moveTo(x: number, y: number): void {
			this.points.push([x, y]);
		}
		lineTo(x: number, y: number): void {
			this.points.push([x, y]);
		}
	}
	class ShapeGeometry {
		turnedY = 0;
		constructor(public shapes: Shape[]) {}
		rotateY(angle: number): ShapeGeometry {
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
		Shape,
		ShapeGeometry,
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
		expect(label?.colors, "the swatch text colour, on the bar's own fill, which also outlines it past the bar").toEqual({ text: "#111", fill: "colour:Task" });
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

	it("boxShape draws a mark that repeats as one face of a bar at each place, each with its name, on the lanes and the times the mark states", () => {
		const { deps, labels } = harness();
		const painted = boxShape(boxMark(40, { repeats: [{ dy: -14, dz: 80, zExtent: 20 }] }), { ...deps, flat: true });
		const { geometry } = painted.object as unknown as { geometry: { shapes: { points: [number, number][] }[]; turnedY: number } };
		const half = GANTT_BAR_H / 2;
		// The turn onto the time axis takes x to -z, so a bar later in time stands at a lower x.
		expect([geometry.turnedY, geometry.shapes.map(({ points }) => [points[0], points[2]])]).toEqual([
			Math.PI / 2,
			[
				[
					[-20, -half],
					[20, half],
				],
				[
					[-90, -14 - half],
					[-70, -14 + half],
				],
			],
		]);
		expect(painted.shape).toEqual({ right: [-20, 90], up: [-14 - half, half] });
		expect(labels.map(({ text, object }) => [text, object.position.y, object.position.z])).toEqual([
			["Design", 0, -20 + GANTT_LABEL_INSET],
			["Design", -14, 70 + GANTT_LABEL_INSET],
		]);
	});

	it("boxShape holds a name its bar is long enough for inside the bar, cut to its length inset from both ends, so it never crosses the outline", () => {
		const { deps, labels } = harness();
		boxShape(boxMark(40, { label: "Design" }), deps);
		expect([labels[0]?.fit, labels[0]?.object.position.z], "cut to the bar's length and inset from its start (earliest-z) face").toEqual([
			40 - 2 * GANTT_LABEL_INSET,
			-20 + GANTT_LABEL_INSET,
		]);
		const { text, fill } = markColors(deps.palette, "colour:Task");
		expect(labels[0]?.colors, "a bar's name is written in the colour the contrast check reads on the fill (scene-theme.test.ts)").toEqual({ text, fill });
	});

	it("boxShape starts a name longer than its bar at the bar's start face, to be cut to the bar's length", () => {
		const { deps, labels } = harness();
		boxShape(boxMark(6, { label: "a name longer than its bar" }), deps);
		expect([labels[0]?.object.position.z, labels[0]?.fit], "inset from the bar's start (earliest-z) face, cut to the bar's length").toEqual([
			-3 + GANTT_LABEL_INSET,
			6 - 2 * GANTT_LABEL_INSET,
		]);
		expect(labels[0]?.text, "the label holds the whole name, which the hover and the reading show").toBe("a name longer than its bar");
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
		expect(() => paintMarkScene(chipMark(), deps)).toThrow(unshapedMarkRefusal(chipMark().kind));
		expect(() => paintMarkScene(chipMark({ kind: "mesh" }), deps)).toThrow(unimplementedMarkRefusal("mesh"));
	});

	it("states every part of a mark that its light is drawn by, so none stays lit as the mark goes dark", () => {
		const { deps, labels } = harness();
		const { lit, object } = boxShape(boxMark(40, { repeats: [{ dy: -14, dz: 80, zExtent: 20 }] }), deps);
		expect(lit, "the fill, the outline and the name of each bar").toHaveLength(2 + labels.length);
		expect(labels).toHaveLength(2);
		for (const label of labels) expect(lit).toContain(label);
		expect((object as unknown as RecBox).children).toHaveLength(1 + labels.length);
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

describe("a bar a highlight recolours", () => {
	it("draws its fill, its outline and its name in the colours it is given, the name's halo in the fill", () => {
		const { deps, labels } = harness();
		const painted = boxShape(boxMark(40), deps);
		painted.recolor({ fill: "#000", text: "#fff", outline: "#000" });
		const box = painted.object as unknown as RecBox;
		expect([box.material.color, (box.children[0] as RecOutline).material.color, labels.map(({ color, halo }) => [color, halo])]).toEqual(["#000", "#000", [["#fff", "#000"]]]);
		painted.recolor(painted.colors);
		expect([box.material.color, labels.map(({ color }) => color)]).toEqual([markColors(deps.palette, "colour:Task").fill, [markColors(deps.palette, "colour:Task").text]]);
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
			clearRect: () => undefined,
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
		// The canvas this lozenge draws on.
		vi.stubGlobal("document", { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) });
		const lozenge = paintMarkScene({ ...chipMark({ kind: "lozenge" }), faint }, deps);
		lastLozenge = lozenge;
		return written;
	};
	let lastLozenge: ReturnType<typeof paintMarkScene> | undefined;

	it("paints itself again in the colours a highlight states, and marks its texture for upload", () => {
		const written = painted(false);
		const lozenge = lastLozenge;
		if (lozenge === undefined) throw new Error("the lozenge wasn't painted");
		lozenge.recolor({ fill: "#000", text: "#fff", outline: "#000" });
		expect(written.texts).toEqual(["#111@1", "#fff@1"]);
		expect((lozenge.object as unknown as { material: { params: { map: { needsUpdate: boolean } } } }).material.params.map.needsUpdate).toBe(true);
	});

	it("writes its name in the theme's typeface", () => {
		expect(painted(false).fonts.every((font) => font.endsWith("Theme Sans"))).toBe(true);
	});

	it("fades a faint lozenge's fill alone and writes its name whole in the scene's text colour", () => {
		expect(painted(true)).toMatchObject({ fills: [expect.any(Number)], texts: ["#eee@1"] });
		expect(painted(true).fills[0]).toBeLessThan(1);
		expect(painted(false)).toMatchObject({ fills: [1], texts: ["#111@1"] });
	});
});
