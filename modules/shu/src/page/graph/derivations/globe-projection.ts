/**
 * Pure spherical math, quaternion alignment, `d3-geo` great-circle arcs, and globe geometry projections for `VIEW.globe`.
 *
 * Right-handed sphere convention (`super-three` / A-Frame):
 * - `+y` is the North Pole (`lat = +90°`), `-y` is the South Pole (`lat = -90°`).
 * - `+z` faces the viewer at `(0°, 0°)` (`lat = 0°, lon = 0°`).
 * - `+x` is `90°E` (`lat = 0°, lon = +90°`).
 *
 * All rotations compose via unit quaternions so the sphere shell, Natural Earth coastlines, `d3-geo`-clipped regions,
 * great-circle arcs, density columns, and every visible record move as one rigid body.
 */
import { geoDistance, geoInterpolate, type GeoPermissibleObjects } from "d3-geo";
import { cellBoundsOf } from "@haibun/core/lib/records/derivations/spatial-cell.js";
import { IDENTITY_QUAT, type TQuat4, type XYZ } from "../domains/graph-types.js";

/** Default globe radius in scene world units. */
export const DEFAULT_GLOBE_RADIUS = 120 as const;

/** Default arc subdivision count along a great circle. */
export const DEFAULT_ARC_SEGMENTS = 32 as const;

/** Radial lift, as a fraction of `radius`, at the midpoint of an arc between opposite sides of the globe. */
export const DEFAULT_ARC_LIFT = 0.22 as const;

const DEG2RAD = Math.PI / 180;

/** Converts valid WGS84 `(latitude, longitude)` degrees to a 3D point on a sphere of `radius`. */
export function latLonToSphere(latitude: number, longitude: number, radius: number = DEFAULT_GLOBE_RADIUS): XYZ {
	const phi = (90 - latitude) * DEG2RAD;
	const theta = longitude * DEG2RAD;
	const sinPhi = Math.sin(phi);
	const x = radius * sinPhi * Math.sin(theta);
	const y = radius * Math.cos(phi);
	const z = radius * sinPhi * Math.cos(theta);
	return { x: x === 0 ? 0 : x, y: y === 0 ? 0 : y, z: z === 0 ? 0 : z };
}

/** Hamilton product `a * b` of two quaternions. */
export function multiplyQuaternions(a: TQuat4, b: TQuat4): TQuat4 {
	return {
		w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
		x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
		y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
		z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
	};
}

function axisAngleQuat(ax: number, ay: number, az: number, angleRad: number): TQuat4 {
	const half = angleRad / 2;
	const s = Math.sin(half);
	return { x: ax * s, y: ay * s, z: az * s, w: Math.cos(half) };
}

/** Normalizes a quaternion to unit length (falls back to `IDENTITY_QUAT` on zero length). */
export function normalizeQuaternion(q: TQuat4): TQuat4 {
	const len = Math.hypot(q.x, q.y, q.z, q.w);
	if (len === 0) return IDENTITY_QUAT;
	return { x: q.x / len, y: q.y / len, z: q.z / len, w: q.w / len };
}

/**
 * Returns the unit quaternion rotating the globe so `(latitude, longitude)` faces `+z` (toward the viewer) with north
 * upright toward `+y`. Applies longitude yaw around `+y` first, then latitude pitch around `+x`.
 */
export function quaternionFacingLatLon(latitude: number, longitude: number): TQuat4 {
	if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return IDENTITY_QUAT;
	const qYaw = axisAngleQuat(0, 1, 0, -longitude * DEG2RAD);
	const qPitch = axisAngleQuat(1, 0, 0, latitude * DEG2RAD);
	return normalizeQuaternion(multiplyQuaternions(qPitch, qYaw));
}

/** Rotates vector `v` by unit quaternion `q` (`q * v * q^-1`). */
export function applyQuaternion(q: TQuat4, v: XYZ): XYZ {
	const qx = q.x;
	const qy = q.y;
	const qz = q.z;
	const qw = q.w;
	const ix = qw * v.x + qy * v.z - qz * v.y;
	const iy = qw * v.y + qz * v.x - qx * v.z;
	const iz = qw * v.z + qx * v.y - qy * v.x;
	const iw = -qx * v.x - qy * v.y - qz * v.z;
	const x = ix * qw + iw * -qx + iy * -qz - iz * -qy;
	const y = iy * qw + iw * -qy + iz * -qx - ix * -qz;
	const z = iz * qw + iw * -qz + ix * -qy - iy * -qx;
	return { x: x === 0 ? 0 : x, y: y === 0 ? 0 : y, z: z === 0 ? 0 : z };
}

/** Returns the turn that undoes the unit quaternion `q`. */
export const inverseTurn = ({ x, y, z, w }: TQuat4): TQuat4 => ({ x: -x, y: -y, z: -z, w });

/** Returns the turn at `share` of the shortest way from the unit quaternion `a` to `b`. */
export function turnBetween(a: TQuat4, b: TQuat4, share: number): TQuat4 {
	const dot = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w;
	const [angle, sign] = [Math.acos(Math.min(Math.abs(dot), 1)), dot < 0 ? -1 : 1];
	// Two turns this near each other lie on a straight line, where the arc's formula would divide by zero.
	const [of, to] = angle < 1e-4 ? [1 - share, share * sign] : [Math.sin((1 - share) * angle) / Math.sin(angle), (sign * Math.sin(share * angle)) / Math.sin(angle)];
	return normalizeQuaternion({ x: a.x * of + b.x * to, y: a.y * of + b.y * to, z: a.z * of + b.z * to, w: a.w * of + b.w * to });
}

