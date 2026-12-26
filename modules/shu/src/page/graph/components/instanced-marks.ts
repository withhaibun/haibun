/**
 * Reusable `THREE.InstancedMesh` mark-batching class over structural `super-three` types (no direct `three` import).
 *
 * Designed for `VIEW.globe` density columns today and directly reusable for rendering tens of thousands of nodes or
 * markers in a single draw call (`Action:graph-of-tens-of-thousands`). Reuses scratch math objects across updates so
 * re-batching allocates nothing per instance, and disposes its owned geometry/material cleanly on teardown.
 */
import type { Obj3D } from "./enclosure.js";

/** Unit quaternion (`x, y, z, w`). */
export type TQuat4 = { readonly x: number; readonly y: number; readonly z: number; readonly w: number };

/** One batched instance transform and colour. */
export type TInstancedMark = {
	readonly position: { readonly x: number; readonly y: number; readonly z: number };
	readonly quaternion?: TQuat4;
	readonly scale: { readonly x: number; readonly y: number; readonly z: number };
	readonly color: string;
};

type TScratchVector = { set(x: number, y: number, z: number): TScratchVector };
type TScratchQuaternion = { set(x: number, y: number, z: number, w: number): TScratchQuaternion };
type TScratchMatrix = { compose(position: TScratchVector, quaternion: TScratchQuaternion, scale: TScratchVector): TScratchMatrix };
type TScratchColor = { set(css: string): TScratchColor };
type TNeedsUpdate = { needsUpdate: boolean };

/** Structural slice of `super-three`'s `InstancedMesh` used by `InstancedMarks`. */
export type TInstancedMeshLike = Obj3D & {
	count: number;
	instanceMatrix: TNeedsUpdate;
	instanceColor: TNeedsUpdate | null;
	setMatrixAt(index: number, matrix: TScratchMatrix): void;
	setColorAt(index: number, color: TScratchColor): void;
	computeBoundingSphere?(): void;
	geometry?: { dispose?(): void };
	material?: { dispose?(): void };
};

/** Structural slice of the scene's `super-three` needed to construct an `InstancedMarks` batch. */
export type TInstancedMarksThree = {
	InstancedMesh: new (geometry: unknown, material: unknown, count: number) => TInstancedMeshLike;
	Matrix4: new () => TScratchMatrix;
	Vector3: new (x?: number, y?: number, z?: number) => TScratchVector;
	Quaternion: new (x?: number, y?: number, z?: number, w?: number) => TScratchQuaternion;
	Color: new () => TScratchColor;
};

export type TInstancedMarksOptions = {
	/** Optional scene-object name for inspection/debugging. */
	readonly name?: string;
	/** Draw order inside the scene. */
	readonly renderOrder?: number;
	/** Initial capacity allocated before growing. Defaults to `16`. */
	readonly initialCapacity?: number;
};

const IDENTITY_QUAT: TQuat4 = { x: 0, y: 0, z: 0, w: 1 };

/**
 * Manages one `InstancedMesh` of homogeneous marks, growing capacity geometrically when needed and updating transforms
 * and per-instance colours in place in a single draw call.
 */
export class InstancedMarks {
	#mesh: TInstancedMeshLike | undefined;
	#capacity = 0;
	#count = 0;
	readonly #matrix: TScratchMatrix;
	readonly #pos: TScratchVector;
	readonly #quat: TScratchQuaternion;
	readonly #scale: TScratchVector;
	readonly #color: TScratchColor;

	constructor(
		private readonly three: TInstancedMarksThree,
		private readonly geometry: unknown,
		private readonly material: unknown,
		private readonly options: TInstancedMarksOptions = {},
	) {
		this.#matrix = new three.Matrix4();
		this.#pos = new three.Vector3();
		this.#quat = new three.Quaternion();
		this.#scale = new three.Vector3(1, 1, 1);
		this.#color = new three.Color();
	}

	/** Current live instance count drawn by the mesh. */
	get count(): number {
		return this.#count;
	}

	/** Current allocated capacity of the backing `InstancedMesh`. */
	get capacity(): number {
		return this.#capacity;
	}

	/** Backing `InstancedMesh`, or `undefined` before the first non-empty `update` or after `dispose`. */
	get mesh(): TInstancedMeshLike | undefined {
		return this.#mesh;
	}

	/** Ensures the backing `InstancedMesh` can hold `needed` instances; returns the active mesh (new if reallocated). */
	#ensureCapacity(needed: number): { mesh: TInstancedMeshLike; replaced: TInstancedMeshLike | undefined } {
		if (this.#mesh !== undefined && needed <= this.#capacity) return { mesh: this.#mesh, replaced: undefined };
		const nextCap = Math.max(needed, this.#capacity === 0 ? (this.options.initialCapacity ?? 16) : this.#capacity * 2);
		const replaced = this.#mesh;
		const mesh = new this.three.InstancedMesh(this.geometry, this.material, nextCap);
		if (this.options.name !== undefined) (mesh as TInstancedMeshLike & { name: string }).name = this.options.name;
		if (this.options.renderOrder !== undefined) mesh.renderOrder = this.options.renderOrder;
		this.#mesh = mesh;
		this.#capacity = nextCap;
		return { mesh, replaced };
	}

	/** Replaces all live instances in place. Returns `{ mesh, replaced }` so callers can re-parent only when capacity grows. */
	update(items: readonly TInstancedMark[]): { mesh: TInstancedMeshLike | undefined; replaced: TInstancedMeshLike | undefined } {
		if (items.length === 0) {
			if (this.#mesh !== undefined) this.#mesh.count = 0;
			this.#count = 0;
			return { mesh: this.#mesh, replaced: undefined };
		}
		const { mesh, replaced } = this.#ensureCapacity(items.length);
		for (let i = 0; i < items.length; i += 1) {
			const item = items[i];
			if (item === undefined) continue;
			const q = item.quaternion ?? IDENTITY_QUAT;
			this.#pos.set(item.position.x, item.position.y, item.position.z);
			this.#quat.set(q.x, q.y, q.z, q.w);
			this.#scale.set(item.scale.x, item.scale.y, item.scale.z);
			this.#matrix.compose(this.#pos, this.#quat, this.#scale);
			mesh.setMatrixAt(i, this.#matrix);
			this.#color.set(item.color);
			mesh.setColorAt(i, this.#color);
		}
		mesh.count = items.length;
		mesh.instanceMatrix.needsUpdate = true;
		if (mesh.instanceColor !== null) mesh.instanceColor.needsUpdate = true;
		mesh.computeBoundingSphere?.();
		this.#count = items.length;
		return { mesh, replaced };
	}

	/** Releases the backing mesh's geometry and material resources and resets live count/capacity. */
	dispose(): void {
		if (this.#mesh !== undefined) {
			this.#mesh.geometry?.dispose?.();
			this.#mesh.material?.dispose?.();
		}
		this.#mesh = undefined;
		this.#capacity = 0;
		this.#count = 0;
	}
}
