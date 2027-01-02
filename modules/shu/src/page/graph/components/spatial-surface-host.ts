/**
 * Single lazy-loaded host for spatial overlay surfaces (`map` and `globe`), and for the basemap they share, which it takes from one to the other.
 * Keeps `d3-geo`, `world-borders.ts`, `spatial-placement.ts`, `globe-projection.ts`, `instanced-marks.ts`, and
 * overlay classes out of `shu-bundle.js` (0 bytes added to pages without a spatial view) and keeps `scene.ts` free
 * of per-surface fields and branches.
 */
import { loadedOnFirstUse } from "../../controllers/element-controller.js";
import type { TBorderChoice } from "../domains/borders.js";
import type { TMapProjection } from "../domains/projections.js";
import type { LabelVisual, TQuat4, XYZ } from "../domains/graph-types.js";
import type { TCellCount, TSpatialSurfaceKind } from "../domains/scene-mode.js";
import type { TPictureInput } from "./picture-planes.js";
import { sphereAlong } from "../derivations/project.js";
import type { TSpatialCatalog, TSpatialEdgeInput, TSpatialNodeInput } from "../derivations/spatial-placement.js";
import type { Basemap } from "./basemap.js";
import type { Obj3D } from "./enclosure.js";
import type { TMarkLight } from "./fading-marks.js";
import type { TMapLegendData } from "./map-surface.js";
import type { GlobeThree } from "./globe-overlay.js";
import type { TScenePalette } from "./scene-theme.js";

/** A record that a surface which turns shows to the camera: its id, and the turn of the camera, so the record faces it from wherever the reader took it. */
export type TFacing = { readonly id: string; readonly camera: TQuat4 };

/** What a spatial surface places and draws. */
export type TSpatialSurfaceDrawInput = {
	readonly nodes: readonly TSpatialNodeInput[];
	readonly edges: readonly TSpatialEdgeInput[];
	readonly catalog: TSpatialCatalog;
	readonly palette: TScenePalette;
	readonly borders: TBorderChoice;
	readonly projection: TMapProjection;
	readonly selectedId: string | null;
	/** The record a reader points at outside the graph. */
	readonly facing?: TFacing;
	/** The store's count of each cell. Without it, a surface counts the records the page has loaded. */
	readonly cells?: readonly TCellCount[];
	/** The pictures of placed records the scene has read through their Files' content links. */
	readonly pictures?: readonly TPictureInput[];
	readonly xrPresenting: boolean;
};

/** One placed or unplaced node position returned by a spatial surface. */
export type TSpatialNodePlace = { readonly x: number; readonly y: number; readonly z?: number; readonly unplaced?: true };

/** What a spatial surface placed: where each record stands, what the page states of it, and how it is drawn. */
export type TSpatialSurfaceFrame = {
	/** Draws it, once the records set out for their places. */
	readonly draw: () => void;
	/** The corners of what the surface draws apart from the records, which a fit frames with them. */
	readonly backdrop: readonly XYZ[];
	readonly places: ReadonlyMap<string, TSpatialNodePlace>;
	readonly legend: TMapLegendData;
	readonly summary: string;
	readonly rotation?: TQuat4;
	/** The id of the region drawn at a point of the plane of a map. */
	readonly shapeAt?: (worldX: number, worldY: number) => string | undefined;
	/** The radius of the ground of a globe about the scene's origin, which covers what lies behind it. A map has none. */
	readonly groundRadius?: number;
};

/** Uniform surface contract implemented by both `map-surface.ts` and `globe-surface.ts`. */
export interface ISpatialSurface {
	/** Places the records, and draws nothing until the frame it returns is drawn. */
	place(input: TSpatialSurfaceDrawInput): TSpatialSurfaceFrame;
	labels(): readonly LabelVisual[];
	/** Turns the surface's marks as its basemap is turned. */
	turn?(): void;
	/** Lets the surface's marks go out. */
	leave(): void;
	/** Releases the surface's marks at once. */
	clear(): void;
}

