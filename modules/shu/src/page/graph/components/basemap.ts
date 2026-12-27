/**
 * What a map and a globe draw beneath their records: the ground, the water, the graticule, the coast, and the borders where the reader draws them. One
 * basemap serves every map and globe of a scene. It holds the longitude and latitude of each vertex, so a change of surface unrolls the globe into the map, or
 * one projection into another, along the same eased path as the records on it. The ground with the coast, and the borders, are kept apart, so a
 * change of borders builds the borders alone.
 */
import type { TBorderChoice } from "../domains/borders.js";
import { IDENTITY_QUAT, type TQuat4, type XYZ } from "../domains/graph-types.js";
import { applyQuaternion, inverseTurn, multiplyQuaternions, turnBetween } from "../derivations/globe-projection.js";
import { type PaintedThree, paintedTexture } from "../derivations/painted-texture.js";
import { bordersOf, coastline, landRings } from "../derivations/world-lines.js";
import { graticuleLines, segmentPositions, type TWorldSurface } from "../derivations/world-surface.js";
import { disposeGroup, ENCLOSURE_RENDER_ORDER, type Obj3D } from "./enclosure.js";
import type { GanttThree } from "./gantt-overlay.js";
import type { TScenePalette } from "./scene-theme.js";
import { FadingMarks, type TMarkLight } from "./fading-marks.js";

const GRATICULE_OPACITY = 0.22;
const COAST_OPACITY = 0.7;
const BORDER_OPACITY = 0.7;
const WATER_OPACITY = 0.18;
const GROUND_OPACITY = 0.92;
/** How far each part lies above the surface, or beneath it, as a share of the globe's radius: far enough apart that neither draws through the other. */
const LIFT = { ground: -0.008, water: -0.004, graticule: 0.0005, lines: 0.001 } as const;
/** The width and height of the picture of the water, about a sixth of a degree to a pixel. */
const [WATER_WIDTH, WATER_HEIGHT] = [2048, 1024];
/** The parts of a sheet around the world, 5° each, and from pole to pole, 1° each, since a projection stretches the latitudes unevenly within a part and the picture evenly. */
const SHEET_PARTS = [72, 180] as const;

type TPositions = { readonly array: Float32Array; needsUpdate: boolean };
type TPlacedObject = Obj3D & { frustumCulled: boolean; readonly geometry: { readonly attributes: { readonly position: TPositions } } };
/** A group that is turned as the globe is. */
export type TTurned = Obj3D & { name: string; readonly quaternion: { set(x: number, y: number, z: number, w: number): void } };

export const turnTo = ({ quaternion }: TTurned, { x, y, z, w }: TQuat4): void => quaternion.set(x, y, z, w);

/** Structural slice of the scene's `super-three` that draws the basemap. */
export type WaterThree = GanttThree & PaintedThree & { PlaneGeometry: new (width: number, height: number, columns?: number, rows?: number) => unknown };

/** The picture of the water, equirectangular from 180°W to 180°E: white, so the material's colour tints it, and transparent on land. */
const waterTexture = paintedTexture("the water of a map", [WATER_WIDTH, WATER_HEIGHT], (context) => {
	context.beginPath();
	context.rect(0, 0, WATER_WIDTH, WATER_HEIGHT);
	for (const ring of landRings()) {
		for (const [at, [longitude, latitude]] of ring.entries())
			context[at === 0 ? "moveTo" : "lineTo"](((longitude + 180) / 360) * WATER_WIDTH, ((90 - latitude) / 180) * WATER_HEIGHT);
		context.closePath();
	}
	context.fillStyle = "#ffffff";
	context.fill("evenodd");
});

