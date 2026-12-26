/**
 * An edge as the scene draws it: a tube along the edge's route, an arrowhead toward its target, and its label at the route's middle.
 * The scene builds it in place of the graph library's line, so the line runs between the points edgeEnds places rather than between
 * the marks' centres, and the library's particles follow the curve the edge returns.
 */
import type { LabelVisual, Obj3D, TEdgeCurve, TEdgeShape, TEdgeVisual, XYZ } from "../domains/graph-types.js";

type V3 = XYZ;
type Geometry = { dispose(): void; translate(x: number, y: number, z: number): Geometry; rotateX(angle: number): Geometry };
type Part = Obj3D & { geometry: Geometry; lookAt(v: V3): void; parent: { localToWorld(v: V3): V3 } | null };
type Material = { color: { set(color: string): void }; opacity: number };

/** The slice of THREE an edge is built from. */
export type EdgeThree = {
	Group: new () => Obj3D & { add(child: unknown): void };
	Mesh: new (geometry: unknown, material: unknown) => Part;
	MeshBasicMaterial: new (params: Record<string, unknown>) => Material;
	TubeGeometry: new (curve: TEdgeCurve, segments: number, radius: number, radialSegments: number, closed: boolean) => Geometry;
	ConeGeometry: new (radius: number, height: number, radialSegments: number) => Geometry;
	Vector3: new (x: number, y: number, z: number) => V3;
	LineCurve3: new (from: V3, to: V3) => TEdgeCurve;
	QuadraticBezierCurve3: new (from: V3, control: V3, to: V3) => TEdgeCurve;
	CubicBezierCurve3: new (from: V3, c1: V3, c2: V3, to: V3) => TEdgeCurve;
	CurvePath: new () => TEdgeCurve & { add(curve: TEdgeCurve): void };
};

/** An arrowhead's length, sized to a chip's text (about 3). */
const ARROW_LENGTH = 3.5;
/** The segments a tube is drawn with along its route, and around it. */
const TUBE_SEGMENTS = 30;
const RADIAL_SEGMENTS = 8;

/** Returns the curve `shape` states from `start` to `end`. */
function curveOf(three: EdgeThree, start: XYZ, end: XYZ, shape: TEdgeShape): TEdgeCurve {
	const v = (p: XYZ) => new three.Vector3(p.x, p.y, p.z);
	if (shape.kind === "line") return new three.LineCurve3(v(start), v(end));
	if (shape.kind === "bend") return new three.QuadraticBezierCurve3(v(start), v(shape.control), v(end));
	if (shape.kind === "loop") return new three.CubicBezierCurve3(v(start), v(shape.controls[0]), v(shape.controls[1]), v(end));
	const path = new three.CurvePath();
	const points = [start, ...shape.corners, end];
	for (let i = 1; i < points.length; i++) path.add(new three.LineCurve3(v(points[i - 1] as XYZ), v(points[i] as XYZ)));
	return path;
}

/** Builds an edge `width` world units thick that carries `label`. Its tube and arrowhead share one material, which `paint` sets. */
export function makeEdgeVisual(three: EdgeThree, label: LabelVisual, width: number): TEdgeVisual {
	const group = new three.Group();
	const material = new three.MeshBasicMaterial({ transparent: true, depthWrite: false });
	let tube: Part | undefined;
	// The cone stands along +z from its base, so lookAt turns it toward the point ahead of it.
	const arrow = new three.Mesh(new three.ConeGeometry(ARROW_LENGTH / 4, ARROW_LENGTH, RADIAL_SEGMENTS).translate(0, ARROW_LENGTH / 2, 0).rotateX(Math.PI / 2), material);
	group.add(arrow);
	group.add(label.object);
	return {
		object: group,
		place({ start, end, shape, arrowAt }) {
			const curve = curveOf(three, start, end, shape);
			const geometry = new three.TubeGeometry(curve, TUBE_SEGMENTS, width / 2, RADIAL_SEGMENTS, false);
			if (tube === undefined) {
				tube = new three.Mesh(geometry, material);
				group.add(tube);
			} else {
				tube.geometry.dispose();
				tube.geometry = geometry;
			}
			const length = curve.getLength();
			const tail = curve.getPointAt(length === 0 ? 0 : Math.max(0, arrowAt - ARROW_LENGTH / length));
			const head = curve.getPointAt(arrowAt);
			arrow.position.set(tail.x, tail.y, tail.z);
			if (arrow.parent) arrow.lookAt(arrow.parent.localToWorld(new three.Vector3(head.x, head.y, head.z)));
			const middle = curve.getPointAt(0.5);
			label.object.position.set(middle.x, middle.y, middle.z);
			return curve;
		},
		paint(color) {
			material.color.set(color);
		},
		get opacity() {
			return material.opacity;
		},
		set opacity(o: number) {
			material.opacity = o;
		},
	};
}