/** What the host does with the basemap that its surfaces draw. */
export type TGround = Pick<Basemap, "move" | "share" | "turning" | "leave" | "clear">;

/** Dependencies passed to construct a lazy spatial surface. */
export type TSpatialSurfaceDeps = {
	readonly light: TMarkLight;
	readonly three: () => GlobeThree | undefined;
	readonly parent: () => Obj3D | undefined;
	readonly laidOut: () => void;
};
/** What a surface draws with, the scene's one basemap among them. */
export type TSurfaceParts = TSpatialSurfaceDeps & { readonly basemap: Basemap };

type TSurfaceLoader = () => Promise<{ readonly surface: ISpatialSurface; readonly ground: TGround }>;

const loadBasemap = loadedOnFirstUse(() => import("./basemap.js"));
const loadMapSurface = loadedOnFirstUse(() => import("./map-surface.js"));
const loadGlobeSurface = loadedOnFirstUse(() => import("./globe-surface.js"));

/** Default loaders importing each surface chunk only when first activated. */
export function defaultSurfaceLoaders(deps: TSpatialSurfaceDeps): Readonly<Record<TSpatialSurfaceKind, TSurfaceLoader>> {
	let shared: Basemap | undefined;
	const over = async (create: Promise<(parts: TSurfaceParts) => ISpatialSurface>): ReturnType<TSurfaceLoader> => {
		const [{ Basemap }, createSurface] = await Promise.all([loadBasemap(), create]);
		const basemap = (shared ??= new Basemap(deps.light));
		return { surface: createSurface({ ...deps, basemap }), ground: basemap };
	};
	return {
		map: () => over(loadMapSurface().then(({ createMapSurface }) => createMapSurface)),
		globe: () => over(loadGlobeSurface().then(({ createGlobeSurface }) => createGlobeSurface)),
	};
}

/**
 * Owns the spatial surface of the chosen view, lazy chunk loading, cached surface instances, the frame placed last and the one the picture shows. A surface that is chosen and placed isn't drawn until
 * `draw`, so the picture keeps the surface before it while the records' places are computed, and what a reader points at is read from the surface that is drawn.
 * Adding another spatial surface only adds one loader entry without adding fields or branches to `scene.ts`.
 */
export class SpatialSurfaceHost {
	#activeKind: TSpatialSurfaceKind | undefined;
	/** What the picture shows, and the surface that drew it. */
	#drawn: { readonly surface: ISpatialSurface; readonly frame: TSpatialSurfaceFrame } | undefined;
	#surfaces: Partial<Record<TSpatialSurfaceKind, ISpatialSurface>> = {};
	/** The load of each surface's code that was asked for. One that ended without a surface isn't asked for again, since the page holds its refusal until a reload. */
	#loads: Partial<Record<TSpatialSurfaceKind, "under way" | "ended">> = {};
	#frame: TSpatialSurfaceFrame | undefined;
	#ground: TGround | undefined;

	constructor(
		private readonly loaders: Readonly<Record<TSpatialSurfaceKind, TSurfaceLoader>>,
		private readonly onError: (cause: unknown) => void = () => undefined,
	) {}

	/** The spatial surface kind of the chosen view, or `undefined` for non-spatial views. */
	get activeKind(): TSpatialSurfaceKind | undefined {
		return this.#activeKind;
	}

	/** Whether an active spatial surface's lazy chunk is still loading. */
	get awaiting(): boolean {
		return this.#activeKind !== undefined && this.#loads[this.#activeKind] === "under way";
	}

	/** What the surface of the chosen view placed last. */
	get frame(): TSpatialSurfaceFrame | undefined {
		return this.#frame;
	}

	/** Accessible text summary of the latest frame, or `undefined` off spatial views. */
	get summary(): string | undefined {
		return this.#frame?.summary;
	}

