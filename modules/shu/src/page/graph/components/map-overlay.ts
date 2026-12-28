/**
 * What a flat map draws over its basemap: the regions, the attribution, and the box of the `READ_STATE.outOfPicture` station beside it. They come in
 * once the basemap has arrived at the map's projection.
 * Reuses the scene's own `super-three` instance via structural types (no direct `three` import) and styles
 * strictly from `TScenePalette` (`scene-theme.ts`) so light, dark, and monochrome themes all contrast properly.
 */
import type { DrawnLabel } from "../domains/graph-types.js";
import type { TBorderChoice } from "../domains/borders.js";
import { READ_STATE } from "../domains/views.js";
import {
	buildFlatMapProjection,
	collectGeoJsonPolygons,
	collectGeoJsonSegments,
	projectFlatMap,
	type TFlatMap,
	type TProjectedPolygon,
} from "../derivations/spatial-projection.js";
import { flatSurface } from "../derivations/world-surface.js";
import { attributionOf } from "../derivations/world-lines.js";
import type { TSpatialShape, TStationBounds } from "../derivations/spatial-placement.js";
import { ENCLOSURE_LABEL_HEIGHT } from "../derivations/grouping.js";
import { type Basemap, lineSegments, type WaterThree } from "./basemap.js";
import { FadingMarks, type TMarkLight } from "./fading-marks.js";
import { ENCLOSURE_LABEL_RENDER_ORDER, ENCLOSURE_RENDER_ORDER, type Obj3D } from "./enclosure.js";
import type { TScenePalette } from "./scene-theme.js";
import { makeTroikaText } from "./troika-label.js";
import { makePicturePlane, type PictureThree, type TPictureInput } from "./picture-planes.js";

/** Optional polygon fill constructors present on `super-three` at runtime. */
type TPath2D = { moveTo(x: number, y: number): void; lineTo(x: number, y: number): void; closePath?(): void };
type TShape2D = TPath2D & { holes?: TPath2D[] };
type TShapeThree = { Path?: new () => TPath2D; Shape?: new () => TShape2D; ShapeGeometry?: new (shapes: readonly unknown[]) => unknown };

/** Structural slice of the scene's `super-three` used by `MapOverlay`. */
export type MapThree = WaterThree & TShapeThree & PictureThree;

/** Options for drawing the flat map overlay. */
export type TMapOverlayDraw = {
	readonly palette: TScenePalette;
	readonly borders: TBorderChoice;
	readonly map: TFlatMap;
	readonly shapes?: readonly TSpatialShape[];
	readonly selectedId?: string | null;
	readonly stationBounds?: TStationBounds;
	readonly unplacedCount?: number;
	/** Pictures of placed records, drawn as planes on the map beside their labels. */
	readonly pictures?: readonly TPictureInput[];
};

type TMapOverlayDeps = { basemap: Basemap; light: TMarkLight; three: () => MapThree | undefined; parent: () => Obj3D | undefined; laidOut: () => void };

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
	mesh.renderOrder = ENCLOSURE_RENDER_ORDER;
	return mesh;
}

function stationOutlinePoints(b: TStationBounds, z = -0.4): number[] {
	return [b.xMin, b.yMin, z, b.xMax, b.yMin, z, b.xMax, b.yMin, z, b.xMax, b.yMax, z, b.xMax, b.yMax, z, b.xMin, b.yMax, z, b.xMin, b.yMax, z, b.xMin, b.yMin, z];
}

/** Returns the points of segments at `z`. */
const offsetZ = (points: readonly number[], z: number): number[] => points.map((value, at) => (at % 3 === 2 ? z : value));

/** Draws a flat map's marks, and its basemap beneath them. */
export class MapOverlay {
	readonly #marks: FadingMarks;

	constructor(private readonly deps: TMapOverlayDeps) {
		this.#marks = new FadingMarks(deps.light);
	}

	/** Labels created by this overlay so the scene billboards them toward the camera. */
	labels(): readonly DrawnLabel[] {
		return this.#marks.labels;
	}

	/** Draws the map as `options` states it. While the basemap is on its way to the map's projection, the marks of the projection it leaves go out. */
	draw(options: TMapOverlayDraw): void {
		const T = this.deps.three();
		const parent = this.deps.parent();
		if (!T || !parent) return;
		const { basemap } = this.deps;
		const { map, palette, borders } = options;

		basemap.draw(T, parent, { palette, borders, surface: flatSurface(map) });
		if (basemap.unrolling) return this.#marks.leave();

		const projection = buildFlatMapProjection(map);
		const labels: DrawnLabel[] = [];
		const group = new T.Group();
		(group as Obj3D & { name: string }).name = "shu-flat-map";

		if (options.shapes !== undefined && options.shapes.length > 0) {
			for (const shape of options.shapes) {
				const selected = shape.id === options.selectedId;
				const color = selected ? palette.compass.accent : palette.strokeOf(palette.compass.accent);
				const outline = collectGeoJsonSegments(shape.geojson, projection);
				if (outline.length > 0) {
					group.add(lineSegments(T, offsetZ(outline, -0.35), color, selected ? 0.95 : 0.72));
				}
				const polygons = collectGeoJsonPolygons(shape.geojson, projection);
				for (const polygon of polygons) {
					const fill = makeShapeFill(T, polygon, color, selected ? 0.28 : 0.14, -0.38);
					if (fill !== undefined) group.add(fill);
				}
			}
		}

		for (const picture of options.pictures ?? []) {
			const at = projectFlatMap(picture.latitude, picture.longitude, map);
			if (at === undefined) continue;
			const plane = makePicturePlane(T, picture, map.width * 0.04, { ...at, z: 1 }, ENCLOSURE_LABEL_RENDER_ORDER);
			group.add(plane.object);
			labels.push(plane);
		}

		const attribution = makeTroikaText(attributionOf(borders), {
			fontSize: Math.max(2.6, ENCLOSURE_LABEL_HEIGHT * 0.45),
			color: palette.edgeLabel,
			renderOrder: ENCLOSURE_LABEL_RENDER_ORDER,
			anchor: { x: "left", y: "top" },
			emphasis: false,
			laidOut: this.deps.laidOut,
		});
		attribution.object.position.set(-map.width / 2, -map.height / 2 - 4, -0.3);
		group.add(attribution.object);
		labels.push(attribution);

		if (options.stationBounds !== undefined) {
			const b = options.stationBounds;
			group.add(lineSegments(T, stationOutlinePoints(b, -0.4), palette.edgeLine, 0.55));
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
			labels.push(label);
		}

		this.#marks.show(parent, group, labels);
	}

	/** Lets the map's marks go out as the reader leaves it. */
	leave(): void {
		this.#marks.leave();
	}

	/** Releases the map's marks at once. */
	clear(): void {
		this.#marks.clear();
	}
}
