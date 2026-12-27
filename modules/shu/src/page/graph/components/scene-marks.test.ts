/** What the scene draws from instances, read back from the meshes the batches hold: which mark is in which, in what order, and what a change writes. */
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import type { XYZ } from "../domains/graph-types.js";
import type { Obj3D } from "./enclosure.js";
import { InstancedMarks, type TInstancedMark } from "./instanced-marks.js";
import { InstancedVisual, SceneMarks, SHAPE, type TDrawOrder, type TInstancedPart, type TSceneMarksThree } from "./scene-marks.js";

const ORDER = { group: 20, within: 21 };

/** A mark of one square whose place is its own. */
class Square extends InstancedVisual {
	readonly at: XYZ;
	constructor(x: number, z: number, order: TDrawOrder = ORDER) {
		super();
		this.at = { x, y: 0, z };
		this.parts = [this.#part(order)];
	}
	#part(order: TDrawOrder): TInstancedPart {
		const mark: TInstancedMark = { position: this.at, scale: { x: 1, y: 1, z: 1 }, color: "#123456" };
		return { mark, shape: SHAPE.flat, order };
	}
	reorder(order: TDrawOrder): void {
		this.parts = [this.#part(order)];
	}
	moveTo(x: number, z = this.at.z): void {
		[this.at.x, this.at.z] = [x, z];
		this.looksNew = true;
	}
	protected override settle(forward: XYZ): number {
		return this.at.x * forward.x + this.at.z * forward.z;
	}
}

const FRONT = { x: 0, y: 0, z: -1 };
function scene(drawn: Square[]) {
	const parent = new THREE.Group();
	let forward = FRONT;
	const marks = new SceneMarks({ three: () => THREE as unknown as TSceneMarksThree, parent: () => parent as unknown as Obj3D, drawn: () => drawn, forward: () => forward });
	/** The x of each mark each mesh draws, in the order it draws them, by the mesh's order. */
	const shown = (): Record<string, number[]> => {
		marks.update();
		const meshes = parent.children.flatMap((group) => group.children.map((mesh) => ({ group: group.renderOrder, mesh: mesh as THREE.InstancedMesh })));
		return Object.fromEntries(
			meshes.map(({ group, mesh }) => [`${group}/${mesh.renderOrder}`, Array.from({ length: mesh.count }, (_, i) => mesh.instanceMatrix.array[i * 16 + 12] ?? Number.NaN)]),
		);
	};
	return {
		parent,
		marks,
		shown,
		look: (at: XYZ) => {
			forward = at;
		},
	};
}

describe("the scene's marks", () => {
	it("are drawn by one mesh for each order, the farthest first, and those as far as each other in the order the scene states them", () => {
		const { shown } = scene([new Square(1, 0), new Square(2, -50), new Square(3, 0), new Square(4, 0, { group: 22, within: 21 })]);
		expect(shown()).toEqual({ "20/21": [2, 1, 3], "22/21": [4] });
	});

	it("are ordered again as the camera turns, or one of them moves nearer", () => {
		const [near, far] = [new Square(1, 0), new Square(2, -50)];
		const { shown, look } = scene([near, far]);
		expect(shown()).toEqual({ "20/21": [2, 1] });
		look({ x: 0, y: 0, z: 1 });
		expect(shown()).toEqual({ "20/21": [1, 2] });
		near.moveTo(1, -90);
		look(FRONT);
		expect(shown()).toEqual({ "20/21": [1, 2] });
	});

	it("write a mark that moves across the picture alone, and none where none changed", () => {
		const [still, moving] = [new Square(1, 0), new Square(2, 0)];
		const { shown } = scene([still, moving]);
		shown();
		const write = vi.spyOn(InstancedMarks.prototype, "write");
		try {
			shown();
			expect(write).not.toHaveBeenCalled();
			moving.moveTo(7);
			expect(shown()).toEqual({ "20/21": [1, 7] });
			expect(write.mock.calls).toEqual([[1]]);
		} finally {
			write.mockRestore();
		}
	});

	it("follow what the scene states: a mark that comes, one that goes, and one drawn in another order", () => {
		const drawn = [new Square(1, 0), new Square(2, 0)];
		const { shown, parent, marks } = scene(drawn);
		shown();
		drawn.push(new Square(3, 0));
		expect(shown()).toEqual({ "20/21": [1, 2, 3] });
		drawn.shift();
		drawn[0]?.reorder({ group: 22, within: 21 });
		expect(shown()).toEqual({ "20/21": [3], "22/21": [2] });
		marks.dispose();
		expect(parent.children).toEqual([]);
	});
});
