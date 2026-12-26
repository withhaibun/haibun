/**
 * Single lazy-loaded host for spatial overlay surfaces (`map` and `globe`).
 * Keeps `d3-geo`, `world-borders.ts`, `spatial-placement.ts`, `globe-projection.ts`, `instanced-marks.ts`, and
 * overlay classes out of `shu-bundle.js` (0 bytes added to pages without a spatial view) and keeps `scene.ts` free
 * of per-surface fields and branches.
 */
import { loadedOnFirstUse } from "../../controllers/element-controller.js";
import type { TBorderChoice } from "../domains/borders.js";
import type { LabelVisual, TQuat4, XYZ } from "../domains/graph-types.js";
import type { TCellCount, TSpatialSurfaceKind } from "../domains/scene-mode.js";
import type { TSpatialCatalog, TSpatialEdgeInput, TSpatialNodeInput } from "../derivations/spatial-placement.js";
import type { Obj3D } from "./enclosure.js";
import type { TMapLegendData } from "./map-surface.js";
import type { GlobeThree } from "./globe-overlay.js";
import type { TScenePalette } from "./scene-theme.js";

/** Uniform input handed to whichever spatial surface is active on each refresh. */
export type TSpatialSurfaceDrawInput = {
	readonly nodes: readonly TSpatialNodeInput[];
	readonly edges: readonly TSpatialEdgeInput[];
	readonly catalog: TSpatialCatalog;
	readonly palette: TScenePalette;
	readonly borders: TBorderChoice;
	readonly selectedId: string | null;
	/** The store's count of each cell. Without it, a surface counts the records the page has loaded. */
	readonly cells?: readonly TCellCount[];
	readonly xrPresenting: boolean;
};

/** One placed or unplaced node position returned by a spatial surface. */
export type TSpatialNodePlace = { readonly x: number; readonly y: number; readonly z?: number; readonly unplaced?: true };

/** Uniform placement/legend/summary result returned by any spatial surface. */
export type TSpatialSurfaceFrame = {
	/** The corners of what the surface draws apart from the records, which a fit frames with them. */
	readonly backdrop: readonly XYZ[];
	readonly places: ReadonlyMap<string, TSpatialNodePlace>;
	readonly legend: TMapLegendData;
	readonly summary: string;
	readonly rotation?: TQuat4;
	readonly hasPickableShapes: boolean;
};

/** Uniform surface contract implemented by both `map-surface.ts` and `globe-surface.ts`. */
export interface ISpatialSurface {
	refresh(input: TSpatialSurfaceDrawInput): TSpatialSurfaceFrame;
	pickShape?(worldX: number, worldY: number): string | undefined;
	labels(): LabelVisual[];
	clear(): void;
}

/** Dependencies passed to construct a lazy spatial surface. */
export type TSpatialSurfaceDeps = { readonly three: () => GlobeThree | undefined; readonly parent: () => Obj3D | undefined; readonly laidOut: () => void };

type TSurfaceLoader = () => Promise<ISpatialSurface>;

const loadMapSurface = loadedOnFirstUse(() => import("./map-surface.js"));
const loadGlobeSurface = loadedOnFirstUse(() => import("./globe-surface.js"));

/** Default loaders importing each surface chunk only when first activated. */
export function defaultSurfaceLoaders(deps: TSpatialSurfaceDeps): Readonly<Record<TSpatialSurfaceKind, TSurfaceLoader>> {
	return {
		map: () => loadMapSurface().then(({ createMapSurface }) => createMapSurface(deps)),
		globe: () => loadGlobeSurface().then(({ createGlobeSurface }) => createGlobeSurface(deps)),
	};
}

/**
 * Owns the active spatial surface kind, lazy chunk loading, cached surface instances, and latest frame state.
 * Adding another spatial surface only adds one loader entry without adding fields or branches to `scene.ts`.
 */
export class SpatialSurfaceHost {
	#activeKind: TSpatialSurfaceKind | undefined;
	#surfaces: Partial<Record<TSpatialSurfaceKind, ISpatialSurface>> = {};
	#loading: Partial<Record<TSpatialSurfaceKind, Promise<void>>> = {};
	#frame: TSpatialSurfaceFrame | undefined;

	constructor(
		private readonly loaders: Readonly<Record<TSpatialSurfaceKind, TSurfaceLoader>>,
		private readonly onError: (cause: unknown) => void = () => undefined,
	) {}

	/** Active spatial surface kind, or `undefined` for non-spatial views. */
	get activeKind(): TSpatialSurfaceKind | undefined {
		return this.#activeKind;
	}

	/** Whether an active spatial surface's lazy chunk is still loading. */
	get awaiting(): boolean {
		return this.#activeKind !== undefined && this.#surfaces[this.#activeKind] === undefined;
	}

	/** Latest placement/legend/summary frame produced by the active surface. */
	get frame(): TSpatialSurfaceFrame | undefined {
		return this.#frame;
	}

	/** Accessible text summary of the latest frame, or `undefined` off spatial views. */
	get summary(): string | undefined {
		return this.#frame?.summary;
	}

	/** Activates `kind` (or deactivates all spatial surfaces when `undefined`), clearing any prior surface on change. */
	activate(kind: TSpatialSurfaceKind | undefined, onLoaded: () => void): void {
		const prev = this.#activeKind;
		if (prev !== undefined && prev !== kind) {
			this.#surfaces[prev]?.clear();
			this.#frame = undefined;
		}
		this.#activeKind = kind;
		if (kind === undefined) return;
		if (this.#surfaces[kind] !== undefined || this.#loading[kind] !== undefined) return;
		this.#loading[kind] = this.loaders[kind]()
			.then((surface) => {
				this.#surfaces[kind] = surface;
				if (this.#activeKind === kind) onLoaded();
			}, this.onError)
			.finally(() => {
				delete this.#loading[kind];
			});
	}

	/** Recomputes and redraws the active loaded surface from what `read` returns; returns `undefined`, without a read, while inactive or still loading. */
	refresh(read: () => TSpatialSurfaceDrawInput): TSpatialSurfaceFrame | undefined {
		const kind = this.#activeKind;
		if (kind === undefined) return undefined;
		const surface = this.#surfaces[kind];
		if (surface === undefined) return undefined;
		const frame = surface.refresh(read());
		this.#frame = frame;
		return frame;
	}

	/** Picks a region shape on the active surface if supported. */
	pickShape(worldX: number, worldY: number): string | undefined {
		const kind = this.#activeKind;
		if (kind === undefined || this.#frame?.hasPickableShapes !== true) return undefined;
		return this.#surfaces[kind]?.pickShape?.(worldX, worldY);
	}

	/** Returns WebGL labels from the active surface so the scene billboards them toward the camera/headset. */
	labels(): LabelVisual[] {
		const kind = this.#activeKind;
		return kind === undefined ? [] : (this.#surfaces[kind]?.labels() ?? []);
	}

	/** Clears all loaded surfaces and frame state. */
	clear(): void {
		for (const surface of Object.values(this.#surfaces)) surface.clear();
		this.#frame = undefined;
	}
}
