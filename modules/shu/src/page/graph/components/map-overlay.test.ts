import { describe, expect, it, vi } from "vitest";
import { READ_STATE } from "../domains/views.js";
import { ISO_BORDERS, NO_BORDERS } from "../domains/borders.js";
import { attributionOf } from "../derivations/world-lines.js";
import { parseWktGeometry } from "../derivations/spatial-geometry.js";
import { INITIAL_PALETTE } from "./scene-theme.js";
import { stubUndrawnCanvas } from "../../../test/undrawn-canvas.js";
import { worldParts } from "./world-parts.test-fake.js";
import { DEFAULT_FLAT_MAP } from "../derivations/spatial-projection.js";
import { Mesh, ShapeGeometry } from "three";
import { MapOverlay } from "./map-overlay.js";

stubUndrawnCanvas();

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

describe("MapOverlay", () => {
	it("draws borders, graticule, polygon regions, attribution, and outOfPicture station label", () => {
		const parts = worldParts();
		const overlay = new MapOverlay(parts);
		overlay.draw({
			map: DEFAULT_FLAT_MAP,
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
		const [ground, borders] = [parts.named("shu-basemap-ground"), parts.named("shu-basemap-borders")];
		overlay.draw({ map: DEFAULT_FLAT_MAP, palette: INITIAL_PALETTE, borders: ISO_BORDERS, shapes: [], selectedId: null });
		expect(parts.root.children, "the basemap and the map's marks").toHaveLength(2);
		expect(parts.named("shu-basemap-borders"), "a selection doesn't build the borders again").toBe(borders);
		overlay.draw({ map: DEFAULT_FLAT_MAP, palette: INITIAL_PALETTE, borders: NO_BORDERS, shapes: [], selectedId: null });
		expect(parts.named("shu-basemap-ground"), "a change of borders keeps the coast").toBe(ground);
		expect(ground.children, "the ground, the water, the graticule and the coast").toHaveLength(4);
		expect(parts.named("shu-basemap-borders").children).toEqual([]);
		overlay.leave();
		expect(overlay.labels()).toHaveLength(0);
		expect(parts.root.children, "the basemap stays for the next surface").toEqual([parts.named("shu-basemap")]);
	});

	it("passes polygon holes as Shape.holes instead of painting a second filled ring", () => {
		const parts = worldParts();
		const overlay = new MapOverlay(parts);
		const donut = parseWktGeometry("POLYGON((0 0, 40 0, 40 40, 0 40, 0 0),(10 10, 30 10, 30 30, 10 30, 10 10))");
		if (donut === undefined) throw new Error("expected valid donut polygon");
		overlay.draw({
			map: DEFAULT_FLAT_MAP,
			palette: INITIAL_PALETTE,
			borders: ISO_BORDERS,
			shapes: [{ id: "donut", label: "Donut", geojson: donut.geojson, latitude: donut.centroid.latitude, longitude: donut.centroid.longitude, x: 4, y: 20 }],
		});
		const dynamic = parts.named("shu-flat-map");
		const fills = dynamic.children.flatMap((child) => (child instanceof Mesh && child.geometry instanceof ShapeGeometry ? [child.geometry] : []));
		expect(fills).toHaveLength(1);
		expect([fills[0]?.parameters.shapes].flat()[0]?.holes).toHaveLength(1);
	});
});
