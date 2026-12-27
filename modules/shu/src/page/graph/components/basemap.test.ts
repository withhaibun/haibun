import type { GeoPermissibleObjects } from "d3-geo";
import { Mesh, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { stubUndrawnCanvas } from "../../../test/undrawn-canvas.js";
import { worldParts } from "./world-parts.test-fake.js";
import { applyQuaternion, latLonToSphere, quaternionFacingLatLon } from "../derivations/globe-projection.js";
import { flatMapOf } from "../derivations/spatial-projection.js";
import { bordersOf } from "../derivations/world-lines.js";
import { flatSurface, globeSurface, graticuleLines, segmentPositions, type TWorldSurface } from "../derivations/world-surface.js";
import { ISO_BORDERS } from "../domains/borders.js";
import { EFFECT_MS } from "../domains/effects.js";
import { IDENTITY_QUAT, type XYZ } from "../domains/graph-types.js";
import { EQUIRECTANGULAR, MAP_PROJECTIONS, MERCATOR } from "../domains/projections.js";
import { INITIAL_PALETTE } from "./scene-theme.js";

stubUndrawnCanvas();

/** A corner of the parts that the ground is drawn in, each 5° of longitude by 1° of latitude. */
const [LATITUDE, LONGITUDE] = [45, -75];
const FLAT = flatSurface(flatMapOf(EQUIRECTANGULAR));
/** A globe that faces the corner's far side, so the map unrolls through a turn. */
const TURNED = globeSurface(quaternionFacingLatLon(-30, 150));

const middle = (a: XYZ, b: XYZ): XYZ => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 });
const near = ({ x, y, z }: XYZ): number[] => [x, y, z].map((at) => Number(at.toFixed(2)) + 0);

function drawnWorld(eases = false) {
	const parts = worldParts(eases);
	const drawOn = (surface: TWorldSurface): void => parts.basemap.draw(parts.three(), parts.parent(), { palette: INITIAL_PALETTE, borders: ISO_BORDERS, surface });
	const ground = (): Mesh => parts.named("shu-basemap-ground").children[0] as Mesh;
	/** Where the ground draws the corner now. */
	const corner = (): XYZ => {
		const at = (90 - LATITUDE) * 73 + (LONGITUDE + 180) / 5;
		parts.root.updateMatrixWorld(true);
		return new Vector3().fromBufferAttribute(ground().geometry.getAttribute("position"), at).applyMatrix4(ground().matrixWorld);
	};
	return { ...parts, drawOn, corner, ground };
}
/** Where a surface has the corner, as the ground lies beneath it. */
const cornerOn = ({ place, rotation }: TWorldSurface): XYZ => applyQuaternion(rotation, place(LONGITUDE, LATITUDE, -0.008));