/** Returns the line segments of `points`, which a pointer passes through. */
export function lineSegments(three: GanttThree, points: readonly number[], color: string, opacity: number): Obj3D {
	const geometry = new three.BufferGeometry();
	geometry.setAttribute("position", new three.Float32BufferAttribute([...points], 3));
	const lines = new three.LineSegments(geometry, new three.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
	lines.raycast = () => undefined;
	lines.renderOrder = ENCLOSURE_RENDER_ORDER;
	return lines;
}

/** One object of the basemap: the longitude and latitude of each vertex, and where the vertices are on their way from one surface to the next. */
class WorldSheet {
	#from: Float32Array | undefined;
	#to: Float32Array;

	constructor(
		readonly object: TPlacedObject,
		private readonly positions: readonly number[],
		private readonly lift: number,
		surface: TWorldSurface,
	) {
		object.frustumCulled = false; // its vertices move, and the bounds that would cull it are those of its first place
		this.#to = this.#placesOn(surface);
		this.move(1);
	}

	#placesOn({ place }: TWorldSurface): Float32Array {
		const places = new Float32Array((this.positions.length / 2) * 3);
		for (let at = 0; at < this.positions.length / 2; at++) {
			const { x, y, z } = place(this.positions[at * 2] as number, this.positions[at * 2 + 1] as number, this.lift);
			places.set([x, y, z], at * 3);
		}
		return places;
	}

	/** Heads for `surface` from where each vertex is drawn, which `turned` states as the next surface is turned. */
	aim(surface: TWorldSurface, turned: (at: XYZ) => XYZ): void {
		const { array } = this.object.geometry.attributes.position;
		const from = new Float32Array(array.length);
		for (let at = 0; at < array.length; at += 3) {
			const { x, y, z } = turned({ x: array[at] as number, y: array[at + 1] as number, z: array[at + 2] as number });
			from.set([x, y, z], at);
		}
		this.#from = from;
		this.#to = this.#placesOn(surface);
		this.move(0);
	}

	/** Draws each vertex at `share` of its way. */
	move(share: number): void {
		const { position } = this.object.geometry.attributes;
		const [from, to] = [share < 1 ? this.#from : undefined, this.#to];
		if (from === undefined) position.array.set(to);
		else for (let at = 0; at < to.length; at++) position.array[at] = (from[at] as number) + ((to[at] as number) - (from[at] as number)) * share;
		position.needsUpdate = true;
	}
}

/** Sheets that are built again only where their key changes. */
class KeptSheets {
	#held: { readonly key: string; readonly group: Obj3D; readonly sheets: readonly WorldSheet[] } | undefined;

	constructor(private readonly name: string) {}

	get sheets(): readonly WorldSheet[] {
		return this.#held?.sheets ?? [];
	}

	show(three: GanttThree, parent: Obj3D, key: string, build: () => readonly WorldSheet[]): void {
		if (this.#held?.key === key) return;
		if (this.#held !== undefined) disposeGroup(this.#held.group, true);
		const [group, sheets] = [Object.assign(new three.Group(), { name: this.name }), build()];
		for (const { object } of sheets) group.add(object);
		parent.add(group);
		this.#held = { key, group, sheets };
	}

	/** Leaves its objects to who releases the parent they are in. */
	forget(): void {
		this.#held = undefined;
	}
}

export type TBasemapDraw = { readonly palette: TScenePalette; readonly borders: TBorderChoice; readonly surface: TWorldSurface };

/** The basemap's way from the surface it was drawn on: the turn it started at, where the surface keeps its form and turns alone, and how far it is. */
type TWay = { readonly turnFrom: TQuat4 | undefined; share: number };

export class Basemap {
	readonly #ground = new KeptSheets("shu-basemap-ground");
	readonly #borders = new KeptSheets("shu-basemap-borders");
	readonly #marks: FadingMarks;
	#body: TTurned | undefined;
	#surface: TWorldSurface | undefined;
	#way: TWay | undefined;

	constructor(light: TMarkLight) {
		this.#marks = new FadingMarks(light);
	}

	/** Draws the basemap on `surface`. One already drawn on another stays where it is, and `move` takes it there. */
	draw(three: WaterThree, parent: Obj3D, { palette, borders, surface }: TBasemapDraw): void {
		const drawnOn = this.#surface ?? surface;
		const body = (this.#body ??= Object.assign(new three.Group(), { name: "shu-basemap" }) as TTurned);
		const lines = (positions: readonly number[], lift: number, color: string, opacity: number): WorldSheet =>
			new WorldSheet(
				lineSegments(
					three,
					Array.from({ length: (positions.length / 2) * 3 }, () => 0),
					color,
					opacity,
				) as TPlacedObject,
				positions,
				lift,
				drawnOn,
			);
		this.#ground.show(three, body, [palette.background, palette.water, palette.edgeLine, palette.sceneText].join("|"), () => [
			this.#sheet(three, { color: palette.background, opacity: GROUND_OPACITY, depthWrite: true }, LIFT.ground, drawnOn),
			this.#sheet(three, { map: waterTexture(three), color: palette.water, opacity: WATER_OPACITY, depthWrite: false }, LIFT.water, drawnOn),
			lines(segmentPositions(graticuleLines()), LIFT.graticule, palette.edgeLine, GRATICULE_OPACITY),
			lines(segmentPositions(coastline()), LIFT.lines, palette.sceneText, COAST_OPACITY),
		]);
		this.#borders.show(three, body, [palette.sceneText, borders].join("|"), () => {
			const drawn = bordersOf(borders);
			return drawn === undefined ? [] : [lines(segmentPositions(drawn), LIFT.lines, palette.sceneText, BORDER_OPACITY)];
		});
		if (this.#surface !== undefined) this.#aim(surface); // with what this draw built, which starts where the rest is drawn
		this.#surface = surface;
		this.#turn();
		this.#marks.show(parent, body);
	}

	/** Returns the whole world as one sheet, whose picture goes from 180°W to 180°E and from the south pole to the north pole. A pointer passes through it. */
	#sheet(three: WaterThree, material: Record<string, unknown>, lift: number, surface: TWorldSurface): WorldSheet {
		// A plane of 360 by 180 has a vertex's longitude and latitude as its x and y.
		const object = new three.Mesh(new three.PlaneGeometry(360, 180, ...SHEET_PARTS), new three.MeshBasicMaterial({ ...material, transparent: true })) as TPlacedObject;
		object.raycast = () => undefined;
		object.renderOrder = ENCLOSURE_RENDER_ORDER - 1;
		const { array } = object.geometry.attributes.position;
		return new WorldSheet(
			object,
			Array.from(array).filter((_, at) => at % 3 !== 2),
			lift,
			surface,
		);
	}

	get #sheets(): readonly WorldSheet[] {
		return [...this.#ground.sheets, ...this.#borders.sheets];
	}

	/** Sets out for `next` from where the basemap is drawn. */
	#aim(next: TWorldSurface): void {
		const surface = this.#surface as TWorldSurface;
		const { x, y, z, w } = next.rotation;
		const turns = surface.rotation.x !== x || surface.rotation.y !== y || surface.rotation.z !== z || surface.rotation.w !== w;
		if (next.form === surface.form && !turns) return;
		const now = this.rotation;
		const turnsAlone = next.form === surface.form && !this.unrolling;
		if (!turnsAlone) {
			const toNext = multiplyQuaternions(inverseTurn(next.rotation), now);
			for (const sheet of this.#sheets) sheet.aim(next, (at) => applyQuaternion(toNext, at));
		}
		this.#way = { turnFrom: turnsAlone ? now : undefined, share: 0 };
	}

	/** How much of its way the basemap has come, which is all of it where it isn't on its way. */
	get share(): number {
		return this.#way?.share ?? 1;
	}

	/** How the basemap is turned now. */
	get rotation(): TQuat4 {
		const [way, rotation] = [this.#way, this.#surface?.rotation ?? IDENTITY_QUAT];
		return way?.turnFrom === undefined ? rotation : turnBetween(way.turnFrom, rotation, way.share);
	}

	/** Whether the basemap is on its way to a surface of another form, on which what is drawn at a place has none until it arrives. */
	get unrolling(): boolean {
		return this.#way !== undefined && this.#way.turnFrom === undefined;
	}

	/** The path of a place on the basemap as it turns, from `at`, where its turn starts, or undefined where it isn't turning alone. */
	get turning(): ((at: XYZ, share: number) => XYZ) | undefined {
		const [turnFrom, to] = [this.#way?.turnFrom, this.#surface?.rotation];
		if (turnFrom === undefined || to === undefined) return undefined;
		const back = inverseTurn(turnFrom);
		return (at, share) => applyQuaternion(multiplyQuaternions(turnBetween(turnFrom, to, share), back), at);
	}

	/** Draws the basemap at `share` of its way, and no less than it has come. Returns whether it arrives. */
	move(share: number): boolean {
		const way = this.#way;
		if (way === undefined || share <= way.share) return false;
		way.share = share;
		if (this.unrolling) for (const sheet of this.#sheets) sheet.move(share);
		if (share >= 1) this.#way = undefined;
		this.#turn();
		return share >= 1;
	}

	#turn(): void {
		if (this.#body !== undefined) turnTo(this.#body, this.rotation);
	}

	/** Goes out as the reader opens a view without a map. */
	leave(): void {
		this.#marks.leave();
		this.#forget();
	}

	/** Releases the basemap at once. */
	clear(): void {
		this.#marks.clear();
		this.#forget();
	}

	#forget(): void {
		for (const kept of [this.#ground, this.#borders]) kept.forget();
		this.#body = this.#surface = this.#way = undefined;
	}
}
