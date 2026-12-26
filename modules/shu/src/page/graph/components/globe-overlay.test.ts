import { describe, expect, it, vi } from "vitest";
import { LinkRelations } from "@haibun/core/lib/domains/link-relations.js";
import { cellKeyOf } from "@haibun/core/lib/records/derivations/spatial-cell.js";
import { ISO_BORDERS } from "../domains/borders.js";
import { attributionOf } from "../derivations/world-lines.js";
import { READ_STATE } from "../domains/views.js";
import type { TSpatialCatalog } from "../derivations/spatial-placement.js";
import { applyQuaternion, latLonToSphere } from "../derivations/globe-projection.js";
import { INITIAL_PALETTE } from "./scene-theme.js";
import { GlobeOverlay, type GlobeThree } from "./globe-overlay.js";
import { buildGlobeSummary, buildReadableArcSegments, resolveGlobePlacement } from "./globe-surface.js";
import type { Obj3D } from "./enclosure.js";

/** A canvas that takes the outlines painted on it and draws nothing. */
const noDraw = (): undefined => undefined;
vi.stubGlobal("document", { createElement: () => ({ getContext: () => ({ beginPath: noDraw, rect: noDraw, moveTo: noDraw, lineTo: noDraw, closePath: noDraw, fill: noDraw }) }) });

const mocks = vi.hoisted(() => ({ createdTexts: [] as string[] }));

vi.mock("troika-three-text", () => ({
	configureTextBuilder: vi.fn(),
	Text: class FakeText {
		text = "";
		fontSize = 1;
		color = "#000";
		anchorX = "left";
		anchorY = "top";
		renderOrder = 0;
		fillOpacity = 1;
		outlineOpacity = 1;
		outlineWidth = "0%";
		outlineColor = "#000";
		visible = true;
		material = { depthTest: true, depthWrite: true, dispose: vi.fn() };
		geometry = { dispose: vi.fn() };
		position = {
			x: 0,
			y: 0,
			z: 0,
			set(x: number, y: number, z: number) {
				this.x = x;
				this.y = y;
				this.z = z;
			},
		};
		quaternion = { copy: vi.fn() };
		raycast: (() => void) | undefined;
		sync(cb?: () => void) {
			mocks.createdTexts.push(this.text);
			cb?.();
		}
		dispose = vi.fn();
	},
}));

const CATALOG: TSpatialCatalog = {
	typeMeta: (type) => {
		if (type === "Place") return { rels: { latitude: LinkRelations.LATITUDE.rel, longitude: LinkRelations.LONGITUDE.rel } };
		if (type === "Event") return { edges: { location: { rel: LinkRelations.CONTENT_LOCATION.rel } } };
		return undefined;
	},
};

