/**
 * The graph library's surface the scene drives: ForceGraphVR's instance, the renderer and the a-scene element A-Frame extends, and the
 * forcegraph entity that holds the inner engine. Typed structurally, so the scene depends on what it calls and not on the library's
 * declarations.
 */
import type { FGLink, FGNode } from "../domains/graph-types.js";
import type { TGraphEnginePacing, TParent, TSceneCamera } from "../ports.js";
import type { TAframeScene } from "./frame-loop.js";

/** The subset of the ForceGraphVR API the scene drives; exported so the host can type its delegated `graph` accessor. */
export interface FGInstance {
	graphData(data: { nodes: FGNode[]; links: FGLink[] }): FGInstance;
	width(w: number): FGInstance;
	height(h: number): FGInstance;
	backgroundColor(color: string): FGInstance;
	nodeThreeObject(fn: (n: FGNode) => unknown): FGInstance;
	linkWidth(w: number | ((l: FGLink) => number)): FGInstance;
	linkVisibility(fn: (l: FGLink) => boolean): FGInstance;
	linkThreeObjectExtend(v: boolean): FGInstance;
	linkThreeObject(fn: (l: FGLink) => unknown): FGInstance;
	linkPositionUpdate(fn: (obj: unknown, coords: { start: { x: number; y: number; z: number }; end: { x: number; y: number; z: number } }, link: FGLink) => boolean): FGInstance;
	numDimensions(n: number): FGInstance;
	warmupTicks(n: number): FGInstance;
	cooldownTicks(n: number): FGInstance;
	cooldownTime(ms: number): FGInstance;
	onEngineStop(fn: () => void): FGInstance;
	showNavInfo(v: boolean): FGInstance;
	linkDirectionalParticleWidth(w: number): FGInstance;
	linkDirectionalParticleColor(fn: (l: FGLink) => string): FGInstance;
	emitParticle(l: FGLink): FGInstance;
	d3Force(name: string, force?: unknown): { strength(s: number | (() => number)): unknown } | undefined | FGInstance;
	d3ReheatSimulation(): FGInstance;
}

/** The slice of the renderer this scene drives: its size, its pixel ratio, its canvas, and whether it is presenting in VR. */
export type TSceneRenderer = {
	setSize(w: number, h: number, updateStyle: boolean): void;
	getPixelRatio(): number;
	setPixelRatio(ratio: number): void;
	domElement: HTMLCanvasElement;
	/** Draws the objects of `scene` as `camera` sees them. */
	render(scene: unknown, camera: TSceneCamera): void;
	xr?: { isPresenting?: boolean };
	/** The WebGL context a drawn frame is measured on, and what the last frame drew. */
	getContext?(): unknown;
	info?: { render?: { calls: number } };
	/** Release the WebGL context now rather than at collection. */
	dispose?(): void;
	forceContextLoss?(): void;
};

/** The library's A-Frame entity: its component, which holds the inner three-forcegraph instance, itself the parent of the nodes' and links' objects, and its objects. */
export type TForcegraphElement = Element & { components?: { forcegraph?: { forceGraph?: TGraphEnginePacing & TParent<object> } }; getObject3D(type: string): unknown };
/** The a-scene element as A-Frame extends it: the renderer and camera it holds once loaded, and the events it emits. */
export type TSceneElement = HTMLElement &
	TAframeScene & { object3D: unknown; renderer?: TSceneRenderer; camera?: TSceneCamera; emit(name: string, detail?: unknown, bubbles?: boolean): void };
