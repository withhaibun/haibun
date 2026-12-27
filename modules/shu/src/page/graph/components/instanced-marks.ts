/**
 * Marks drawn from the instances of one mesh: a single draw call holds every mark of one shape and one draw order, whether they are the
 * chips and bars of the records, the edges between them, or the globe's columns. A mark is a value that its owner keeps and changes, and a
 * write puts what it states now into the arrays the graphics card reads: its place, its size, its colour, its light and its form.
 */
import { GLOW_FALL } from "../derivations/highlight.js";
import type { TCubic } from "../derivations/edge-curve.js";
import { IDENTITY_QUAT, type TQuat4, type XYZ } from "../domains/graph-types.js";
import type { Obj3D } from "./enclosure.js";

/** What every mark states of its look: its colour and its light, from 0 to 1, which is 1 where it isn't stated. */
type TInstancedLook = { color: string; light?: number };

/** A mark that stands at a position, turned and sized. `offset` moves its middle on its own plane, as a chip's background stands beside the record's point, and
 *  `k` magnifies its size and that offset about its position. */
export type TInstancedMark = TInstancedLook & {
	readonly position: Readonly<XYZ>;
	readonly quaternion?: TQuat4;
	readonly scale: Readonly<XYZ>;
	readonly offset?: { readonly x: number; readonly y: number };
	readonly k?: { readonly x: number; readonly y: number };
	/** How far each pointed end of a flat mark reaches in, as a share of its height. */
	readonly cap?: number;
	/** The width of the outline that is drawn in place of a flat mark's fill: a share of its height, or, below zero, that many pixels. */
	readonly line?: number;
	/** Whether a flat mark falls off from its middle, as a glow does. */
	readonly soft?: boolean;
};

/** A band along a curve that faces the camera, `width` wide, which narrows to a point at its end where `pointed`. */
export type TInstancedBand = TInstancedLook & { curve: TCubic; readonly width: number; readonly pointed: boolean };

type TInstanced = TInstancedMark | TInstancedBand;

type TColor = { r: number; g: number; b: number; set(css: string): unknown };
type TAttribute = { readonly array: Float32Array; needsUpdate: boolean };
type TShader = { vertexShader: string; fragmentShader: string };
type TGeometry = { setAttribute(name: string, attribute: TAttribute): unknown };
type TPatched = { onBeforeCompile: (shader: TShader) => void; customProgramCacheKey: () => string };

/** The slice of `super-three`'s `InstancedMesh` that `InstancedMarks` drives. */
export type TInstancedMeshLike = Obj3D & {
	name: string;
	count: number;
	frustumCulled: boolean;
	instanceMatrix: TAttribute;
	instanceColor: TAttribute | null;
	geometry: { dispose(): void };
	material: { dispose(): void };
	dispose(): void;
};

/** The slice of the scene's `super-three` that a batch of marks is built from. */
export type TInstancedMarksThree = {
	InstancedMesh: new (geometry: unknown, material: unknown, count: number) => TInstancedMeshLike;
	InstancedBufferAttribute: new (array: Float32Array, itemSize: number) => TAttribute;
	Color: new () => TColor;
};

/** The slice of the scene's `super-three` that a flat mark and a band are built from. */
export type TMarkThree = TInstancedMarksThree & {
	PlaneGeometry: new (w: number, h: number, across?: number) => unknown;
	MeshBasicMaterial: new (params: Record<string, unknown>) => TPatched;
	DoubleSide: number;
};

/** The numbers a mark takes in each array. */
const SIZE = { matrix: 16, color: 3, form: 4 } as const;
const LEAST_CAPACITY = 16;

/** Writes where the mark `m` stands into the matrix that starts at `at`. */
function placeMark({ position, quaternion: q = IDENTITY_QUAT, scale, offset, k }: TInstancedMark, to: Float32Array, at: number): void {
	const [kx, ky] = k === undefined ? [1, 1] : [k.x, k.y];
	const [sx, sy, dx, dy] = [scale.x * kx, scale.y * ky, (offset?.x ?? 0) * kx, (offset?.y ?? 0) * ky];
	const { x, y, z, w } = q;
	const [rx, ry, rz] = [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w)];
	const [ux, uy, uz] = [2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w)];
	to[at] = rx * sx;
	to[at + 1] = ry * sx;
	to[at + 2] = rz * sx;
	to[at + 4] = ux * sy;
	to[at + 5] = uy * sy;
	to[at + 6] = uz * sy;
	to[at + 8] = 2 * (x * z + y * w) * scale.z;
	to[at + 9] = 2 * (y * z - x * w) * scale.z;
	to[at + 10] = (1 - 2 * (x * x + y * y)) * scale.z;
	to[at + 12] = position.x + rx * dx + ux * dy;
	to[at + 13] = position.y + ry * dx + uy * dy;
	to[at + 14] = position.z + rz * dx + uz * dy;
	to[at + 15] = 1;
}

