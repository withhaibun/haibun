/**
 * What a map and a globe draw beneath their records: the ground, the water, the coast and the borders where the reader draws them. Each surface projects
 * the lines its own way. The ground with the coast, and the borders, are kept apart, so a change of borders builds the borders alone.
 */
import type { GeoPermissibleObjects } from "d3-geo";
import type { TBorderChoice } from "../domains/borders.js";
import { bordersOf, coastline, landRings } from "../derivations/world-lines.js";
import { disposeGroup, ENCLOSURE_RENDER_ORDER, type Obj3D } from "./enclosure.js";
import type { GanttThree } from "./gantt-overlay.js";
import type { TScenePalette } from "./scene-theme.js";

const GRATICULE_OPACITY = 0.22;
const COAST_OPACITY = 0.7;
const BORDER_OPACITY = 0.7;
const WATER_OPACITY = 0.18;
/** The width and height of the picture of the water, about a sixth of a degree to a pixel. */
const [WATER_WIDTH, WATER_HEIGHT] = [2048, 1024];

/** Structural slice of the scene's `super-three` that draws the water. */
export type WaterThree = GanttThree & { CanvasTexture: new (canvas: HTMLCanvasElement) => unknown };

let sharedWater: unknown;

/** The picture of the water that each map and globe shares, equirectangular from 180°W to 180°E: white, so the material's colour tints it, and transparent on land. */
function waterTexture(three: WaterThree): unknown {
	if (sharedWater !== undefined) return sharedWater;
	const canvas = Object.assign(document.createElement("canvas"), { width: WATER_WIDTH, height: WATER_HEIGHT });
	const context = canvas.getContext("2d");
	if (context === null) throw new Error("the canvas refused a 2d context, so the water of a map can't be painted");
	context.beginPath();
	context.rect(0, 0, WATER_WIDTH, WATER_HEIGHT);
	for (const ring of landRings()) {
		for (const [at, [longitude, latitude]] of ring.entries())
			context[at === 0 ? "moveTo" : "lineTo"](((longitude + 180) / 360) * WATER_WIDTH, ((90 - latitude) / 180) * WATER_HEIGHT);
		context.closePath();
	}
	context.fillStyle = "#ffffff";
	context.fill("evenodd");
	sharedWater = new three.CanvasTexture(canvas);
	return sharedWater;
}

/** Returns the water on `surface`, whose texture coordinates go from 180°W to 180°E and from the south pole to the north pole. A pointer passes through it. */
export function waterOn(three: WaterThree, surface: unknown, color: string): Obj3D {
	const water = new three.Mesh(surface, new three.MeshBasicMaterial({ map: waterTexture(three), color, transparent: true, opacity: WATER_OPACITY, depthWrite: false }));
	water.raycast = () => undefined;
	water.renderOrder = ENCLOSURE_RENDER_ORDER - 1;
	return water;
}

/** Returns the line segments of `points`, which a pointer passes through. */
export function lineSegments(three: GanttThree, points: readonly number[], color: string, opacity: number): Obj3D {
	const geometry = new three.BufferGeometry();
	geometry.setAttribute("position", new three.Float32BufferAttribute([...points], 3));
	const lines = new three.LineSegments(geometry, new three.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
	lines.raycast = () => undefined;
	lines.renderOrder = ENCLOSURE_RENDER_ORDER;
	return lines;
}

/** A group that is built again only where its key changes. */
class KeptGroup {
	#held: { readonly key: string; readonly group: Obj3D } | undefined;

	constructor(private readonly name: string) {}

	show(three: GanttThree, parent: Obj3D, key: string, build: () => readonly Obj3D[]): void {
		if (this.#held?.key === key) return;
		this.clear();
		const group = Object.assign(new three.Group(), { name: this.name });
		for (const object of build()) group.add(object);
		parent.add(group);
		this.#held = { key, group };
	}

	clear(): void {
		if (this.#held !== undefined) disposeGroup(this.#held.group, true);
		this.#held = undefined;
	}
}

export type TBasemapDraw = {
	readonly palette: TScenePalette;
	/** What the surface's size is, which its projection depends on. */
	readonly size: string;
	readonly borders: TBorderChoice;
	/** Returns the points of the segments that the surface projects lines to. */
	readonly project: (lines: GeoPermissibleObjects) => readonly number[];
	readonly graticule: () => readonly number[];
	/** Returns the surface's water, from `waterOn`. */
	readonly water: () => Obj3D;
	/** Returns what the surface draws beneath its lines, such as a globe's sphere. */
	readonly ground?: () => readonly Obj3D[];
};

export class Basemap {
	readonly #ground: KeptGroup;
	readonly #borders: KeptGroup;

	/** @param name The name of the surface's group in the scene, which its parts' names start with. */
	constructor(name: string) {
		this.#ground = new KeptGroup(`${name}-base`);
		this.#borders = new KeptGroup(`${name}-borders`);
	}

	draw(three: GanttThree, parent: Obj3D, { palette, size, borders, project, graticule, water, ground }: TBasemapDraw): void {
		this.#ground.show(three, parent, [size, palette.background, palette.water, palette.edgeLine, palette.sceneText].join("|"), () => [
			...(ground?.() ?? []),
			water(),
			lineSegments(three, graticule(), palette.edgeLine, GRATICULE_OPACITY),
			lineSegments(three, project(coastline()), palette.sceneText, COAST_OPACITY),
		]);
		this.#borders.show(three, parent, [size, palette.sceneText, borders].join("|"), () => {
			const lines = bordersOf(borders);
			return lines === undefined ? [] : [lineSegments(three, project(lines), palette.sceneText, BORDER_OPACITY)];
		});
	}

	clear(): void {
		this.#ground.clear();
		this.#borders.clear();
	}
}
