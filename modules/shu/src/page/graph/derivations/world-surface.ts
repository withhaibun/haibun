/**
 * The surface that the world is drawn on: a globe, or a flat map in one of its projections. Each surface places the same positions, so what is drawn
 * at a position on one is drawn at that position on another, and a change of surface moves each vertex from where one surface places it to where the
 * next does.
 */
import { geoGraticule10, type GeoPermissibleObjects } from "d3-geo";
import { IDENTITY_QUAT, type TQuat4, type XYZ } from "../domains/graph-types.js";
import { DEFAULT_GLOBE_RADIUS, latLonToSphere } from "./globe-projection.js";
import { buildFlatMapProjection, type TFlatMap } from "./spatial-projection.js";

export type TWorldSurface = {
	/** What tells one surface's places from another's. */
	readonly form: string;
	/** How the surface is turned about its centre. */
	readonly rotation: TQuat4;
	/** Returns where a position lies before the surface is turned, `lift` above it as a share of the globe's radius. */
	readonly place: (longitude: number, latitude: number, lift: number) => XYZ;
};

export const globeSurface = (rotation: TQuat4, radius: number = DEFAULT_GLOBE_RADIUS): TWorldSurface => ({
	form: `globe ${radius}`,
	rotation,
	place: (longitude, latitude, lift) => latLonToSphere(latitude, longitude, radius * (1 + lift)),
});

/** Returns the surface of a flat map. A position beyond the latitude that the map reaches lies at its edge. */
export function flatSurface(map: TFlatMap): TWorldSurface {
	const project = buildFlatMapProjection(map);
	const within = (latitude: number): number => Math.min(Math.max(latitude, -map.maxLatitude), map.maxLatitude);
	return {
		form: map.projection,
		rotation: IDENTITY_QUAT,
		place: (longitude, latitude, lift) => {
			const [x, y] = project([longitude, within(latitude)]) ?? [Number.NaN, Number.NaN];
			return { x, y: -y, z: lift * DEFAULT_GLOBE_RADIUS };
		},
	};
}

type TPosition = readonly [number, number];
/** The degrees that a segment spans at most, so a surface that curves draws it curved. */
const SEGMENT_DEGREES = 5;

const linesOf = (geojson: GeoPermissibleObjects): readonly TPosition[][] => {
	if (geojson.type === "MultiLineString" && "coordinates" in geojson) return geojson.coordinates as unknown as TPosition[][];
	throw new Error(`the world's lines are a MultiLineString, and this is a ${geojson.type}`);
};

/** Returns the longitude and latitude of both ends of each segment of `lines`. A long segment is cut evenly in degrees, so a border along a parallel stays on it. */
export function segmentPositions(lines: GeoPermissibleObjects): number[] {
	const positions: number[] = [];
	for (const line of linesOf(lines))
		for (const [at, [toLongitude, toLatitude]] of line.entries()) {
			const [longitude, latitude] = line[at - 1] ?? [toLongitude, toLatitude];
			const [east, north] = [toLongitude - longitude, toLatitude - latitude];
			const parts = Math.ceil(Math.max(Math.abs(east), Math.abs(north)) / SEGMENT_DEGREES);
			for (let part = 0; part < parts; part++) for (const end of [part, part + 1]) positions.push(longitude + (east * end) / parts, latitude + (north * end) / parts);
		}
	return positions;
}

/** Returns the graticule of 10°, which has the meridian of 180°W, with the frame of the whole world on its other sides. */
export const graticuleLines = (): GeoPermissibleObjects => ({
	type: "MultiLineString",
	coordinates: [
		...geoGraticule10().coordinates,
		[
			[-180, -90],
			[180, -90],
			[180, 90],
			[-180, 90],
		],
	],
});