/** Writes the four points of a band's curve into the columns of the matrix that starts at `at`, which a band's material reads as such. */
function placeBand({ curve }: TInstancedBand, to: Float32Array, at: number): void {
	for (let i = 0; i < 4; i++) {
		const { x, y, z } = curve[i as 0 | 1 | 2 | 3];
		to[at + i * 4] = x;
		to[at + i * 4 + 1] = y;
		to[at + i * 4 + 2] = z;
	}
}

/** The refusal of a write of a mark that a batch of `count` marks doesn't hold. */
export const absentMarkRefusal = (i: number, count: number): string => `there is no mark ${i} among the ${count} drawn`;

export class InstancedMarks {
	#mesh: TInstancedMeshLike | undefined;
	#form: TAttribute | undefined;
	#capacity = 0;
	#items: readonly TInstanced[] = [];
	readonly #color: TColor;
	/** Each colour the marks state, as the graphics card reads it: a graph draws many marks in few colours. */
	readonly #colors = new Map<string, readonly [number, number, number]>();

	constructor(
		private readonly three: TInstancedMarksThree,
		private readonly geometry: unknown,
		private readonly material: unknown,
		private readonly options: { readonly name: string; readonly renderOrder: number },
	) {
		this.#color = new three.Color();
	}

	/** How many marks the mesh draws. */
	get count(): number {
		return this.#items.length;
	}

	/** How many marks the mesh has room for. */
	get capacity(): number {
		return this.#capacity;
	}

