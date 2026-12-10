/**
 * The graph library's surface the scene drives: ForceGraphVR's instance, the renderer and the a-scene element A-Frame extends, and the
 * forcegraph entity that holds the inner engine. Typed structurally, so the scene depends on what it calls and not on the library's
 * declarations.
 */
import type { FGLink, FGNode } from "../domains/graph-types.js";
import type { TGraphEnginePacing, TSceneCamera } from "../ports.js";
import type { TAframeScene } from "./frame-loop.js";

export type Bbox = { x: [number, number]; y: [number, number]; z: [number, number] };

/** The subset of the ForceGraphVR API the scene drives; exported so the host can type its delegated `graph` accessor. */
export interface FGInstance {
	graphData(data: { nodes: FGNode[]; links: FGLink[] }): FGInstance;
	width(w: number): FGInstance;
	height(h: number): FGInstance;
	backgroundColor(color: string): FGInstance;
	nodeLabel(fn: (n: FGNode) => string): FGInstance;
	nodeThreeObject(fn: (n: FGNode) => unknown): FGInstance;
	linkColor(fn: (l: FGLink) => string): FGInstance;
	linkOpacity(o: number): FGInstance;
	linkWidth(w: number | ((l: FGLink) => number)): FGInstance;
	linkCurvature(c: number | ((l: FGLink) => number)): FGInstance;
	linkThreeObjectExtend(v: boolean): FGInstance;
	linkThreeObject(fn: (l: FGLink) => unknown): FGInstance;
	linkPositionUpdate(fn: (obj: unknown, coords: { start: { x: number; y: number; z: number }; end: { x: number; y: number; z: number } }, link: FGLink) => void): FGInstance;
	numDimensions(n: number): FGInstance;
	warmupTicks(n: number): FGInstance;
	cooldownTicks(n: number): FGInstance;
	cooldownTime(ms: number): FGInstance;
	onEngineStop(fn: () => void): FGInstance;
	showNavInfo(v: boolean): FGInstance;
	onNodeClick(fn: (n: FGNode, e?: MouseEvent) => void): FGInstance;
	onNodeHover(fn: (n: FGNode | null, prev: FGNode | null) => void): FGInstance;
	onLinkHover(fn: (l: FGLink | null, prev: FGLink | null) => void): FGInstance;
	onLinkClick(fn: (l: FGLink) => void): FGInstance;
	linkDirectionalParticleWidth(w: number): FGInstance;
	linkDirectionalParticleColor(fn: (l: FGLink) => string): FGInstance;
	emitParticle(l: FGLink): FGInstance;
	linkDirectionalArrowLength(n: number): FGInstance;
	linkDirectionalArrowColor(fn: (l: FGLink) => string): FGInstance;
	linkDirectionalArrowRelPos(n: number): FGInstance;
	d3Force(name: string, force?: unknown): { strength(s: number | (() => number)): unknown } | undefined | FGInstance;
	d3ReheatSimulation(): FGInstance;
	getGraphBbox(): Bbox | null;
}

/** The slice of the renderer this scene drives: its size, its pixel ratio, its canvas, and whether it is presenting in VR. */
export type TSceneRenderer = {
	setSize(w: number, h: number, updateStyle: boolean): void;
	getPixelRatio(): number;
	setPixelRatio(ratio: number): void;
	domElement: HTMLCanvasElement;
	xr?: { isPresenting?: boolean };
	/** The WebGL context a drawn frame is measured on, and what the last frame drew. */
	getContext?(): unknown;
	info?: { render?: { calls: number } };
	/** Release the WebGL context now rather than at collection. */
	dispose?(): void;
	forceContextLoss?(): void;
};

/** The a-scene element as A-Frame extends it: the renderer and camera it holds once loaded, and the events it emits. */

/** The library's A-Frame entity: its component, which holds the inner three-forcegraph instance, and its objects. */
export type TForcegraphElement = Element & { components?: { forcegraph?: { forceGraph?: TGraphEnginePacing } }; getObject3D(type: string): unknown };
export type TSceneElement = HTMLElement & TAframeScene & { renderer?: TSceneRenderer; camera?: TSceneCamera; emit(name: string, detail?: unknown, bubbles?: boolean): void };
