// super-three doesn't ship a .d.ts for its addon entry points; declare the minimal surface this view drives.
declare module "three/examples/jsm/controls/OrbitControls.js" {
	export class OrbitControls {
		constructor(object: unknown, domElement?: HTMLElement);
		enabled: boolean;
		enableDamping: boolean;
		dampingFactor: number;
		screenSpacePanning: boolean;
		/** How far a pan moves for a pixel the pointer moves, where 1 is the canvas's height for the picture's. */
		panSpeed: number;
		/** Whether a wheel zooms toward the point under the cursor, moving the target with it, rather than toward the target. */
		zoomToCursor: boolean;
		mouseButtons: { LEFT: number; MIDDLE: number; RIGHT: number };
		target: { x: number; y: number; z: number; set(x: number, y: number, z: number): void };
		object: { position: { x: number; y: number; z: number; set(x: number, y: number, z: number): void } };
		update(): boolean;
		dispose(): void;
		addEventListener(type: "start" | "change" | "end", listener: () => void): void;
	}
}
// The camera the reader's controls drive, as a test of them builds one, the vector a test projects through it, and the objects a test reads what a map draws from.
declare module "three" {
	export class Vector3 {
		constructor(x?: number, y?: number, z?: number);
		x: number;
		y: number;
		z: number;
		set(x: number, y: number, z: number): void;
		project(camera: PerspectiveCamera): Vector3;
		fromBufferAttribute(attribute: unknown, index: number): Vector3;
		applyMatrix4(matrix: unknown): Vector3;
		applyQuaternion(turn: Quaternion): Vector3;
		add(by: Vector3): Vector3;
		distanceTo(to: Vector3): number;
	}
	export class Quaternion {
		constructor(x?: number, y?: number, z?: number, w?: number);
		x: number;
		y: number;
		z: number;
		w: number;
		setFromEuler(turn: Euler): Quaternion;
	}
	export class Euler {
		constructor(x: number, y: number, z: number);
	}
	export class Matrix4 {
		readonly elements: number[];
		compose(position: Vector3, turn: Quaternion, scale: Vector3): Matrix4;
	}
	export class Color {
		constructor(color: string);
		r: number;
		g: number;
		b: number;
	}
	class Curve {
		getLength(): number;
		getPointAt(u: number): Vector3;
	}
	export class QuadraticBezierCurve3 extends Curve {
		constructor(start: Vector3, control: Vector3, end: Vector3);
	}
	export class CubicBezierCurve3 extends Curve {
		constructor(start: Vector3, leaving: Vector3, arriving: Vector3, end: Vector3);
	}
	export class Object3D {
		name: string;
		renderOrder: number;
		readonly children: Object3D[];
		readonly quaternion: { toArray(): number[] };
		readonly matrixWorld: unknown;
		getObjectByName(name: string): Object3D | undefined;
		updateMatrixWorld(force?: boolean): void;
	}
	export class Group extends Object3D {}
	export class Mesh extends Object3D {
		readonly geometry: { getAttribute(name: string): unknown };
		readonly material: unknown;
	}
	type TAttribute = { readonly array: Float32Array };
	export class PlaneGeometry {
		constructor(width: number, height: number);
		getAttribute(name: string): TAttribute;
		dispose(): void;
	}
	export class MeshBasicMaterial {
		dispose(): void;
	}
	export class InstancedMesh extends Object3D {
		count: number;
		frustumCulled: boolean;
		readonly instanceMatrix: TAttribute;
		readonly instanceColor: TAttribute | null;
		getMatrixAt(index: number, matrix: Matrix4): void;
		dispose(): void;
	}
	export class ShapeGeometry {
		readonly parameters: { readonly shapes: { readonly holes: readonly unknown[] } | readonly { readonly holes: readonly unknown[] }[] };
		getAttribute(name: string): unknown;
	}
	export class PerspectiveCamera {
		constructor(fov: number, aspect: number, near: number, far: number);
		fov: number;
		aspect: number;
		up: { x: number; y: number; z: number; set(x: number, y: number, z: number): void };
		position: { x: number; y: number; z: number; set(x: number, y: number, z: number): void };
		/** The part of a larger picture the camera draws. */
		view: { enabled: boolean; fullWidth: number; fullHeight: number; offsetX: number; offsetY: number; width: number; height: number } | null;
		readonly projectionMatrix: { elements: import("../ports.js").TMatrix4Elements };
		setViewOffset(fullWidth: number, fullHeight: number, x: number, y: number, width: number, height: number): void;
		clearViewOffset(): void;
		updateProjectionMatrix(): void;
		updateMatrixWorld(force?: boolean): void;
		lookAt(x: number, y: number, z: number): void;
	}
}