	/** Chooses the surface `kind`, or none when it's `undefined`. `onEnded` runs once the load of the active surface's code has ended. Where it failed, the scene has no surface to draw and lays its records out without one. */
	activate(kind: TSpatialSurfaceKind | undefined, onEnded: () => void): void {
		if (kind !== this.#activeKind) this.#frame = undefined;
		this.#activeKind = kind;
		if (kind === undefined) return;
		if (this.#loads[kind] !== undefined) return;
		this.#loads[kind] = "under way";
		void this.loaders[kind]()
			.then(
				({ surface, ground }) => {
					this.#surfaces[kind] = surface;
					this.#ground = ground;
				},
				(cause: unknown) => this.onError(cause),
			)
			.then(() => {
				this.#loads[kind] = "ended";
				if (this.#activeKind === kind) onEnded();
			});
	}

	/** Places the records of what `read` returns on the surface of the chosen view; returns `undefined`, without a read, where it has none or its code is still loading. */
	place(read: () => TSpatialSurfaceDrawInput): TSpatialSurfaceFrame | undefined {
		const kind = this.#activeKind;
		if (kind === undefined) return undefined;
		const surface = this.#surfaces[kind];
		if (surface === undefined) return undefined;
		const frame = surface.place(read());
		this.#frame = frame;
		return frame;
	}

	/** Draws what was placed last. The marks of the surface drawn before go out, and the basemap sets out for the next surface, or goes out where there is none. */
	draw(): void {
		if (this.awaiting) return;
		const [kind, frame, was] = [this.#activeKind, this.#frame, this.#drawn];
		const surface = kind === undefined ? undefined : this.#surfaces[kind];
		this.#drawn = surface === undefined || frame === undefined ? undefined : { surface, frame };
		if (was !== undefined && was.surface !== surface) was.surface.leave();
		if (was !== undefined && this.#drawn === undefined) this.#ground?.leave();
		frame?.draw();
	}

	/** Draws again what the picture shows. */
	redraw(): void {
		this.#drawn?.frame.draw();
	}

	/** Returns the region drawn at a point of the plane of a map. */
	pickShape(worldX: number, worldY: number): string | undefined {
		return this.#drawn?.frame.shapeAt?.(worldX, worldY);
	}

	/** Returns how far along the ray it meets the ground of a globe, undefined off a globe and where it misses the globe. */
	groundAlong(origin: XYZ, along: XYZ): number | undefined {
		const radius = this.#drawn?.frame.groundRadius;
		return radius === undefined ? undefined : sphereAlong(radius, origin, along);
	}

	/** Whether a globe draws the arc of a link between the records `from` and `to`, which it does between two places apart from each other. */
	drawsArc(from: string, to: string): boolean {
		const { groundRadius, places } = this.#drawn?.frame ?? {};
		const [a, b] = [places?.get(from), places?.get(to)];
		if (groundRadius === undefined || a === undefined || b === undefined || a.unplaced || b.unplaced) return false;
		return a.x !== b.x || a.y !== b.y || a.z !== b.z;
	}

	/** Returns WebGL labels from the drawn surface so the scene billboards them toward the camera/headset. */
	labels(): readonly LabelVisual[] {
		return this.#drawn?.surface.labels() ?? [];
	}

	/** Draws the basemap at `share` of its way from the surface it was drawn on. Returns whether it arrives, after which the marks of the surface have their places. */
	move(share: number): boolean {
		const arrives = this.#ground?.move(share) ?? false;
		this.#drawn?.surface.turn?.();
		return arrives;
	}

	/** How much of its way the basemap has come. */
	get share(): number {
		return this.#ground?.share ?? 1;
	}

	/** The path of a record on a globe that turns, from its place as the turn starts, or undefined where none turns. */
	get turning(): TGround["turning"] {
		return this.#ground?.turning;
	}

	/** Clears all loaded surfaces, the basemap and frame state, and leaves no surface active. */
	clear(): void {
		this.#activeKind = undefined;
		for (const surface of Object.values(this.#surfaces)) surface.clear();
		this.#ground?.clear();
		this.#frame = this.#drawn = undefined;
	}
}
