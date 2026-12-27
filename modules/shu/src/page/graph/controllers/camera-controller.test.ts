// @vitest-environment jsdom
/** The reader's controls zoom toward the point under the cursor, so a reader zooms into any part of the graph, not only the frame's centre. A fit frames what a view draws behind its nodes too. */
import { describe, expect, it, vi } from "vitest";
import { PerspectiveCamera, Vector3 } from "three";
import { RenderContext } from "../components/render-context.js";
import { extentCorners, type FGLink, type FGNode, type XYZ } from "../domains/graph-types.js";
import { FRAME, REFRAME } from "../domains/views.js";
import { CameraController, readerControls } from "./camera-controller.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";

/** The canvas the controls drive, as wide and high as `SIZE` pixels. */
const SIZE = 600;
/** A point of the plane away from the frame's centre, and the pixel it draws at from a camera 300 in front of the centre. */
const OFF_CENTRE = { x: 120, y: 80, z: 0 };

/** Returns a camera 300 in front of the plane z = 0 and the reader's controls of it over a canvas `SIZE` pixels square, and the pixel
 *  `OFF_CENTRE` draws at. */
function controlled() {
	const canvas = document.createElement("canvas");
	canvas.getBoundingClientRect = () => DOMRect.fromRect({ x: 0, y: 0, width: SIZE, height: SIZE });
	Object.defineProperties(canvas, { clientWidth: { value: SIZE }, clientHeight: { value: SIZE } });
	document.body.append(canvas);
	const camera = new PerspectiveCamera(60, 1, 0.1, 10_000);
	camera.position.set(0, 0, 300);
	const controls = readerControls(camera, canvas, true);
	controls.update();
	const halfHeight = 300 * Math.tan(Math.PI / 6);
	const pixel = { clientX: SIZE / 2 + (OFF_CENTRE.x / halfHeight) * (SIZE / 2), clientY: SIZE / 2 - (OFF_CENTRE.y / halfHeight) * (SIZE / 2) };
	const wheel = (deltaY: number) => {
		canvas.dispatchEvent(new WheelEvent("wheel", { ...pixel, deltaY, deltaMode: 0, cancelable: true }));
		controls.update();
	};
	return { camera, controls, wheel };
}

describe("the reader's controls", () => {
	it("zoom in without a limit: each wheel step toward an off-centre point brings the camera nearer the plane it looks at, by the same share", () => {
		const { camera, wheel } = controlled();
		const depths = Array.from({ length: 200 }, () => {
			wheel(-100);
			return camera.position.z;
		});
		expect(depths.at(-1), "the camera nears the plane as closely as the steps take it").toBeLessThan(0.1);
		expect(itemAt(depths, 150) / itemAt(depths, 149)).toBeCloseTo(itemAt(depths, 1) / itemAt(depths, 0), 6);
	});

	it("zoom toward an off-centre point under the cursor: each wheel step brings the camera nearer it, past where a zoom toward the centre stalls", () => {
		const { camera, wheel } = controlled();
		const distance = () => Math.hypot(camera.position.x - OFF_CENTRE.x, camera.position.y - OFF_CENTRE.y, camera.position.z - OFF_CENTRE.z);
		const distances = Array.from({ length: 60 }, () => {
			wheel(-100);
			return distance();
		});
		for (const [at, held] of distances.slice(1).entries()) expect(held, `wheel step ${at + 2}`).toBeLessThan(itemAt(distances, at));
		expect(distances.at(-1), "nearer the point than its distance from the centre, where a zoom toward the centre stops").toBeLessThan(Math.hypot(OFF_CENTRE.x, OFF_CENTRE.y) / 2);
	});

	it("keep what the camera looks at within its depths however far away it stands, and as fine a share of them", () => {
		const { camera, controls } = controlled();
		const [near, far] = [camera.near, camera.far];
		for (const distance of [9_000, 47_000, 300_000]) {
			camera.position.set(0, 0, distance);
			controls.update();
			for (const depth of [-distance / 2, distance]) expect(Math.abs(new Vector3(0, 0, -depth).project(camera).z), `${depth} behind the plane, from ${distance}`).toBeLessThan(1);
			expect(camera.far / camera.near).toBeCloseTo(far / near, 6);
		}
		camera.position.set(0, 0, 300);
		controls.update();
		expect([camera.near, camera.far]).toEqual([near, far]);
	});

	it("invokes vrChanged when the scene enters and exits VR so overlays redraw labels for renderer.xr.isPresenting", () => {
		const canvas = document.createElement("canvas");
		canvas.getBoundingClientRect = () => DOMRect.fromRect({ x: 0, y: 0, width: SIZE, height: SIZE });
		const camera = new PerspectiveCamera(60, 1, 0.1, 10_000);
		camera.position.set(0, 0, 300);
		const scene = Object.assign(document.createElement("div"), { camera, renderer: { domElement: canvas, xr: { isPresenting: false } } });
		const vrEvents: boolean[] = [];
		const teardowns: Array<() => void> = [];
		const world = new RenderContext<FGNode, FGLink>({
			camera: () => camera,
			controls: () => undefined,
			container: () => scene,
			renderer: () => undefined,
			canvas: () => canvas,
			sceneEl: () => undefined,
			nodeMap: () => new Map<string, FGNode>(),
			drawnLinks: () => [] as FGLink[],
			linkMap: () => new Map<string, FGLink>(),
		});
		const ctl = new CameraController({
			world,
			fitMove: () => FRAME.fit,
			reframeMode: () => REFRAME.front,
			laneExtent: () => null,
			drawnCorners: () => [],
			frames: () => true,
			backdropCorners: () => [],
			layoutRests: () => true,
			activeId: () => null,
			follows: () => false,
			reducedMotion: () => true,
			projection: () => () => null,
			guide: () => null,
			draw: vi.fn(),
			markDirty: vi.fn(),
			rested: vi.fn(),
			framed: vi.fn(),
			vrChanged: (presenting) => vrEvents.push(presenting),
			teardown: (end) => teardowns.push(end),
		});
		const cameraEl = document.createElement("div");
		cameraEl.setAttribute("camera", "");
		scene.append(cameraEl);
		const controls = ctl.attach(scene);
		expect(controls).toBeDefined();
		scene.renderer.xr.isPresenting = true;
		scene.dispatchEvent(new Event("enter-vr"));
		expect(controls.enabled).toBe(false);
		expect(vrEvents).toEqual([true]);

		scene.renderer.xr.isPresenting = false;
		scene.dispatchEvent(new Event("exit-vr"));
		expect(controls.enabled).toBe(true);
		expect(vrEvents).toEqual([true, false]);

		for (const end of teardowns) end();
	});
});