describe("the basemap that a map and a globe share", () => {
	it("unrolls from the map to the globe and back along the straight way that the records take, and holds until they set out", () => {
		const { basemap, drawOn, corner, ground } = drawnWorld();
		drawOn(FLAT);
		expect(near(corner())).toEqual(near(cornerOn(FLAT)));
		const held = ground();
		drawOn(TURNED);
		expect(near(corner()), "the next surface is drawn, and the basemap hasn't set out").toEqual(near(cornerOn(FLAT)));
		expect([basemap.unrolling, basemap.move(0.5)]).toEqual([true, false]);
		expect(near(corner())).toEqual(near(middle(cornerOn(FLAT), cornerOn(TURNED))));
		expect(basemap.move(0.2), "a wait for the next layout takes it no way back").toBe(false);
		expect(near(corner())).toEqual(near(middle(cornerOn(FLAT), cornerOn(TURNED))));
		expect([basemap.move(1), basemap.unrolling]).toEqual([true, false]);
		expect(near(corner())).toEqual(near(cornerOn(TURNED)));
		drawOn(FLAT);
		basemap.move(0.5);
		expect(near(corner())).toEqual(near(middle(cornerOn(FLAT), cornerOn(TURNED))));
		expect(ground(), "nothing is built again on the way").toBe(held);
	});

	it("sets out for another projection from where it is when the reader turns to it halfway", () => {
		const { basemap, drawOn, corner } = drawnWorld();
		drawOn(FLAT);
		drawOn(TURNED);
		basemap.move(0.5);
		const [halfway, mercator] = [corner(), flatSurface(flatMapOf(MERCATOR))];
		drawOn(mercator);
		expect(near(corner())).toEqual(near(halfway));
		basemap.move(0.5);
		expect(near(corner())).toEqual(near(middle(halfway, cornerOn(mercator))));
		basemap.move(1);
		expect(near(corner())).toEqual(near(cornerOn(mercator)));
	});

	it("turns a globe to another record as one body, with the records on it", () => {
		const { basemap, drawOn, corner } = drawnWorld();
		drawOn(globeSurface(IDENTITY_QUAT));
		const start = corner();
		expect(basemap.turning).toBeUndefined();
		drawOn(TURNED);
		expect(basemap.unrolling).toBe(false);
		const path = basemap.turning;
		for (const share of [0.25, 0.5]) {
			basemap.move(share);
			expect(Math.hypot(corner().x, corner().y, corner().z), "it stays round").toBeCloseTo(Math.hypot(start.x, start.y, start.z), 3);
			expect(near(corner())).toEqual(near(path?.(start, share) ?? start));
		}
		basemap.move(1);
		expect(near(corner())).toEqual(near(cornerOn(TURNED)));
		expect(basemap.turning).toBeUndefined();
	});

	it("comes in with the first map, and goes out with the last before it is released", () => {
		const { basemap, drawOn, ground, light, time, root } = drawnWorld(true);
		drawOn(FLAT);
		const material = ground().material as unknown as { opacity: number };
		expect(material.opacity).toBe(0);
		time.now = EFFECT_MS.light;
		light.update();
		const lit = material.opacity;
		expect(lit).toBeGreaterThan(0.5);
		basemap.leave();
		time.now += EFFECT_MS.light / 2;
		light.update();
		expect([material.opacity > 0, material.opacity < lit, root.children.length]).toEqual([true, true, 1]);
		time.now += EFFECT_MS.light;
		light.update();
		expect(root.children).toEqual([]);
	});

	it("draws the picture of the water within a pixel of the coast in each projection", () => {
		const PIXEL_DEGREES = 180 / 1024;
		for (const projection of MAP_PROJECTIONS) {
			const { drawOn, ground } = drawnWorld();
			const surface = flatSurface(flatMapOf(projection));
			drawOn(surface);
			type TRead = { count: number; getX(at: number): number; getY(at: number): number };
			const [position, uv] = ["position", "uv"].map((name) => ground().geometry.getAttribute(name)) as [TRead, TRead];
			// The rows of the sheet along 180°W, from north to south, as the latitude that the picture has there and the height at which it is drawn.
			const rows = Array.from({ length: position.count }, (_, at) => at)
				.filter((at) => uv.getX(at) === 0)
				.map((at) => ({ latitude: uv.getY(at) * 180 - 90, y: position.getY(at) }));
			const heightOf = (latitude: number): number => surface.place(0, latitude, 0).y;
			for (const [at, south] of rows.entries()) {
				const north = rows[at - 1];
				if (north === undefined || Math.max(Math.abs(north.latitude), Math.abs(south.latitude)) > 85) continue;
				const middle = (north.latitude + south.latitude) / 2;
				const strays = Math.abs((north.y + south.y) / 2 - heightOf(middle)) / (heightOf(middle + 0.05) - heightOf(middle - 0.05)) / 10;
				expect(strays, `${projection} at ${middle}°`).toBeLessThan(PIXEL_DEGREES);
			}
		}
	});

	it("draws borders that are chosen with another surface along the same way as the coast", () => {
		const { basemap, drawOn, named, parent, root, three } = drawnWorld();
		drawOn(FLAT);
		basemap.draw(three(), parent(), { palette: { ...INITIAL_PALETTE, sceneText: "#123456" }, borders: ISO_BORDERS, surface: TURNED });
		basemap.move(0.5);
		const [longitude, latitude] = segmentPositions(bordersOf(ISO_BORDERS) as GeoPermissibleObjects) as [number, number];
		root.updateMatrixWorld(true);
		const border = named("shu-basemap-borders").children[0] as Mesh;
		const at = new Vector3().fromBufferAttribute(border.geometry.getAttribute("position"), 0).applyMatrix4(border.matrixWorld);
		const on = ({ place, rotation }: TWorldSurface): XYZ => applyQuaternion(rotation, place(longitude, latitude, 0.001));
		expect(near(at)).toEqual(near(middle(on(FLAT), on(TURNED))));
	});

	it("draws the 180th meridian once at each side of the graticule's frame", () => {
		const positions = segmentPositions(graticuleLines());
		const crossings = (longitude: number): number =>
			Array.from({ length: positions.length / 4 }, (_, at) => positions.slice(at * 4, at * 4 + 4)).filter(
				([west = 0, from = 0, east = 0, to = 0]) => west === longitude && east === longitude && Math.min(from, to) < 42.1 && Math.max(from, to) > 42.1,
			).length;
		expect([crossings(-180), crossings(180), crossings(-170)]).toEqual([1, 1, 1]);
	});

	it("draws a border along a parallel on that parallel, on a globe too", () => {
		const border = {
			type: "MultiLineString" as const,
			coordinates: [
				[
					[-123, 49],
					[-95, 49],
				],
			],
		};
		const positions = segmentPositions(border);
		const latitudes = positions.filter((_, at) => at % 2 === 1);
		expect(latitudes.length).toBeGreaterThan(10);
		expect(new Set(latitudes)).toEqual(new Set([49]));
		expect(latLonToSphere(latitudes[3] ?? Number.NaN, positions[6] ?? Number.NaN).y).toBeCloseTo(latLonToSphere(49, -123).y, 9);
	});
});
