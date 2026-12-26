/**
 * The flat map overlay inside Shu's `<a-scene>`: caches `d3-geo`-projected Natural Earth coastlines, country borders,
 * and 10° graticule per map size and theme palette so selection/settle refreshes rebuild only regions, attribution,
 * and the `READ_STATE.outOfPicture` margin station box.
 * Reuses the scene's own `super-three` instance via structural types (no direct `three` import) and styles
 * strictly from `TScenePalette` (`scene-theme.ts`) so light, dark, and monochrome themes all contrast properly.
 */
import type { LabelVisual } from "../domains/graph-types.js";
import { WORLD_BORDERS_ATTRIBUTION } from "../domains/world-borders.js";
import { READ_STATE } from "../domains/views.js";
import {
	buildFlatMapProjection,
	collectGeoJsonPolygons,
	collectGeoJsonSegments,
	DEFAULT_FLAT_MAP,
	flatMapBorderSegments,
	flatMapGraticuleSegments,
	type TFlatMapOptions,
	type TProjectedPolygon,
} from "../derivations/spatial-projection.js";
import type { TSpatialShape, TStationBounds } from "../derivations/spatial-placement.js";
import { ENCLOSURE_LABEL_HEIGHT } from "../derivations/grouping.js";
import { ENCLOSURE_LABEL_RENDER_ORDER, ENCLOSURE_RENDER_ORDER, disposeGroup, type Obj3D } from "./enclosure.js";
import type { GanttThree } from "./gantt-overlay.js";
import type { TScenePalette } from "./scene-theme.js";
import { makeTroikaText } from "./troika-label.js";

/** Optional polygon fill constructors present on `super-three` at runtime. */
type TPath2D = { moveTo(x: number, y: number): void; lineTo(x: number, y: number): void; closePath?(): void };
type TShape2D = TPath2D & { holes?: TPath2D[] };
type TShapeThree = { Path?: new () => TPath2D; Shape?: new () => TShape2D; ShapeGeometry?: new (shapes: readonly unknown[]) => unknown };

/** Structural slice of the scene's `super-three` used by `MapOverlay`. */
export type MapThree = GanttThree & TShapeThree;

/** Options for drawing the flat map overlay. */
export type TMapOverlayDraw = {
	readonly palette: TScenePalette;
	readonly map?: TFlatMapOptions;
	readonly shapes?: readonly TSpatialShape[];
	readonly selectedId?: string | null;
	readonly stationBounds?: TStationBounds;
	readonly unplacedCount?: number;
};

type TMapOverlayDeps = { three: () => MapThree | undefined; parent: () => Obj3D | undefined; laidOut: () => void };

function makeLineGroup(T: MapThree, points: Float32Array, color: string, opacity: number, renderOrder: number): Obj3D {
	const geometry = new T.BufferGeometry();
	geometry.setAttribute("position", new T.Float32BufferAttribute(Array.from(points), 3));
	const material = new T.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false });
	const lines = new T.LineSegments(geometry, material);
	lines.raycast = () => undefined;
	lines.renderOrder = renderOrder;
	return lines;
}

function tracePath(path: TPath2D, ring: readonly [number, number][]): void {
	const [first, ...rest] = ring;
	if (first === undefined) return;
	path.moveTo(first[0], first[1]);
	for (const [x, y] of rest) path.lineTo(x, y);
	if (path.closePath !== undefined) path.closePath();
	else path.lineTo(first[0], first[1]);
}

function makeShapeFill(T: MapThree, polygon: TProjectedPolygon, color: string, opacity: number, z: number): Obj3D | undefined {
	if (T.Shape === undefined || T.ShapeGeometry === undefined || polygon.outer.length < 3) return undefined;
	const shape = new T.Shape();
	tracePath(shape, polygon.outer);
	if (polygon.holes.length > 0 && T.Path !== undefined && shape.holes !== undefined) {
		for (const holeRing of polygon.holes) {
			if (holeRing.length < 3) continue;
			const hole = new T.Path();
			tracePath(hole, holeRing);
			shape.holes.push(hole);
		}
	}
	const geometry = new T.ShapeGeometry([shape]);
	const material = new T.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: T.DoubleSide });
	const mesh = new T.Mesh(geometry, material);
	mesh.position.set(0, 0, z);
	mesh.raycast = () => undefined;
	mesh.renderOrder = ENCLOSURE_RENDER_ORDER;
	return mesh;
}

function stationOutlinePoints(b: TStationBounds, z = -0.4): Float32Array {
	return new Float32Array([b.xMin, b.yMin, z, b.xMax, b.yMin, z, b.xMax, b.yMin, z, b.xMax, b.yMax, z, b.xMax, b.yMax, z, b.xMin, b.yMax, z, b.xMin, b.yMax, z, b.xMin, b.yMin, z]);
}

