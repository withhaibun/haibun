/** The arrays a batch hands the graphics card, read back as three.js reads them: numbers alone, without a GPU. */
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { straight } from "../derivations/edge-curve.js";
import { absentMarkRefusal, InstancedMarks, type TInstancedMark, type TInstancedMarksThree } from "./instanced-marks.js";

const three = THREE as unknown as TInstancedMarksThree;
const mark = (over: Partial<TInstancedMark> = {}): TInstancedMark => ({ position: { x: 1, y: 2, z: 3 }, scale: { x: 2, y: 4, z: 1 }, color: "#ff0000", ...over });
const batch = () => {
	const [geometry, material] = [new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial()];
	return { geometry, material, marks: new InstancedMarks(three, geometry, material, { name: "batch", renderOrder: 7 }) };
};
const matrixAt = (mesh: unknown, i: number): number[] => {
	const matrix = new THREE.Matrix4();
	(mesh as THREE.InstancedMesh).getMatrixAt(i, matrix);
	return matrix.elements.map((n) => Math.round(n * 1e4) / 1e4 + 0);
};

describe("a batch of marks", () => {
	it("places a mark as three.js composes its position, its turn and its size, magnified about its position with its offset on its own plane", () => {
		const { marks } = batch();
		const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.3, -1.1, 0.7));
		const [position, scale, k] = [new THREE.Vector3(1, 2, 3), { x: 2, y: 4, z: 1 }, { x: 1.5, y: 3 }];
		const { mesh } = marks.update([mark({ quaternion: turn, scale, offset: { x: 5, y: -6 }, k })]);
		const middle = new THREE.Vector3(5 * k.x, -6 * k.y, 0).applyQuaternion(turn).add(position);
		const composed = new THREE.Matrix4().compose(middle, turn, new THREE.Vector3(scale.x * k.x, scale.y * k.y, 1));
		expect(matrixAt(mesh, 0)).toEqual(composed.elements.map((n) => Math.round(n * 1e4) / 1e4 + 0));
	});

	it("states each mark's colour as three.js reads it, and its light and its form beside it", () => {
		const { marks, geometry } = batch();
		const { mesh } = marks.update([mark(), mark({ color: "#808080", light: 0.25, cap: 0.5, line: -1, soft: true })]);
		const colors = (mesh as unknown as THREE.InstancedMesh).instanceColor;
		const grey = new THREE.Color("#808080");
		expect([...(colors?.array ?? [])].slice(0, 6).map((n) => n.toFixed(4))).toEqual([1, 0, 0, grey.r, grey.g, grey.b].map((n) => n.toFixed(4)));
		expect([...geometry.getAttribute("instanceForm").array].slice(0, 8), "a mark that states no light is fully lit").toEqual([1, 0, 0, 0, 0.25, 0.5, -1, 1]);
	});

	it("holds a band's curve in the columns of its matrix, with its width and whether it narrows to a point", () => {
		const { marks, geometry } = batch();
		const { mesh } = marks.update([{ curve: straight({ x: 0, y: 0, z: 0 }, { x: 3, y: 6, z: 9 }), width: 0.5, pointed: true, color: "#000", light: 0.5 }]);
		expect(matrixAt(mesh, 0)).toEqual([0, 0, 0, 0, 1, 2, 3, 0, 2, 4, 6, 0, 3, 6, 9, 1]);
		expect([...geometry.getAttribute("instanceForm").array].slice(0, 4)).toEqual([0.5, 0.5, 1, 0]);
	});

	it("draws marks of any number in one mesh, makes a larger one where they outgrow it, and releases what it held", () => {
		const { marks, geometry, material } = batch();
		const first = marks.update(Array.from({ length: 10 }, () => mark())).mesh as unknown as THREE.InstancedMesh;
		expect([first.count, first.name, first.renderOrder, first.frustumCulled]).toEqual([10, "batch", 7, false]);
		const released = vi.spyOn(first, "dispose");
		const grown = marks.update(Array.from({ length: marks.capacity + 1 }, () => mark()));
		expect(grown.replaced).toBe(first);
		expect(released).toHaveBeenCalledTimes(1);
		expect(marks.update([]).mesh?.count).toBe(0);
		const released2 = [vi.spyOn(geometry, "dispose"), vi.spyOn(material, "dispose")];
		marks.dispose();
		expect(released2.map((spy) => spy.mock.calls.length)).toEqual([1, 1]);
		expect([marks.count, marks.capacity]).toEqual([0, 0]);
	});

	it("releases the arrays it replaces as it grows, which three.js does as the geometry that holds them is disposed", () => {
		const { marks, geometry } = batch();
		marks.update([mark()]);
		const [first, released] = [geometry.getAttribute("instanceForm"), [] as unknown[]];
		geometry.addEventListener("dispose", () => released.push(geometry.getAttribute("instanceForm")));
		marks.update(Array.from({ length: marks.capacity + 1 }, () => mark()));
		expect(released).toEqual([first]);
	});

	it("writes one mark again where it stands among the others, and refuses a place that holds none", () => {
		const { marks } = batch();
		const moving = { ...mark(), position: { x: 0, y: 0, z: 0 } };
		const { mesh } = marks.update([mark(), moving, mark()]);
		const before = [matrixAt(mesh, 0), matrixAt(mesh, 2)];
		moving.position.x = 9;
		marks.write(1);
		expect([matrixAt(mesh, 0), matrixAt(mesh, 2)]).toEqual(before);
		expect(matrixAt(mesh, 1)[12]).toBe(9);
		expect(() => marks.write(3)).toThrow(absentMarkRefusal(3, 3));
	});
});
