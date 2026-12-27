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
