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
// The camera the reader's controls drive, as a test of them builds one, and the vector a test projects through it.
declare module "three" {
	export class Vector3 {
		constructor(x?: number, y?: number, z?: number);
		x: number;
		y: number;
		z: number;
		set(x: number, y: number, z: number): void;
		project(camera: PerspectiveCamera): Vector3;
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
