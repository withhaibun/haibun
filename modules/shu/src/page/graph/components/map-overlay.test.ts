import { describe, expect, it, vi } from "vitest";
import { READ_STATE } from "../domains/views.js";
import { ISO_BORDERS, NO_BORDERS } from "../domains/borders.js";
import { attributionOf } from "../derivations/world-lines.js";
import { parseWktGeometry } from "../derivations/spatial-geometry.js";
import { INITIAL_PALETTE } from "./scene-theme.js";
import type { Obj3D } from "./enclosure.js";
import { MapOverlay, type MapThree } from "./map-overlay.js";

/** A canvas that takes the outlines painted on it and draws nothing. */
const noDraw = (): undefined => undefined;
vi.stubGlobal("document", { createElement: () => ({ getContext: () => ({ beginPath: noDraw, rect: noDraw, moveTo: noDraw, lineTo: noDraw, closePath: noDraw, fill: noDraw }) }) });

vi.mock("troika-three-text", () => ({
	configureTextBuilder: () => undefined,
	Text: class FakeText {
		text = "";
		fontSize = 1;
		color = "";
		anchorX = "left";
		anchorY = "top";
		renderOrder = 0;
		material = {};
		position = { set: () => undefined };
		quaternion = { copy: () => undefined };
		sync(cb?: () => void) {
			cb?.();
		}
		dispose() {
			return undefined;
		}
	},
}));

function fakeThree(): { three: MapThree; root: { children: unknown[]; add(c: unknown): void; remove(c: unknown): void } } {
	class Obj {
		name = "";
		children: Obj[] = [];
		parent?: Obj;
		position = { set: () => undefined };
		rotation = { set: () => undefined };
		scale = { set: () => undefined };
		quaternion = { copy: () => undefined };
		raycast?: () => void;
		renderOrder = 0;
		add(child: Obj) {
			child.parent = this;
			this.children.push(child);
		}
		remove(child: Obj) {
			this.children = this.children.filter((c) => c !== child);
		}
		traverse(fn: (o: Obj) => void) {
			fn(this);
			for (const c of this.children) c.traverse(fn);
		}
	}
	const root = new Obj();
	const noop = (): undefined => undefined;
	const three: MapThree = {
		Group: Obj as unknown as MapThree["Group"],
		Mesh: class extends Obj {
			constructor(
				public geometry: unknown,
				public material: unknown,
			) {
				super();
			}
		} as unknown as MapThree["Mesh"],
		LineSegments: class extends Obj {
			constructor(
				public geometry: unknown,
				public material: unknown,
			) {
				super();
			}
		} as unknown as MapThree["LineSegments"],
		LineBasicMaterial: class {
			dispose = noop;
		} as unknown as MapThree["LineBasicMaterial"],
		MeshBasicMaterial: class {
			dispose = noop;
		} as unknown as MapThree["MeshBasicMaterial"],
		CanvasTexture: class {},
		PlaneGeometry: class {
			dispose = noop;
		} as unknown as MapThree["PlaneGeometry"],
		EdgesGeometry: class {
			dispose = noop;
		} as unknown as MapThree["EdgesGeometry"],
		BoxGeometry: class {
			dispose = noop;
		} as unknown as MapThree["BoxGeometry"],
		BufferGeometry: class {
			setAttribute = noop;
			dispose = noop;
		} as unknown as MapThree["BufferGeometry"],
		Float32BufferAttribute: class {} as unknown as MapThree["Float32BufferAttribute"],
		Path: class {
			moveTo = noop;
			lineTo = noop;
			closePath = noop;
		},
		Shape: class {
			holes: Array<{ moveTo(x: number, y: number): void; lineTo(x: number, y: number): void; closePath?(): void }> = [];
			moveTo = noop;
			lineTo = noop;
			closePath = noop;
		},
		ShapeGeometry: class {
			constructor(public shapes: readonly unknown[]) {}
			dispose = noop;
		},
		DoubleSide: 2,
	};
	return { three, root };
}

describe("MapOverlay", () => {
	it("draws borders, graticule, polygon regions, attribution, and outOfPicture station label", () => {
		const { three, root } = fakeThree();
		const overlay = new MapOverlay({ three: () => three, parent: () => root as unknown as Obj3D, laidOut: () => undefined });
		overlay.draw({
			palette: INITIAL_PALETTE,
			borders: ISO_BORDERS,
			shapes: [
				{
					id: "downtown",
					label: "Downtown",
					geojson: {
						type: "Polygon",
						coordinates: [
							[
								[-80, 43],
								[-79, 43],
								[-79, 44],
								[-80, 44],
								[-80, 43],
							],
						],
					},
					latitude: 43.5,
					longitude: -79.5,
					x: -79.5,
					y: 43.5,
				},
			],
			selectedId: "downtown",
			stationBounds: { xMin: 198, xMax: 260, yMin: 50, yMax: 90 },
			unplacedCount: 2,
		});
		const labels = overlay.labels().map((l) => (l.object as unknown as { text: string }).text);
		expect(labels.some((t) => t.includes(attributionOf(ISO_BORDERS)))).toBe(true);
		expect(labels.some((t) => t.includes(READ_STATE.outOfPicture) && t.includes("2"))).toBe(true);
		const named = (name: string) => root.children.find((child) => (child as { name: string }).name === name) as { children: unknown[] };
		const [base, borders] = [named("shu-flat-map-base"), named("shu-flat-map-borders")];
		overlay.draw({ palette: INITIAL_PALETTE, borders: ISO_BORDERS, shapes: [], selectedId: null });
		expect(root.children).toHaveLength(3);
		expect(named("shu-flat-map-borders"), "a selection doesn't build the borders again").toBe(borders);
		overlay.draw({ palette: INITIAL_PALETTE, borders: NO_BORDERS, shapes: [], selectedId: null });
		expect(root.children).toHaveLength(3);
		expect(named("shu-flat-map-base"), "a change of borders keeps the coast").toBe(base);
		expect(base.children, "the water, the graticule and the coast").toHaveLength(3);
		expect(named("shu-flat-map-borders").children).toEqual([]);
		overlay.clear();
		expect(overlay.labels()).toHaveLength(0);
		expect(root.children).toHaveLength(0);
	});

	it("passes polygon holes as Shape.holes instead of painting a second filled ring", () => {
		const { three, root } = fakeThree();
		const overlay = new MapOverlay({ three: () => three, parent: () => root as unknown as Obj3D, laidOut: () => undefined });
		const donut = parseWktGeometry("POLYGON((0 0, 40 0, 40 40, 0 40, 0 0),(10 10, 30 10, 30 30, 10 30, 10 10))");
		if (donut === undefined) throw new Error("expected valid donut polygon");
		overlay.draw({
			palette: INITIAL_PALETTE,
			borders: ISO_BORDERS,
			shapes: [{ id: "donut", label: "Donut", geojson: donut.geojson, latitude: donut.centroid.latitude, longitude: donut.centroid.longitude, x: 4, y: 20 }],
		});
		const dynamic = root.children.at(-1) as { children: Array<{ geometry?: { shapes?: Array<{ holes: unknown[] }> } }> };
		const fills = dynamic.children.filter((c) => c.geometry !== undefined && "shapes" in c.geometry);
		expect(fills).toHaveLength(1);
		expect(fills[0]?.geometry?.shapes?.[0]?.holes).toHaveLength(1);
	});
});
