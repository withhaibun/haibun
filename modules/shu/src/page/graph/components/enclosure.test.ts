import { EFFECT_MS } from "../domains/effects.js";
import { describe, expect, it, vi } from "vitest";

vi.mock("troika-three-text", () => ({
	configureTextBuilder: () => undefined,
	Text: class {
		material = {};
		position = { x: 0, set: () => undefined };
		quaternion = { copy: () => undefined };
		children: unknown[] = [];
		add(child: unknown) {
			this.children.push(child);
		}
		sync() {
			return undefined;
		}
		dispose() {
			return undefined;
		}
	},
}));

import { disposeGroup, ENCLOSURE_RENDER_ORDER, EnclosureController, titleCorner, type EnclosureThree } from "./enclosure.js";
import { MARK_LAYER } from "./node-shapes.js";
import { LightTween } from "../machines/light-tween.js";
import type { FGNode } from "../domains/graph-types.js";
import { centredExtent } from "../derivations/grouping.js";

const box = { cx: 10, cy: 20, cz: 30, sx: 4, sy: 6, sz: 8 };

describe("a group box's title", () => {
	it("stands at the box's upper left as a camera facing the layout plane shows it", () => {
		expect(titleCorner(box)).toEqual({ x: 8, y: 23, z: 30 });
	});

	it("stands at the start of the time axis, the screen's left, as a lane view's camera shows it", () => {
		expect(titleCorner(box, { right: { x: 0, y: 0, z: 1 }, up: { x: 0, y: 1, z: 0 } })).toEqual({ x: 10, y: 23, z: 26 });
	});
});

/** A scene object as an enclosure builds one, recording its geometry, its material and its children. */
class Part {
	position = { set: () => undefined };
	scale = { set: () => undefined };
	renderOrder = 0;
	parent: Part | undefined;
	children: unknown[] = [];
	constructor(
		readonly geometry?: unknown,
		readonly material?: { params: Record<string, unknown> },
	) {}
	add(child: Part) {
		child.parent = this;
		this.children.push(child);
	}
	remove(child: Part) {
		this.children = this.children.filter((held) => held !== child);
	}
}
class Geometry {
	turnedY = 0;
	constructor(readonly kind: string) {}
	rotateY(angle: number) {
		this.turnedY += angle;
		return this;
	}
	dispose() {
		return undefined;
	}
}
class Material {
	opacity = 1;
	constructor(readonly params: Record<string, unknown>) {}
	dispose() {
		return undefined;
	}
}
const three = {
	Group: Part,
	Mesh: Part,
	LineSegments: Part,
	BoxGeometry: class extends Geometry {
		constructor() {
			super("box");
		}
	},
	PlaneGeometry: class extends Geometry {
		constructor() {
			super("plane");
		}
	},
	EdgesGeometry: class extends Geometry {
		constructor(readonly of: Geometry) {
			super("edges");
		}
	},
	MeshBasicMaterial: Material,
	LineBasicMaterial: Material,
	DoubleSide: 2,
} as unknown as EnclosureThree;

/** The group boxes of two placed tasks, in a lane view where `flat`, whose light eases by a clock the test turns. */
function boxes(flat: boolean) {
	const time = { now: 0 };
	const light = new LightTween(
		() => time.now,
		() => true,
	);
	const root = new Part();
	const names = new Map<string, string>();
	const nodes = new Map<string, FGNode>(["a", "b"].map((id, i) => [id, { id, type: "Task", name: id, x: 0, y: i * 10, z: 0 } as FGNode]));
	const ctl = new EnclosureController({
		three: () => three,
		nodeMap: () => nodes,
		groupBy: () => "type",
		groupNames: () => names,
		grouped: () => true,
		edgeLabelColor: () => "#555555",
		background: () => "#ffffff",
		flat: () => flat,
		strokeOf: (typeColor) => typeColor,
		extentOf: () => centredExtent({ rx: 0, ry: 1, rz: 5 }),
		screenAxes: () => undefined,
		enclosureParent: () => root as never,
		light,
		applyEnclosureFocus: () => undefined,
		laidOut: () => undefined,
	});
	ctl.updateEnclosureGeometry();
	const after = (ms: number): void => {
		time.now += ms;
		light.update();
	};
	return { ctl, light, after, drawnParts: () => (root.children as Part[]).flatMap(({ children }) => children).length };
}

/** Returns the first group box of two placed tasks. */
function drawn(flat: boolean) {
	const { ctl } = boxes(flat);
	const [enclosure] = ctl.enclosures.values();
	if (enclosure === undefined) throw new Error("the controller drew no group box");
	return enclosure as unknown as { box: Part; edges: Part; label: { object: Part & { renderOrder: number } } };
}

describe("a group's box", () => {
	it("is titled as the picture's reading titles its group, from titles derived once for the nodes it draws", () => {
		const { ctl } = boxes(false);
		expect([...ctl.titles]).toEqual([["Task", "Task"]]);
		expect(ctl.titles).toBe(ctl.titles);
	});

	it("in a lane view, is the one face the camera looks at, outlined once, without side faces", () => {
		const { box, edges } = drawn(true);
		expect(box.geometry).toMatchObject({ kind: "plane", turnedY: Math.PI / 2 });
		expect((edges.geometry as { of: Geometry }).of).toBe(box.geometry);
	});

	it("in a free view, is a box", () => {
		expect(drawn(false).box.geometry).toMatchObject({ kind: "box" });
	});

	it("writes its title on a plate in the scene's background, drawn over the edges and under the title's text", () => {
		const { label } = drawn(true);
		const [plate] = label.object.children as Part[];
		expect(plate?.material?.params.color).toBe("#ffffff");
		expect(plate?.renderOrder).toBe(label.object.renderOrder - MARK_LAYER.text + MARK_LAYER.plate);
		expect(plate?.renderOrder, "an edge is drawn at order 0").toBeGreaterThan(Math.max(0, ENCLOSURE_RENDER_ORDER));
	});

	it("goes dark where it stands as its group leaves, and is released once it is dark", () => {
		const { ctl, light, after, drawnParts } = boxes(false);
		const [box] = ctl.enclosures.values();
		if (box === undefined) throw new Error("the controller drew no group box");
		for (const mark of [box.boxMat, box.edgeMat, box.label]) light.comeIn(mark, 1);
		after(EFFECT_MS.light);
		const parts = drawnParts();
		ctl.clearEnclosures();
		expect(ctl.enclosures.size, "it holds no group now").toBe(0);
		after(EFFECT_MS.light / 2);
		expect([box.boxMat.opacity > 0, box.boxMat.opacity < 1, drawnParts()]).toEqual([true, true, parts]);
		after(EFFECT_MS.light / 2);
		expect([box.boxMat.opacity, light.running, drawnParts()]).toEqual([0, false, 0]);
	});
});

describe("a group's release", () => {
	it("releases a material that two parts share, and its picture, once", () => {
		const material = { params: {}, map: { dispose: vi.fn() }, dispose: vi.fn() };
		const [scene, group] = [new Part(), new Part()];
		scene.add(group);
		for (const _ of ["left", "right"]) group.add(new Part(undefined, material));
		disposeGroup(group, false);
		expect(scene.children).toEqual([]);
		expect([material.dispose, material.map.dispose].map(({ mock }) => mock.calls.length)).toEqual([1, 1]);
	});
});
