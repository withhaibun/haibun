/**
 * Picture planes: a record's picture drawn as a plane in a spatial surface, billboarded toward the camera like
 * a label. The bytes arrive as an object URL through the File's own content link, so a picture is read under
 * the reader's authority and never from another host. Textures are cached by source, so a redraw reuses the
 * one already decoded; disposing a plane disposes its mesh and material, never the shared texture.
 */
import type { DrawnLabel, TQuat4, XYZ } from "../domains/graph-types.js";
import type { Disposable, Obj3D } from "./enclosure.js";

/** One depicted record a surface draws as a picture, at its WGS84 position, from `src`. */
export type TPictureInput = { readonly id: string; readonly latitude: number; readonly longitude: number; readonly src: string };

/** The slice of the scene's `super-three` a picture plane needs. */
export type PictureThree = {
	PlaneGeometry: new (width: number, height: number) => Disposable;
	Mesh: new (geometry: unknown, material: unknown) => Obj3D & { geometry: Disposable; quaternion: { copy(q: unknown): void } };
	MeshBasicMaterial: new (params: Record<string, unknown>) => Disposable & { map?: unknown; needsUpdate: boolean };
	CanvasTexture: new (canvas: HTMLCanvasElement) => Disposable;
};

/** The decoded texture per source, shared by every plane that draws it. */
const textures = new Map<string, Disposable>();
/** Sources whose picture is still decoding, so two planes of one source decode it once. */
const decoding = new Map<string, Promise<Disposable>>();

/** Decodes `src` into a shared texture, or returns the one already decoding or decoded. */
function textureFor(T: PictureThree, src: string): Promise<Disposable> {
	const held = textures.get(src);
	if (held !== undefined) return Promise.resolve(held);
	const pending = decoding.get(src);
	if (pending !== undefined) return pending;
	const promise = new Promise<Disposable>((resolve) => {
		const image = new Image();
		image.onload = () => {
			const canvas = document.createElement("canvas");
			canvas.width = image.naturalWidth;
			canvas.height = image.naturalHeight;
			const context = canvas.getContext("2d");
			if (context === null) return;
			context.drawImage(image, 0, 0);
			const texture = new T.CanvasTexture(canvas);
			textures.set(src, texture);
			resolve(texture);
		};
		image.src = src;
	});
	decoding.set(src, promise);
	return promise;
}

/** A picture plane standing at `at`, `size` wide and high, drawn as a label so the scene billboards it. */
export function makePicturePlane(T: PictureThree, picture: TPictureInput, size: number, at: XYZ, renderOrder: number): DrawnLabel {
	const material = new T.MeshBasicMaterial({ transparent: true, depthWrite: false, side: 2 });
	const mesh = new T.Mesh(new T.PlaneGeometry(size, size), material);
	mesh.position.set(at.x, at.y, at.z);
	mesh.renderOrder = renderOrder;
	let disposed = false;
	void textureFor(T, picture.src).then((texture) => {
		if (disposed) return;
		material.map = texture;
		material.needsUpdate = true;
	});
	return {
		text: picture.id,
		color: "#ffffff",
		halo: undefined,
		opacity: 1,
		bounds: undefined,
		object: mesh,
		faceCamera: (q: TQuat4) => mesh.quaternion.copy(q),
		dispose: () => {
			disposed = true;
			mesh.geometry.dispose();
			material.dispose();
		},
	};
}