function makeFakeGlobeThree(): GlobeThree {
	const groups: Array<{ name: string; quaternion: { x: number; y: number; z: number; w: number; set(x: number, y: number, z: number, w: number): void }; children: unknown[] }> =
		[];
	class FakeVec {
		constructor(
			public x = 0,
			public y = 0,
			public z = 0,
		) {}
		set(x: number, y: number, z: number) {
			this.x = x;
			this.y = y;
			this.z = z;
			return this;
		}
	}
	class FakeQuat {
		x = 0;
		y = 0;
		z = 0;
		w = 1;
		set(x: number, y: number, z: number, w: number) {
			this.x = x;
			this.y = y;
			this.z = z;
			this.w = w;
		}
	}
	class FakeMatrix {
		compose() {
			return this;
		}
	}
	class FakeColor {
		set() {
			return this;
		}
	}
	class FakeObj {
		name = "";
		children: unknown[] = [];
		position = new FakeVec();
		scale = new FakeVec(1, 1, 1);
		quaternion = new FakeQuat();
		renderOrder = 0;
		raycast: (() => void) | undefined;
		add(child: unknown) {
			this.children.push(child);
		}
		remove(child: unknown) {
			this.children = this.children.filter((c) => c !== child);
		}
	}
	class FakeGroup extends FakeObj {
		constructor() {
			super();
			groups.push(this);
		}
	}
	class FakeGeo {
		setAttribute = vi.fn();
		dispose = vi.fn();
	}
	class FakeMat {
		dispose = vi.fn();
	}
	const instancedMeshes: FakeInstancedMesh[] = [];
	let cylinderCount = 0;
	class FakeInstancedMesh extends FakeObj {
		count = 0;
		instanceMatrix = { needsUpdate: false };
		instanceColor = { needsUpdate: false };
		setMatrixAt = vi.fn();
		setColorAt = vi.fn();
		computeBoundingSphere = vi.fn();
		dispose = vi.fn();
		constructor(
			public geometry: FakeGeo,
			public material: FakeMat,
			public capacity: number,
		) {
			super();
			instancedMeshes.push(this);
		}
	}
	class FakeCylinderGeo extends FakeGeo {
		constructor() {
			super();
			cylinderCount += 1;
		}
	}
	const makeRoot = () => new FakeObj();
	return Object.assign(
		{
			Group: FakeGroup,
			Mesh: class extends FakeObj {
				constructor(
					public geometry: unknown,
					public material: unknown,
				) {
					super();
				}
			},
			LineSegments: class extends FakeObj {
				constructor(
					public geometry: unknown,
					public material: unknown,
				) {
					super();
				}
			},
			BufferGeometry: FakeGeo,
			Float32BufferAttribute: class {
				constructor(
					public array: unknown,
					public itemSize: number,
				) {}
			},
			LineBasicMaterial: FakeMat,
			MeshBasicMaterial: FakeMat,
			CanvasTexture: class {},
			SphereGeometry: FakeGeo,
			CylinderGeometry: FakeCylinderGeo,
			InstancedMesh: FakeInstancedMesh,
			Matrix4: FakeMatrix,
			Vector3: FakeVec,
			Quaternion: FakeQuat,
			Color: FakeColor,
		},
		{ _groups: groups, _makeRoot: makeRoot, _instancedMeshes: instancedMeshes, _cylinderCount: () => cylinderCount },
	) as unknown as GlobeThree;
}

