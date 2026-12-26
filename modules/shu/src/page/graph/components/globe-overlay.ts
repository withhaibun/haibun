/**
 * The globe overlay inside Shu's `<a-scene>`: renders a `super-three` sphere shell (zero `three-globe`, zero remote
 * tile fetches), `d3-geo` Natural Earth coastlines and 10° graticule, `d3-geo` region outlines (`geosparql:asWKT` and
 * `schema:box`), antimeridian-safe great-circle arcs strictly between readable placed endpoints, one `InstancedMesh`
 * (`InstancedMarks`) drawing a radial column per store density cell, and `troika-three-text` WebGL labels that work
 * inside stereo WebXR headsets (`renderer.xr.isPresenting === true`).
 *
 * One rotated child group holds the sphere, borders, graticule, shapes, arcs, and density columns so they share the
 * exact unit quaternion that turns the held record toward the viewer.
 */
import type { LabelVisual } from "../domains/graph-types.js";
import { WORLD_BORDERS_ATTRIBUTION } from "../domains/world-borders.js";
import { READ_STATE } from "../domains/views.js";
import {
	collectGlobeGeoJsonSegments,
	DEFAULT_GLOBE_RADIUS,
	globeBorderSegments,
	globeCellColumnTransform,
	globeGraticuleSegments,
	IDENTITY_QUAT,
} from "../derivations/globe-projection.js";
import type { TSpatialDensityBucket, TSpatialShape } from "../derivations/spatial-placement.js";
import { ENCLOSURE_LABEL_HEIGHT } from "../derivations/grouping.js";
import { ENCLOSURE_LABEL_RENDER_ORDER, ENCLOSURE_RENDER_ORDER, disposeGroup, type Obj3D } from "./enclosure.js";
import type { GanttThree } from "./gantt-overlay.js";
import { InstancedMarks, type TInstancedMark, type TInstancedMarksThree, type TQuat4 } from "./instanced-marks.js";
import type { TScenePalette } from "./scene-theme.js";
import { makeTroikaText } from "./troika-label.js";

/** Structural slice of the scene's `super-three` used by `GlobeOverlay` (no direct `three` import). */
export type GlobeThree = GanttThree &
	TInstancedMarksThree & {
		SphereGeometry: new (radius: number, widthSegments?: number, heightSegments?: number) => unknown;
		CylinderGeometry: new (radiusTop: number, radiusBottom: number, height: number, radialSegments?: number) => unknown;
	};

/** Options for drawing the globe overlay. */
export type TGlobeOverlayDraw = {
	readonly palette: TScenePalette;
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
};

type TGlobeOverlayDeps = { three: () => GlobeThree | undefined; parent: () => Obj3D | undefined; laidOut: () => void };

type TGroupWithQuat = Obj3D & { name: string; quaternion: { set(x: number, y: number, z: number, w: number): void } };

function makeLineSegments(T: GlobeThree, points: Float32Array | readonly number[], color: string, opacity: number, renderOrder: number): Obj3D {
	const geometry = new T.BufferGeometry();
	geometry.setAttribute("position", new T.Float32BufferAttribute(Array.isArray(points) ? points : Array.from(points), 3));
	const material = new T.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false });
	const lines = new T.LineSegments(geometry, material);
	lines.raycast = () => undefined;
	lines.renderOrder = renderOrder;
	return lines;
}

/** Draws and manages the offline `super-three` globe, borders, arcs, density `InstancedMesh`, and XR-safe labels. */
export class GlobeOverlay {
	#root: Obj3D | undefined;
	#body: TGroupWithQuat | undefined;
	#basemap: Obj3D | undefined;
	#basemapKey: string | undefined;
	#dynamic: Obj3D | undefined;
	#labelsGroup: Obj3D | undefined;
	#marks: InstancedMarks | undefined;
	#labels: LabelVisual[] = [];
	#drawnCellCount = 0;
	#drawnRecordCount = 0;

	constructor(private readonly deps: TGlobeOverlayDeps) {}

	/** Labels created by this overlay so the scene billboards them toward the camera (and WebXR headset). */
	labels(): LabelVisual[] {
		return this.#labels;
	}

	/** Number of density-cell columns drawn in the active `InstancedMesh`. */
	get drawnCellCount(): number {
		return this.#drawnCellCount;
	}

	/** Sum of record counts represented by the active density-cell columns. */
	get drawnRecordCount(): number {
		return this.#drawnRecordCount;
	}

	/** Applies `rotation` to the rigid globe body group in place without rebuilding geometry. */
	setRotation(rotation: TQuat4): void {
		this.#body?.quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w);
	}

	/** Rebuilds dynamic shapes, arcs, density columns, and WebGL labels while reusing the cached sphere, graticule, and borders when unchanged. */
	draw(options: TGlobeOverlayDraw): void {
		const T = this.deps.three();
		const parent = this.deps.parent();
		if (!T || !parent) return;

		const radius = options.radius ?? DEFAULT_GLOBE_RADIUS;
		const rotation = options.rotation ?? IDENTITY_QUAT;
		const { palette } = options;

		if (this.#root === undefined || this.#body === undefined) {
			const root = new T.Group() as Obj3D & { name: string };
			root.name = "shu-globe-root";
			const body = new T.Group() as TGroupWithQuat;
			body.name = "shu-globe";
			root.add(body);
			parent.add(root);
			this.#root = root;
			this.#body = body;
		}
		const root = this.#root;
		const body = this.#body;
		body.quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w);