/** Computes the unit quaternion rotating `+y` `(0, 1, 0)` onto the unit normal `dir` (for radial cell columns). */
export function quaternionFromUpTo(dir: XYZ): TQuat4 {
	const len = Math.hypot(dir.x, dir.y, dir.z);
	if (len === 0) return IDENTITY_QUAT;
	const nx = dir.x / len;
	const ny = dir.y / len;
	const nz = dir.z / len;
	// +y dot n = ny; handle exact opposite pole (-y) cleanly with a 180° rotation about +x.
	if (ny < -1 + 1e-6) return { x: 1, y: 0, z: 0, w: 0 };
	const dot = ny;
	const cx = nz; // (0,1,0) × (nx,ny,nz) = (nz, 0, -nx)
	const cy = 0;
	const cz = -nx;
	return normalizeQuaternion({ x: cx, y: cy, z: cz, w: 1 + dot });
}

/** Samples an antimeridian-safe great-circle arc via `d3-geo`'s `geoInterpolate` into `THREE.LineSegments` XYZ pairs. Its midpoint rises by `lift` times the chord between its ends over the diameter, so records at one place have no arc above them. */
export function globeGreatCircleArcSegments(
	fromLat: number,
	fromLon: number,
	toLat: number,
	toLon: number,
	radius: number = DEFAULT_GLOBE_RADIUS,
	segments: number = DEFAULT_ARC_SEGMENTS,
	lift: number = DEFAULT_ARC_LIFT,
): number[] {
	const interp = geoInterpolate([fromLon, fromLat], [toLon, toLat]);
	const steps = Math.max(2, Math.floor(segments));
	const rise = lift * Math.sin(geoDistance([fromLon, fromLat], [toLon, toLat]) / 2);
	const out: number[] = [];
	let prev: XYZ | undefined;
	for (let i = 0; i <= steps; i += 1) {
		const t = i / steps;
		const [lon, lat] = interp(t);
		const r = radius * (1 + rise * Math.sin(Math.PI * t));
		const pt = latLonToSphere(lat, lon, r);
		if (prev !== undefined) out.push(prev.x, prev.y, prev.z, pt.x, pt.y, pt.z);
		prev = pt;
	}
	return out;
}

const MAX_SPHERE_SEGMENT_RAD = 5 * DEG2RAD;

function appendLineCoordsOnSphere(out: number[], coords: readonly [number, number][], radius: number): void {
	for (let i = 1; i < coords.length; i += 1) {
		const a = coords[i - 1];
		const b = coords[i];
		if (a === undefined || b === undefined) continue;
		const dist = geoDistance(a, b);
		const steps = Math.max(1, Math.ceil(dist / MAX_SPHERE_SEGMENT_RAD));
		if (steps === 1) {
			const p0 = latLonToSphere(a[1], a[0], radius);
			const p1 = latLonToSphere(b[1], b[0], radius);
			out.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z);
			continue;
		}
		const interp = geoInterpolate(a, b);
		let prev = latLonToSphere(a[1], a[0], radius);
		for (let s = 1; s <= steps; s += 1) {
			const [lon, lat] = interp(s / steps);
			const next = latLonToSphere(lat, lon, radius);
			out.push(prev.x, prev.y, prev.z, next.x, next.y, next.z);
			prev = next;
		}
	}
}

/** Projects any GeoJSON geometry (`LineString`, `MultiLineString`, `Polygon`, `MultiPolygon`) onto a sphere of `radius`. */
export function collectGlobeGeoJsonSegments(geojson: GeoPermissibleObjects, radius: number = DEFAULT_GLOBE_RADIUS): number[] {
	const out: number[] = [];
	if (geojson.type === "LineString" && "coordinates" in geojson) {
		appendLineCoordsOnSphere(out, geojson.coordinates as [number, number][], radius);
	} else if (geojson.type === "MultiLineString" && "coordinates" in geojson) {
		for (const line of geojson.coordinates as [number, number][][]) appendLineCoordsOnSphere(out, line, radius);
	} else if (geojson.type === "Polygon" && "coordinates" in geojson) {
		for (const ring of geojson.coordinates as [number, number][][]) appendLineCoordsOnSphere(out, ring, radius);
	} else if (geojson.type === "MultiPolygon" && "coordinates" in geojson) {
		for (const poly of geojson.coordinates as [number, number][][][]) {
			for (const ring of poly) appendLineCoordsOnSphere(out, ring, radius);
		}
	}
	return out;
}

/** Computes the radial column placement and scale for one store density cell on the globe surface. */
export function globeCellColumnTransform(
	cell: string,
	count: number,
	maxCount: number,
	radius: number = DEFAULT_GLOBE_RADIUS,
): { readonly position: XYZ; readonly quaternion: TQuat4; readonly scale: XYZ } {
	const bounds = cellBoundsOf(cell);
	const lat = (bounds.south + bounds.north) / 2;
	const lon = (bounds.west + bounds.east) / 2;
	const normal = latLonToSphere(lat, lon, 1);
	const ratio = maxCount > 0 ? Math.max(0, Math.min(1, count / maxCount)) : 0;
	const height = Math.max(2, radius * (0.04 + 0.32 * ratio));
	// A unit cylinder centered at its origin extends ±0.5 along +y, so place its centre at radius + height/2.
	const centerRadius = radius + height / 2;
	const width = Math.max(1.2, Math.min(6, radius * 0.028 * Math.sqrt(Math.max(0.25, bounds.east - bounds.west) / 10)));
	return {
		position: { x: normal.x * centerRadius, y: normal.y * centerRadius, z: normal.z * centerRadius },
		quaternion: quaternionFromUpTo(normal),
		scale: { x: width, y: height, z: width },
	};
}