describe("globe-overlay and globe-surface", () => {
	it("rotates the held record to +z and locks it to the globe body quaternion, while excluding arcs to unplaced or hidden records", () => {
		const nodes = [
			{ id: "toronto", type: "Place", properties: { latitude: 43.6532, longitude: -79.3832 } },
			{ id: "paris", type: "Place", properties: { latitude: 48.8566, longitude: 2.3522 } },
			{ id: "unplaced", type: "Event", properties: {} },
		];
		const edges = [
			{ from: "toronto", to: "paris", predicate: "link" },
			{ from: "toronto", to: "unplaced", predicate: "link" },
			{ from: "toronto", to: "hidden-private", predicate: "link" },
		];
		const placement = resolveGlobePlacement(nodes, edges, CATALOG, { anchorId: "toronto" });
		const toronto = placement.places.get("toronto");
		expect(toronto?.unplaced).toBeUndefined();
		if (toronto !== undefined && toronto.unplaced !== true) {
			expect(toronto.x).toBeCloseTo(0, 4);
			expect(toronto.y).toBeCloseTo(0, 4);
			expect(toronto.z).toBeCloseTo(placement.radius, 4);
			const paris = placement.places.get("paris");
			if (paris !== undefined && paris.unplaced !== true) {
				const rotatedParis = applyQuaternion(placement.rotation, latLonToSphere(48.8566, 2.3522, placement.radius));
				expect(paris.x).toBeCloseTo(rotatedParis.x, 5);
				expect(paris.y).toBeCloseTo(rotatedParis.y, 5);
				expect(paris.z).toBeCloseTo(rotatedParis.z, 5);
			}
		}
		expect(placement.places.get("unplaced")?.unplaced).toBe(true);

		const onlyTorontoParis = buildReadableArcSegments(
			edges,
			new Map([
				["toronto", { latitude: 43.6532, longitude: -79.3832 }],
				["paris", { latitude: 48.8566, longitude: 2.3522 }],
			]),
			placement.radius,
		);
		expect(placement.arcSegments).toEqual(onlyTorontoParis);
		expect(placement.arcSegments.length).toBeGreaterThan(0);

		const summary = buildGlobeSummary(placement, "unplaced", ISO_BORDERS);
		expect(summary).toContain(READ_STATE.outOfPicture);
		expect(summary).toContain(attributionOf(ISO_BORDERS));
		expect(summary).toContain("of loaded records");
		expect(summary).not.toContain("hidden-private");

		const storeBacked = resolveGlobePlacement(nodes, edges, CATALOG, { anchorId: "toronto", cells: [{ cell: cellKeyOf(43.6532, -79.3832).slice(0, 3), count: 50_000 }] });
		const storeSummary = buildGlobeSummary(storeBacked, "toronto", ISO_BORDERS);
		expect(storeSummary).toContain("Areas (50000 total):");
		expect(storeBacked.density[0]?.recordIds).toContain("toronto");
	});

	it("lists the store's cells from the most records to the fewest, each with the loaded records that it counts", () => {
		const nodes = [
			{ id: "toronto", type: "Place", properties: { latitude: 43.6532, longitude: -79.3832 } },
			{ id: "harbour", type: "Event", properties: {} },
		];
		const placement = resolveGlobePlacement(nodes, [{ from: "harbour", to: "toronto", predicate: LinkRelations.LOCATION.rel }], CATALOG, {
			cells: [
				{ cell: "u09", count: 2 },
				{ cell: "xn7", count: 9 },
				{ cell: "dpz", count: 2 },
			],
		});
		expect(placement.places.get("harbour")?.unplaced, "a record that takes the position of its location is placed").toBeUndefined();
		expect(placement.density).toEqual([
			{ cell: "xn7", count: 9, recordIds: [] },
			{ cell: "dpz", count: 2, recordIds: ["toronto"] },
			{ cell: "u09", count: 2, recordIds: [] },
		]);
	});

	it("draws 50,000 density counts in one InstancedMesh and emits WebGL troika labels under renderer.xr.isPresenting", () => {
		mocks.createdTexts = [];
		const fakeThree = makeFakeGlobeThree() as GlobeThree & {
			_groups: Array<{ name: string; quaternion: { x: number; y: number; z: number; w: number } }>;
			_makeRoot: () => Obj3D & { children: unknown[] };
			_instancedMeshes: Array<{ dispose: ReturnType<typeof vi.fn> }>;
			_cylinderCount: () => number;
		};
		const parent = fakeThree._makeRoot();
		const overlay = new GlobeOverlay({ three: () => fakeThree, parent: () => parent, laidOut: () => undefined });
		const c1 = cellKeyOf(43.65, -79.38).slice(0, 3);
		const c2 = cellKeyOf(48.85, 2.35).slice(0, 3);
		const c3 = cellKeyOf(35.67, 139.65).slice(0, 3);
		const density = [
			{ cell: c1, count: 25_000, recordIds: [] },
			{ cell: c2, count: 15_000, recordIds: [] },
			{ cell: c3, count: 10_000, recordIds: [] },
		];
		const rotation = { x: 0.1, y: 0.2, z: 0.3, w: 0.92 };
		overlay.draw({ palette: INITIAL_PALETTE, borders: ISO_BORDERS, radius: 120, rotation, density, unplacedCount: 2, xrPresenting: true });

		expect(overlay.drawnCellCount).toBe(3);
		expect(overlay.drawnRecordCount).toBe(50_000);
		const body = fakeThree._groups.find((g) => g.name === "shu-globe");
		const firstBase = fakeThree._groups.find((g) => g.name === "shu-globe-base");
		expect(body?.quaternion).toMatchObject(rotation);
		expect(firstBase).toBeDefined();
		expect(overlay.labels().length).toBe(2);
		expect(mocks.createdTexts).toContain(attributionOf(ISO_BORDERS));
		expect(mocks.createdTexts).toContain(`${READ_STATE.outOfPicture} (2)`);

		const nextRotation = { x: 0, y: 0.5, z: 0, w: 0.866 };
		overlay.draw({ palette: INITIAL_PALETTE, borders: ISO_BORDERS, radius: 120, rotation: nextRotation, density, unplacedCount: 1, xrPresenting: false });
		const basesAfterRedraw = fakeThree._groups.filter((g) => g.name === "shu-globe-base");
		expect(basesAfterRedraw).toHaveLength(1);
		expect(fakeThree._instancedMeshes).toHaveLength(1);
		expect(fakeThree._cylinderCount()).toBe(1);
		expect(body?.quaternion).toMatchObject(nextRotation);

		overlay.clear();
		expect(fakeThree._instancedMeshes[0]?.dispose).toHaveBeenCalledTimes(1);
		expect(overlay.drawnCellCount).toBe(0);
		expect(overlay.drawnRecordCount).toBe(0);
	});
});