		const key = `${radius}|${palette.background}|${palette.edgeLine}|${palette.sceneText}`;
		if (this.#basemap === undefined || this.#basemapKey !== key) {
			if (this.#basemap !== undefined) disposeGroup(this.#basemap, true);
			const base = new T.Group() as Obj3D & { name: string };
			base.name = "shu-globe-base";
			// Slightly inset sphere shell so coastlines and shapes on `radius * 1.001+` never z-fight.
			const shellGeo = new T.SphereGeometry(radius * 0.992, 48, 24);
			const shellMat = new T.MeshBasicMaterial({ color: palette.background, transparent: true, opacity: 0.92, depthWrite: true });
			const shell = new T.Mesh(shellGeo, shellMat);
			shell.raycast = () => undefined;
			shell.renderOrder = ENCLOSURE_RENDER_ORDER - 1;
			base.add(shell);
			base.add(makeLineSegments(T, globeGraticuleSegments(radius), palette.edgeLine, 0.22, ENCLOSURE_RENDER_ORDER));
			base.add(makeLineSegments(T, globeBorderSegments(radius), palette.sceneText, 0.72, ENCLOSURE_RENDER_ORDER));
			body.add(base);
			this.#basemap = base;
			this.#basemapKey = key;
		}

		this.#marks?.dispose();
		this.#marks = undefined;
		if (this.#dynamic !== undefined) disposeGroup(this.#dynamic, true);
		if (this.#labelsGroup !== undefined) disposeGroup(this.#labelsGroup, true);
		this.#labels = [];
		this.#drawnCellCount = 0;
		this.#drawnRecordCount = 0;

		const dynamic = new T.Group() as Obj3D & { name: string };
		dynamic.name = "shu-globe-dynamic";

		if (options.shapes !== undefined && options.shapes.length > 0) {
			for (const shape of options.shapes) {
				const selected = shape.id === options.selectedId;
				const color = selected ? palette.compass.accent : palette.strokeOf(palette.compass.accent);
				const outline = collectGlobeGeoJsonSegments(shape.geojson, radius * 1.004);
				if (outline.length > 0) {
					dynamic.add(makeLineSegments(T, outline, color, selected ? 0.95 : 0.75, ENCLOSURE_RENDER_ORDER));
				}
			}
		}

		if (options.arcSegments !== undefined && options.arcSegments.length > 0) {
			dynamic.add(makeLineSegments(T, options.arcSegments, palette.compass.accent, 0.8, ENCLOSURE_RENDER_ORDER));
		}

		const density = options.density ?? [];
		if (density.length > 0) {
			const maxCount = density.reduce((best, b) => Math.max(best, b.count), 0);
			const colGeo = new T.CylinderGeometry(0.5, 0.5, 1, 6);
			const colMat = new T.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.82 });
			const marks = new InstancedMarks(T, colGeo, colMat, { name: "shu-globe-density", renderOrder: ENCLOSURE_RENDER_ORDER });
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
			const { mesh } = marks.update(items);
			if (mesh !== undefined) {
				mesh.raycast = () => undefined;
				dynamic.add(mesh);
			}
			this.#marks = marks;
			this.#drawnCellCount = items.length;
			this.#drawnRecordCount = total;
		}
		body.add(dynamic);
		this.#dynamic = dynamic;

		const labelsGroup = new T.Group() as Obj3D & { name: string };
		labelsGroup.name = "shu-globe-labels";
		// WebGL labels via `troika-three-text` render inside stereo WebXR headsets as well as desktop browsers.
		const labelScale = options.xrPresenting === true ? 1.15 : 1;
		const attribution = makeTroikaText(WORLD_BORDERS_ATTRIBUTION, {
			fontSize: Math.max(2.6, ENCLOSURE_LABEL_HEIGHT * 0.45) * labelScale,
			color: palette.edgeLabel,
			renderOrder: ENCLOSURE_LABEL_RENDER_ORDER,
			anchor: { x: "center", y: "top" },
			emphasis: false,
			laidOut: this.deps.laidOut,
		});
		attribution.object.position.set(0, -radius - 10, 0);
		labelsGroup.add(attribution.object);
		this.#labels.push(attribution);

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
			this.#labels.push(stationLabel);
		}
		root.add(labelsGroup);
		this.#labelsGroup = labelsGroup;
	}

	/** Removes and disposes the globe overlay, cached basemap, instanced density batch, and WebGL labels. */
	clear(): void {
		this.#marks?.dispose();
		this.#marks = undefined;
		if (this.#root !== undefined) disposeGroup(this.#root, true);
		this.#root = undefined;
		this.#body = undefined;
		this.#basemap = undefined;
		this.#basemapKey = undefined;
		this.#dynamic = undefined;
		this.#labelsGroup = undefined;
		this.#labels = [];
		this.#drawnCellCount = 0;
		this.#drawnRecordCount = 0;
	}
}
