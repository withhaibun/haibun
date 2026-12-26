import { describe, expect, it, vi } from "vitest";
import { InstancedMarks, type TInstancedMarksThree, type TInstancedMeshLike } from "./instanced-marks.js";

function makeFakeThree() {
	const created: Array<{ geometry: unknown; material: unknown; capacity: number; matrices: unknown[]; colors: unknown[]; mesh: TInstancedMeshLike }> = [];
	class FakeVec {
		constructor(
			public x = 0,
			public y = 0,
			public z = 0,
		) {}
		set(x: number, y: number, z: number) {
			this.x = x;
			this.y = y;
			this.z = z;
			return this;
		}
	}
	class FakeQuat {
		constructor(
			public x = 0,
			public y = 0,
			public z = 0,
			public w = 1,
		) {}
		set(x: number, y: number, z: number, w: number) {
			this.x = x;
			this.y = y;
			this.z = z;
			this.w = w;
			return this;
		}
	}
	class FakeMatrix {
		last: { p: [number, number, number]; q: [number, number, number, number]; s: [number, number, number] } | undefined;
		compose(p: FakeVec, q: FakeQuat, s: FakeVec) {
			this.last = { p: [p.x, p.y, p.z], q: [q.x, q.y, q.z, q.w], s: [s.x, s.y, s.z] };
			return this;
		}
	}
	class FakeColor {
		css = "";
		set(css: string) {
			this.css = css;
			return this;
		}
	}
	class FakeInstancedMesh {
		count = 0;
		instanceMatrix = { needsUpdate: false };
		instanceColor = { needsUpdate: false };
		position = new FakeVec();
		scale = new FakeVec(1, 1, 1);
		renderOrder = 0;
		matrices: unknown[] = [];
		colors: unknown[] = [];
		geometry: { dispose: ReturnType<typeof vi.fn> };
		material: { dispose: ReturnType<typeof vi.fn> };
		computeBoundingSphere = vi.fn();
		dispose = vi.fn();
		constructor(
			geometry: unknown,
			material: unknown,
			public capacity: number,
		) {
			this.geometry = geometry as { dispose: ReturnType<typeof vi.fn> };
			this.material = material as { dispose: ReturnType<typeof vi.fn> };
			created.push({ geometry, material, capacity, matrices: this.matrices, colors: this.colors, mesh: this as unknown as TInstancedMeshLike });
		}
		setMatrixAt(index: number, matrix: FakeMatrix) {
			this.matrices[index] = matrix.last;
		}
		setColorAt(index: number, color: FakeColor) {
			this.colors[index] = color.css;
		}
	}
	const three: TInstancedMarksThree = {
		InstancedMesh: FakeInstancedMesh as unknown as TInstancedMarksThree["InstancedMesh"],
		Matrix4: FakeMatrix as unknown as TInstancedMarksThree["Matrix4"],
		Vector3: FakeVec as unknown as TInstancedMarksThree["Vector3"],
		Quaternion: FakeQuat as unknown as TInstancedMarksThree["Quaternion"],
		Color: FakeColor as unknown as TInstancedMarksThree["Color"],
	};
	return { three, created };
}

describe("InstancedMarks", () => {
	it("batches marks in one InstancedMesh, grows capacity geometrically, hides on empty update, and disposes cleanly", () => {
		const { three, created } = makeFakeThree();
		const geo = { dispose: vi.fn() };
		const mat = { dispose: vi.fn() };
		const marks = new InstancedMarks(three, geo, mat, { name: "batch", renderOrder: 7, initialCapacity: 2 });

		expect(marks.mesh).toBeUndefined();
		const first = marks.update([
			{ position: { x: 1, y: 2, z: 3 }, scale: { x: 2, y: 4, z: 2 }, color: "#112233" },
			{ position: { x: 4, y: 5, z: 6 }, quaternion: { x: 0, y: 1, z: 0, w: 0 }, scale: { x: 1, y: 3, z: 1 }, color: "#445566" },
		]);
		expect(created).toHaveLength(1);
		expect(first.replaced).toBeUndefined();
		expect(marks.count).toBe(2);
		expect(marks.capacity).toBe(2);
		expect(created[0]?.matrices).toEqual([
			{ p: [1, 2, 3], q: [0, 0, 0, 1], s: [2, 4, 2] },
			{ p: [4, 5, 6], q: [0, 1, 0, 0], s: [1, 3, 1] },
		]);
		expect(created[0]?.colors).toEqual(["#112233", "#445566"]);
		expect(first.mesh?.instanceMatrix.needsUpdate).toBe(true);
		expect(first.mesh?.instanceColor?.needsUpdate).toBe(true);

		const grown = marks.update([
			{ position: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 }, color: "#aaa" },
			{ position: { x: 1, y: 0, z: 0 }, scale: { x: 1, y: 2, z: 1 }, color: "#bbb" },
			{ position: { x: 2, y: 0, z: 0 }, scale: { x: 1, y: 3, z: 1 }, color: "#ccc" },
		]);
		expect(created).toHaveLength(2);
		expect(grown.replaced).toBe(first.mesh);
		expect((first.mesh as TInstancedMeshLike & { dispose: ReturnType<typeof vi.fn> }).dispose).toHaveBeenCalledTimes(1);
		expect(marks.capacity).toBe(4);
		expect(marks.count).toBe(3);

		marks.update([]);
		expect(marks.count).toBe(0);
		expect(grown.mesh?.count).toBe(0);

		marks.dispose();
		expect((grown.mesh as TInstancedMeshLike & { dispose: ReturnType<typeof vi.fn> }).dispose).toHaveBeenCalledTimes(1);
		expect(geo.dispose).toHaveBeenCalledTimes(1);
		expect(mat.dispose).toHaveBeenCalledTimes(1);
		expect(marks.mesh).toBeUndefined();
		expect(marks.capacity).toBe(0);
	});
});
