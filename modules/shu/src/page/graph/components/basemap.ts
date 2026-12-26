/**
 * What a map and a globe draw beneath their records: the ground, the coast and the borders where the reader draws them. Each surface projects
 * the lines its own way. The ground with the coast, and the borders, are kept apart, so a change of borders builds the borders alone.
 */
import type { GeoPermissibleObjects } from "d3-geo";
import type { TBorderChoice } from "../domains/borders.js";
import { bordersOf, coastline } from "../derivations/world-lines.js";
import { disposeGroup, ENCLOSURE_RENDER_ORDER, type Obj3D } from "./enclosure.js";
import type { GanttThree } from "./gantt-overlay.js";
import type { TScenePalette } from "./scene-theme.js";

const GRATICULE_OPACITY = 0.22;
const COAST_OPACITY = 0.7;
const BORDER_OPACITY = 0.7;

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

	draw(three: GanttThree, parent: Obj3D, { palette, size, borders, project, graticule, ground }: TBasemapDraw): void {
		this.#ground.show(three, parent, [size, palette.background, palette.edgeLine, palette.sceneText].join("|"), () => [
			...(ground?.() ?? []),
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