function offsetZ(points: number[], z: number): Float32Array {
	const out = new Float32Array(points.length);
	for (let i = 0; i < points.length; i += 3) {
		out[i] = points[i] ?? 0;
		out[i + 1] = points[i + 1] ?? 0;
		out[i + 2] = z;
	}
	return out;
}

/** Draws and manages bundled offline flat map geometry, caching borders/graticule per map size and theme palette. */
export class MapOverlay {
	#basemap: Obj3D | undefined;
	#basemapKey: string | undefined;
	#dynamic: Obj3D | undefined;
	#labels: LabelVisual[] = [];

	constructor(private readonly deps: TMapOverlayDeps) {}

	/** Labels created by this overlay so the scene billboards them toward the camera. */
	labels(): LabelVisual[] {
		return this.#labels;
	}

	/** Rebuilds dynamic regions, attribution, and station overlays while reusing cached borders/graticule when unchanged. */
	draw(options: TMapOverlayDraw): void {
		const T = this.deps.three();
		const parent = this.deps.parent();
		if (!T || !parent) return;
		const map = options.map ?? DEFAULT_FLAT_MAP;
		const { palette } = options;

		const key = `${map.width}x${map.height}|${palette.edgeLine}|${palette.sceneText}`;
		if (this.#basemap === undefined || this.#basemapKey !== key) {
			if (this.#basemap !== undefined) disposeGroup(this.#basemap, true);
			const base = new T.Group();
			(base as Obj3D & { name: string }).name = "shu-flat-map-base";
			base.add(makeLineGroup(T, offsetZ(Array.from(flatMapGraticuleSegments(map)), -0.6), palette.edgeLine, 0.22, ENCLOSURE_RENDER_ORDER));
			base.add(makeLineGroup(T, offsetZ(Array.from(flatMapBorderSegments(map)), -0.5), palette.sceneText, 0.65, ENCLOSURE_RENDER_ORDER));
			parent.add(base);
			this.#basemap = base;
			this.#basemapKey = key;
		}

		if (this.#dynamic !== undefined) disposeGroup(this.#dynamic, true);
		this.#labels = [];

		const group = new T.Group();
		(group as Obj3D & { name: string }).name = "shu-flat-map";

		if (options.shapes !== undefined && options.shapes.length > 0) {
			const projection = buildFlatMapProjection(map);
			for (const shape of options.shapes) {
				const selected = shape.id === options.selectedId;
				const color = selected ? palette.compass.accent : palette.strokeOf(palette.compass.accent);
				const outline = collectGeoJsonSegments(shape.geojson, projection);
				if (outline.length > 0) {
					group.add(makeLineGroup(T, offsetZ(outline, -0.35), color, selected ? 0.95 : 0.72, ENCLOSURE_RENDER_ORDER));
				}
				const polygons = collectGeoJsonPolygons(shape.geojson, projection);
				for (const polygon of polygons) {
					const fill = makeShapeFill(T, polygon, color, selected ? 0.28 : 0.14, -0.38);
					if (fill !== undefined) group.add(fill);
				}
			}
		}

		const attribution = makeTroikaText(WORLD_BORDERS_ATTRIBUTION, {
			fontSize: Math.max(2.6, ENCLOSURE_LABEL_HEIGHT * 0.45),
			color: palette.edgeLabel,
			renderOrder: ENCLOSURE_LABEL_RENDER_ORDER,
			anchor: { x: "left", y: "top" },
			emphasis: false,
			laidOut: this.deps.laidOut,
		});
		attribution.object.position.set(-map.width / 2, -map.height / 2 - 4, -0.3);
		group.add(attribution.object);
		this.#labels.push(attribution);

		if (options.stationBounds !== undefined) {
			const b = options.stationBounds;
			group.add(makeLineGroup(T, stationOutlinePoints(b, -0.4), palette.edgeLine, 0.55, ENCLOSURE_RENDER_ORDER));
			const count = options.unplacedCount ?? 0;
			const title = `${READ_STATE.outOfPicture} (${count})`;
			const label = makeTroikaText(title, {
				fontSize: Math.max(3.6, ENCLOSURE_LABEL_HEIGHT * 0.65),
				color: palette.edgeLabel,
				renderOrder: ENCLOSURE_LABEL_RENDER_ORDER,
				anchor: { x: "left", y: "bottom" },
				emphasis: false,
				laidOut: this.deps.laidOut,
			});
			label.object.position.set(b.xMin, b.yMax + 2, -0.3);
			group.add(label.object);
			this.#labels.push(label);
		}

		parent.add(group);
		this.#dynamic = group;
	}

	/** Removes and disposes both the cached basemap and dynamic flat map overlays and labels. */
	clear(): void {
		if (this.#dynamic !== undefined) disposeGroup(this.#dynamic, true);
		if (this.#basemap !== undefined) disposeGroup(this.#basemap, true);
		this.#dynamic = undefined;
		this.#basemap = undefined;
		this.#basemapKey = undefined;
		this.#labels = [];
	}
}