describe("a fit", () => {
	/** Returns a controller that fitted one node at the centre, before a view's `backdrop`, and its camera. The scene draws each node where `project` states. */
	const fitted = (backdrop: readonly XYZ[], projection: ConstructorParameters<typeof CameraController>[0]["projection"] = () => () => null, guide: HTMLElement | null = null) => {
		const [scene, canvas, camera] = [document.createElement("div"), document.createElement("canvas"), new PerspectiveCamera(60, 1, 0.1, 10_000)];
		scene.innerHTML = "<div camera></div>";
		const node: FGNode & XYZ = { id: "a", name: "a", type: "Place", x: 0, y: 0, z: 0 };
		const world = new RenderContext<FGNode, FGLink>({
			camera: () => camera,
			controls: () => undefined,
			container: () => undefined,
			renderer: () => undefined,
			canvas: () => canvas,
			sceneEl: () => undefined,
			nodeMap: () => new Map([[node.id, node]]),
			drawnLinks: () => [],
			linkMap: () => new Map(),
		});
		const nothing = () => undefined;
		const controller = new CameraController({
			world,
			fitMove: () => FRAME.fit,
			reframeMode: () => REFRAME.front,
			laneExtent: () => null,
			drawnCorners: () => extentCorners(node, { x: [-5, 5], y: [-5, 5], z: [0, 0] }),
			frames: () => true,
			backdropCorners: () => backdrop,
			layoutRests: () => true,
			activeId: () => null,
			follows: () => false,
			reducedMotion: () => true,
			projection,
			guide: () => guide,
			draw: nothing,
			markDirty: nothing,
			rested: nothing,
			framed: nothing,
			vrChanged: nothing,
			teardown: nothing,
		});
		controller.attach(Object.assign(scene, { camera, renderer: { domElement: canvas } }));
		controller.fit();
		camera.updateMatrixWorld(true);
		return { controller, camera };
	};

	/** Where each of `corners` draws after a fit before a view's `backdrop`: the greatest share of the half canvas that one is from the centre. */
	const farthestAfterFit = (corners: readonly XYZ[], backdrop: readonly XYZ[]): number => {
		const { camera } = fitted(backdrop);
		const drawn = corners.map(({ x, y, z }) => new Vector3(x, y, z).project(camera));
		return Math.max(...drawn.flatMap(({ x, y }) => [Math.abs(x), Math.abs(y)]));
	};

	it("shows the whole of a view's backdrop, which its nodes alone don't reach", () => {
		const map = extentCorners({ x: 0, y: 0, z: 0 }, { x: [-180, 180], y: [-90, 90], z: [0, 0] });
		expect(farthestAfterFit(map, [])).toBeGreaterThan(1);
		expect(farthestAfterFit(map, map)).toBeLessThan(1);
	});

	it("states the pixel of a node that the reading guide covers, and none of a node outside the canvas or behind the camera", () => {
		const guide = document.createElement("div");
		guide.setAttribute("data-shown", "");
		const drawn = (x: number, inFront: boolean) => {
			const { controller } = fitted([], () => () => ({ x, y: 0, inFront }), guide);
			return [controller.pixelOf("a")?.x, controller.shows("a")];
		};
		expect([drawn(0, true), drawn(10, true), drawn(0, false)]).toEqual([
			[0, false],
			[undefined, false],
			[undefined, false],
		]);
	});

	it("doesn't count a node behind the camera as shown, though its place projects onto the canvas", () => {
		const shown = (inFront: boolean): boolean => fitted([], () => () => ({ x: 0, y: 0, inFront })).controller.shows("a");
		expect([shown(true), shown(false)]).toEqual([true, false]);
	});
});