	/** Draws `items` in their order, in place of the marks drawn before. Returns the mesh, and the one it replaces where the marks outgrew it, so the caller puts
	 *  the new one in the scene. */
	update(items: readonly TInstanced[]): { mesh: TInstancedMeshLike | undefined; replaced: TInstancedMeshLike | undefined } {
		this.#items = items;
		const replaced = items.length > this.#capacity ? this.#grow(items.length) : undefined;
		if (this.#mesh !== undefined) this.#mesh.count = items.length;
		for (let i = 0; i < items.length; i++) this.write(i);
		return { mesh: this.#mesh, replaced };
	}

	/** Writes the mark at `i` of those drawn as it is now. */
	write(i: number): void {
		const [item, mesh, form] = [this.#items[i], this.#mesh, this.#form];
		if (item === undefined || mesh === undefined || form === undefined || mesh.instanceColor === null) throw new Error(absentMarkRefusal(i, this.count));
		if ("curve" in item) {
			placeBand(item, mesh.instanceMatrix.array, i * SIZE.matrix);
			this.#writeForm(form.array, i, item.light, item.width, item.pointed ? 1 : 0, 0);
		} else {
			placeMark(item, mesh.instanceMatrix.array, i * SIZE.matrix);
			this.#writeForm(form.array, i, item.light, item.cap ?? 0, item.line ?? 0, item.soft === true ? 1 : 0);
		}
		const [r, g, b] = this.#rgb(item.color);
		const [colors, at] = [mesh.instanceColor.array, i * SIZE.color];
		colors[at] = r;
		colors[at + 1] = g;
		colors[at + 2] = b;
		mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = form.needsUpdate = true;
	}

	#writeForm(to: Float32Array, i: number, light = 1, a: number, b: number, c: number): void {
		const at = i * SIZE.form;
		to[at] = light;
		to[at + 1] = a;
		to[at + 2] = b;
		to[at + 3] = c;
	}

	#rgb(css: string): readonly [number, number, number] {
		const held = this.#colors.get(css);
		if (held !== undefined) return held;
		this.#color.set(css);
		const rgb = [this.#color.r, this.#color.g, this.#color.b] as const;
		this.#colors.set(css, rgb);
		return rgb;
	}

	/** Makes a mesh with room for `needed` marks, at least twice what the last one had. Returns the mesh it replaces. */
	#grow(needed: number): TInstancedMeshLike | undefined {
		const { InstancedMesh, InstancedBufferAttribute } = this.three;
		const replaced = this.#mesh;
		replaced?.geometry.dispose(); // three.js releases the buffers of the attributes a geometry holds as it is disposed, and makes them again as the next mesh is drawn
		replaced?.dispose();
		this.#capacity = Math.max(needed, LEAST_CAPACITY, this.#capacity * 2);
		const mesh = new InstancedMesh(this.geometry, this.material, this.#capacity);
		mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(this.#capacity * SIZE.color), SIZE.color);
		this.#form = new InstancedBufferAttribute(new Float32Array(this.#capacity * SIZE.form), SIZE.form);
		(this.geometry as TGeometry).setAttribute("instanceForm", this.#form);
		// The marks spread over the whole picture, so the mesh is always drawn rather than measured at each change.
		mesh.frustumCulled = false;
		mesh.name = this.options.name;
		mesh.renderOrder = this.options.renderOrder;
		this.#mesh = mesh;
		return replaced;
	}

	/** Releases the mesh with its geometry and its material. */
	dispose(): void {
		this.#mesh?.dispose();
		this.#mesh?.geometry.dispose();
		this.#mesh?.material.dispose();
		this.#mesh = undefined;
		this.#capacity = 0;
		this.#items = [];
	}
}

/** Returns `material` with its shaders patched: each text of `vertex` and of `fragment` in place of the chunk of three.js it names. three.js shares one program among the materials
 *  whose key is one, so `name` sets the patch apart. */
function patched(name: string, material: TPatched, vertex: Record<string, string>, fragment: Record<string, string>): TPatched {
	const patch = (source: string, chunks: Record<string, string>): string =>
		Object.entries(chunks).reduce((code, [chunk, text]) => code.replace(`#include <${chunk}>`, text), source);
	material.onBeforeCompile = (shader) => {
		shader.vertexShader = patch(shader.vertexShader, vertex);
		shader.fragmentShader = patch(shader.fragmentShader, fragment);
	};
	material.customProgramCacheKey = () => name;
	return material;
}

const FORM = "varying vec4 vForm;\nvarying vec3 vAt;";

/** Returns what draws a flat mark: a rectangle, one with pointed ends, the outline of either, or a glow, as its form states: its light, its cap, its line and its softness. */
export const flatMark = (three: TMarkThree): { geometry: unknown; material: unknown } => ({
	geometry: new three.PlaneGeometry(1, 1),
	material: patched(
		"shu-flat-mark",
		new three.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false, side: three.DoubleSide, forceSinglePass: true }),
		{
			common: `#include <common>\nattribute vec4 instanceForm;\n${FORM}`,
			// The point on the mark, in heights of the mark from its middle, and the mark's width in its heights.
			begin_vertex: `#include <begin_vertex>
				vForm = instanceForm;
				vAt.z = length(instanceMatrix[0].xyz) / max(length(instanceMatrix[1].xyz), 1e-6);
				vAt.xy = position.xy * vec2(vAt.z, 1.0);`,
		},
		{
			common: `#include <common>\n${FORM}`,
			color_fragment: `#include <color_fragment>
				vec2 fromMiddle = abs(vAt.xy);
				float inside = min(0.5 - fromMiddle.y, (0.5 * (0.5 * vAt.z - fromMiddle.x) - vForm.y * fromMiddle.y) / length(vec2(0.5, vForm.y)));
				float px = max(fwidth(inside), 1e-6);
				float shape = clamp(1.0 + inside / px, 0.0, 1.0);
				if (vForm.z != 0.0) shape *= clamp(0.5 + ((vForm.z > 0.0 ? vForm.z : -vForm.z * px) - inside) / px, 0.0, 1.0);
				if (vForm.w > 0.0) {
					float out_ = 2.0 * length(vAt.xy / vec2(max(vAt.z, 1e-6), 1.0));
					shape = out_ < ${GLOW_FALL.at} ? mix(${GLOW_FALL.middle}, ${GLOW_FALL.there}, out_ / ${GLOW_FALL.at}) : ${GLOW_FALL.there} * clamp((1.0 - out_) / (1.0 - ${GLOW_FALL.at}), 0.0, 1.0);
				}
				diffuseColor.a *= vForm.x * shape;`,
		},
	),
});

/** Returns what draws a band along a curve in `steps` straight runs. The form reads its light, its width and whether it narrows to a point. */
export const bandMark = (three: TMarkThree, steps: number): { geometry: unknown; material: unknown } => ({
	geometry: new three.PlaneGeometry(1, 1, steps),
	material: patched(
		"shu-band-mark",
		new three.MeshBasicMaterial({ transparent: true, depthWrite: false, side: three.DoubleSide, forceSinglePass: true }),
		{
			common: `#include <common>\nattribute vec4 instanceForm;\n${FORM}`,
			project_vertex: `
				float t = position.x + 0.5, s = 1.0 - t;
				vec3 a = instanceMatrix[0].xyz, b = instanceMatrix[1].xyz, c = instanceMatrix[2].xyz, d = instanceMatrix[3].xyz;
				vec4 mvPosition = modelViewMatrix * vec4(s * s * s * a + 3.0 * s * s * t * b + 3.0 * s * t * t * c + t * t * t * d, 1.0);
				vec3 along = mat3(modelViewMatrix) * (s * s * (b - a) + 2.0 * s * t * (c - b) + t * t * (d - c));
				vec3 side = cross(along, mvPosition.xyz);
				mvPosition.xyz += side / max(length(side), 1e-9) * position.y * instanceForm.y * (1.0 - instanceForm.z * t);
				gl_Position = projectionMatrix * mvPosition;
				vForm = instanceForm;`,
		},
		{ common: `#include <common>\n${FORM}`, color_fragment: "#include <color_fragment>\n\t\t\t\tdiffuseColor.a *= vForm.x;" },
	),
});
