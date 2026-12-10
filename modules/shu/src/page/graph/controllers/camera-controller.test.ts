// @vitest-environment jsdom
/** The reader's controls zoom toward the point under the cursor, so a reader zooms into any part of the graph, not only the frame's centre. */
import { describe, expect, it } from "vitest";
import { PerspectiveCamera } from "three";
import { readerControls } from "./camera-controller.js";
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
		const distance = () => Math.hypot(camera.position.x - OFF_CENTRE.x, camera.position.y - OFF_CENTRE.y, camera.position.z - OFF_CENTRE.z);
		const distances = Array.from({ length: 60 }, () => {
			canvas.dispatchEvent(new WheelEvent("wheel", { ...pixel, deltaY: -100, deltaMode: 0, cancelable: true }));
			controls.update();
			return distance();
		});
		for (const [at, held] of distances.slice(1).entries()) expect(held, `wheel step ${at + 2}`).toBeLessThan(itemAt(distances, at));
		expect(distances.at(-1), "nearer the point than its distance from the centre, where a zoom toward the centre stops").toBeLessThan(Math.hypot(OFF_CENTRE.x, OFF_CENTRE.y) / 2);
	});
});
