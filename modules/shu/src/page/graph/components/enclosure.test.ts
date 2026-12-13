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
	},
}));

import { ENCLOSURE_RENDER_ORDER, EnclosureController, titleCorner, type EnclosureThree } from "./enclosure.js";
import { MARK_LAYER } from "./node-shapes.js";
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

/** Draws the group boxes of two placed tasks, in a lane view where `flat`, and returns the first one. */
function drawn(flat: boolean) {
	const nodes = new Map<string, FGNode>(["a", "b"].map((id, i) => [id, { id, type: "Task", name: id, x: 0, y: i * 10, z: 0 } as FGNode]));
	const ctl = new EnclosureController({
		three: () => three,
		nodeMap: () => nodes,
		groupBy: () => "type",
		groupNames: () => new Map(),
		grouped: () => true,
		edgeLabelColor: () => "#555555",
		background: () => "#ffffff",
		flat: () => flat,
		strokeOf: (typeColor) => typeColor,
		extentOf: () => centredExtent({ rx: 0, ry: 1, rz: 5 }),
		screenAxes: () => undefined,
		enclosureParent: () => new Part() as never,
		applyEnclosureFocus: () => undefined,
		laidOut: () => undefined,
	});
	ctl.updateEnclosureGeometry();
	const [enclosure] = ctl.enclosures.values();
	if (enclosure === undefined) throw new Error("the controller drew no group box");
	return enclosure as unknown as { box: Part; edges: Part; label: { object: Part & { renderOrder: number } } };
}

describe("a group's box", () => {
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
});
