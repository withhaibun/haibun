/**
 * What a globe draws over its basemap inside Shu's `<a-scene>`: `d3-geo` region outlines (`geosparql:asWKT` and
 * `schema:box`), antimeridian-safe great-circle arcs strictly between readable placed endpoints, one `InstancedMesh`
 * (`InstancedMarks`) drawing a radial column per store density cell, and `troika-three-text` WebGL labels that work
 * inside stereo WebXR headsets (`renderer.xr.isPresenting === true`).
 *
 * The regions, the arcs and the columns are turned as the basemap is, by the unit quaternion that turns the held record toward the viewer.
 */
import { IDENTITY_QUAT, type DrawnLabel, type TQuat4 } from "../domains/graph-types.js";
import type { TBorderChoice } from "../domains/borders.js";
import { READ_STATE } from "../domains/views.js";
import { applyQuaternion, collectGlobeGeoJsonSegments, DEFAULT_GLOBE_RADIUS, globeCellColumnTransform, latLonToSphere } from "../derivations/globe-projection.js";
import { globeSurface } from "../derivations/world-surface.js";
import { attributionOf } from "../derivations/world-lines.js";
import type { TSpatialDensityBucket, TSpatialShape } from "../derivations/spatial-placement.js";
import { ENCLOSURE_LABEL_HEIGHT } from "../derivations/grouping.js";
import { type Basemap, lineSegments, type TTurned, turnTo, type WaterThree } from "./basemap.js";
import { FadingMarks, type TMarkLight } from "./fading-marks.js";
import { ENCLOSURE_LABEL_RENDER_ORDER, ENCLOSURE_RENDER_ORDER, type Obj3D } from "./enclosure.js";
import { InstancedMarks, type TInstancedMark, type TInstancedMarksThree } from "./instanced-marks.js";
import type { TScenePalette } from "./scene-theme.js";
import { makeTroikaText } from "./troika-label.js";
import { makePicturePlane, type PictureThree, type TPictureInput } from "./picture-planes.js";

/** How far a picture plane stands above the sphere, so the ground never covers it. */
const PICTURE_LIFT = 2;

/** Structural slice of the scene's `super-three` used by `GlobeOverlay` (no direct `three` import). */
export type GlobeThree = WaterThree &
	TInstancedMarksThree &
	PictureThree & { CylinderGeometry: new (radiusTop: number, radiusBottom: number, height: number, radialSegments?: number) => unknown };

/** Options for drawing the globe overlay. */
export type TGlobeOverlayDraw = {
	readonly palette: TScenePalette;
	readonly borders: TBorderChoice;
	readonly radius?: number;
	readonly rotation?: TQuat4;
	readonly shapes?: readonly TSpatialShape[];
	readonly selectedId?: string | null;
	/** Flattened XYZ line-segment vertices for great-circle arcs between readable placed endpoints. */
	readonly arcSegments?: readonly number[];
	/** Store or placement density buckets drawn as radial columns inside one `InstancedMesh`. */
	readonly density?: readonly TSpatialDensityBucket[];
	readonly unplacedCount?: number;
	/** Whether the active renderer is currently presenting WebXR (`renderer.xr.isPresenting`). */
	readonly xrPresenting?: boolean;
	/** Pictures of placed records, drawn as planes on the sphere beside their labels. */
	readonly pictures?: readonly TPictureInput[];
};

type TGlobeOverlayDeps = { basemap: Basemap; light: TMarkLight; three: () => GlobeThree | undefined; parent: () => Obj3D | undefined; laidOut: () => void };

/** Draws and manages the offline `super-three` globe, borders, arcs, density `InstancedMesh`, and XR-safe labels. */
export class GlobeOverlay {
	/** The regions and the arcs, the columns, and the labels. The first two turn with the globe, and the labels don't. */
	readonly #marks: Record<"lines" | "columns" | "labels", FadingMarks>;
	/** The groups that turn with the globe. */
	#turned: { readonly lines: TTurned; readonly columns: TTurned } | undefined;
	#columns: InstancedMarks | undefined;
	#drawnCellCount = 0;
	#drawnRecordCount = 0;

	constructor(private readonly deps: TGlobeOverlayDeps) {
		const { light } = deps;
		this.#marks = { lines: new FadingMarks(light), columns: new FadingMarks(light), labels: new FadingMarks(light) };
	}

	/** Labels created by this overlay so the scene billboards them toward the camera (and WebXR headset). */
	labels(): readonly DrawnLabel[] {
		return this.#marks.labels.labels;
	}

	/** Number of density-cell columns drawn in the active `InstancedMesh`. */
	get drawnCellCount(): number {
		return this.#drawnCellCount;
	}

	/** Sum of record counts represented by the active density-cell columns. */
	get drawnRecordCount(): number {
		return this.#drawnRecordCount;
	}

