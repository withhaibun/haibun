// super-three doesn't ship a .d.ts for its addon entry points; declare the minimal surface this view drives.
declare module "three/examples/jsm/controls/OrbitControls.js" {
	export class OrbitControls {
		constructor(object: unknown, domElement?: HTMLElement);
		enabled: boolean;
		enableDamping: boolean;
		dampingFactor: number;
		screenSpacePanning: boolean;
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
// The camera the reader's controls drive, as a test of them builds one.
declare module "three" {
	export class PerspectiveCamera {
		constructor(fov: number, aspect: number, near: number, far: number);
		fov: number;
		aspect: number;
		up: { x: number; y: number; z: number; set(x: number, y: number, z: number): void };
		position: { x: number; y: number; z: number; set(x: number, y: number, z: number): void };
		updateProjectionMatrix(): void;
		lookAt(x: number, y: number, z: number): void;
	}
}