	/** Draws the globe as `options` states it, its columns in the batch it holds. While the basemap is on its way to the globe, no mark has a place. */
	draw(options: TGlobeOverlayDraw): void {
		const T = this.deps.three();
		const parent = this.deps.parent();
		if (!T || !parent) return;

		const radius = options.radius ?? DEFAULT_GLOBE_RADIUS;
		const rotation = options.rotation ?? IDENTITY_QUAT;
		const { palette, borders } = options;
		const { basemap } = this.deps;

		basemap.draw(T, parent, { palette, borders, surface: globeSurface(rotation, radius) });
		if (basemap.unrolling) return this.leave();
		this.#drawnCellCount = 0;
		this.#drawnRecordCount = 0;

		const dynamic = new T.Group() as TTurned;
		dynamic.name = "shu-globe-dynamic";
		const columns = this.#turned?.columns ?? (new T.Group() as TTurned);
		columns.name = "shu-globe-columns";

		if (options.shapes !== undefined && options.shapes.length > 0) {
			for (const shape of options.shapes) {
				const selected = shape.id === options.selectedId;
				const color = selected ? palette.compass.accent : palette.strokeOf(palette.compass.accent);
				const outline = collectGlobeGeoJsonSegments(shape.geojson, radius * 1.004);
				if (outline.length > 0) {
					dynamic.add(lineSegments(T, outline, color, selected ? 0.95 : 0.75));
				}
			}
		}

		if (options.arcSegments !== undefined && options.arcSegments.length > 0) {
			dynamic.add(lineSegments(T, options.arcSegments, palette.compass.accent, 0.8));
		}

		const density = options.density ?? [];
		if (density.length > 0) {
			if (this.#columns === undefined) {
				const colGeo = new T.CylinderGeometry(0.5, 0.5, 1, 6);
				const colMat = new T.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.82 });
				this.#columns = new InstancedMarks(T, colGeo, colMat, { name: "shu-globe-density", renderOrder: ENCLOSURE_RENDER_ORDER });
			}
			const maxCount = density.reduce((best, b) => Math.max(best, b.count), 0);
			const accent = palette.compass.accent;
			const baseStroke = palette.strokeOf(accent);
			const items: TInstancedMark[] = [];
			let total = 0;
			for (const bucket of density) {
				if (bucket.count <= 0) continue;
				const xf = globeCellColumnTransform(bucket.cell, bucket.count, maxCount, radius);
				items.push({ position: xf.position, quaternion: xf.quaternion, scale: xf.scale, color: bucket.count >= maxCount * 0.5 ? accent : baseStroke });
				total += bucket.count;
			}
			const { mesh, replaced } = this.#columns.update(items);
			if (replaced !== undefined) columns.remove(replaced);
			if (mesh !== undefined && !columns.children.includes(mesh)) {
				columns.add(mesh);
			}
			this.#drawnCellCount = items.length;
			this.#drawnRecordCount = total;
		} else {
			this.#columns?.update([]);
		}

		const labels: DrawnLabel[] = [];
		const labelsGroup = new T.Group() as Obj3D & { name: string };
		labelsGroup.name = "shu-globe-labels";
		// WebGL labels via `troika-three-text` render inside stereo WebXR headsets as well as desktop browsers.
		const labelScale = options.xrPresenting === true ? 1.15 : 1;
		const attribution = makeTroikaText(attributionOf(borders), {
			fontSize: Math.max(2.6, ENCLOSURE_LABEL_HEIGHT * 0.45) * labelScale,
			color: palette.edgeLabel,
			renderOrder: ENCLOSURE_LABEL_RENDER_ORDER,
			anchor: { x: "center", y: "top" },
			emphasis: false,
			laidOut: this.deps.laidOut,
		});
		attribution.object.position.set(0, -radius - 10, 0);
		labelsGroup.add(attribution.object);
		labels.push(attribution);

		for (const picture of options.pictures ?? []) {
			const plane = makePicturePlane(
				T,
				picture,
				radius * 0.3,
				applyQuaternion(rotation, latLonToSphere(picture.latitude, picture.longitude, radius + PICTURE_LIFT)),
				ENCLOSURE_LABEL_RENDER_ORDER,
			);
			labelsGroup.add(plane.object);
			labels.push(plane);
		}

		const unplacedCount = options.unplacedCount ?? 0;
		if (unplacedCount > 0) {
			const stationLabel = makeTroikaText(`${READ_STATE.outOfPicture} (${unplacedCount})`, {
				fontSize: Math.max(3.6, ENCLOSURE_LABEL_HEIGHT * 0.65) * labelScale,
				color: palette.edgeLabel,
				renderOrder: ENCLOSURE_LABEL_RENDER_ORDER,
				anchor: { x: "left", y: "bottom" },
				emphasis: false,
				laidOut: this.deps.laidOut,
			});
			stationLabel.object.position.set(radius + 24, radius * 0.6 + 8, 0);
			labelsGroup.add(stationLabel.object);
			labels.push(stationLabel);
		}
		this.#turned = { lines: dynamic, columns };
		this.turn();
		this.#marks.lines.show(parent, dynamic);
		this.#marks.columns.show(parent, columns);
		this.#marks.labels.show(parent, labelsGroup, labels);
	}

	/** Turns the globe's marks as its basemap is turned now. */
	turn(): void {
		if (this.#turned !== undefined) for (const group of Object.values(this.#turned)) turnTo(group, this.deps.basemap.rotation);
	}

	/** Lets the globe's marks go out as the reader leaves it. */
	leave(): void {
		for (const marks of Object.values(this.#marks)) marks.leave();
		this.#forget();
	}

	/** Releases the globe's marks at once. */
	clear(): void {
		for (const marks of Object.values(this.#marks)) marks.clear();
		this.#forget();
	}

	#forget(): void {
		this.#turned = undefined;
		this.#columns = undefined;
		this.#drawnCellCount = 0;
		this.#drawnRecordCount = 0;
	}
}
