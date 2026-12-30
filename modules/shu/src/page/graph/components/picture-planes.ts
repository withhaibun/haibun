/**
 * Picture planes: a record's picture drawn as a plane in a spatial surface, billboarded toward the camera like
 * a label, from the bitmap the scene's picture store holds. A bitmap's texture is made once and shared by every
 * plane that draws it; disposing a plane disposes its mesh and material, and `releaseTexture` disposes the texture.
 */
import type { DrawnLabel, TQuat4, XYZ } from "../domains/graph-types.js";
import type { Disposable, Obj3D } from "./enclosure.js";

/** One depicted record a surface draws as a picture, at its WGS84 position, from `bitmap`. */
export type TPictureInput = { readonly id: string; readonly latitude: number; readonly longitude: number; readonly bitmap: ImageBitmap };

/** The slice of the scene's `super-three` a picture plane needs. */
export type PictureThree = {
	PlaneGeometry: new (width: number, height: number) => Disposable;
	Mesh: new (geometry: unknown, material: unknown) => Obj3D & { geometry: Disposable; quaternion: { copy(q: unknown): void } };
	MeshBasicMaterial: new (params: Record<string, unknown>) => Disposable;
	CanvasTexture: new (image: ImageBitmap) => Disposable;
};

/** Decodes an image to the bitmap a texture takes, flipped here since WebGL doesn't flip a bitmap. */
export const decodePicture = (blob: Blob): Promise<ImageBitmap> => createImageBitmap(blob, { imageOrientation: "flipY", premultiplyAlpha: "none" });

const textures = new WeakMap<ImageBitmap, Disposable>();

function textureFor(T: PictureThree, bitmap: ImageBitmap): Disposable {
	const held = textures.get(bitmap) ?? new T.CanvasTexture(bitmap);
	textures.set(bitmap, held);
	return held;
}

/** Disposes the texture made of `bitmap`, where one was. */
export function releaseTexture(bitmap: ImageBitmap): void {
	textures.get(bitmap)?.dispose();
	textures.delete(bitmap);
}

/** A picture plane standing at `at`, `size` wide and high, drawn as a label so the scene billboards it. */
export function makePicturePlane(T: PictureThree, picture: TPictureInput, size: number, at: XYZ, renderOrder: number): DrawnLabel {
	const material = new T.MeshBasicMaterial({ transparent: true, depthWrite: false, side: 2, map: textureFor(T, picture.bitmap) });
	const mesh = new T.Mesh(new T.PlaneGeometry(size, size), material);
	mesh.position.set(at.x, at.y, at.z);
	mesh.renderOrder = renderOrder;
	return {
		text: picture.id,
		color: "#ffffff",
		halo: undefined,
		opacity: 1,
		bounds: undefined,
		object: mesh,
		faceCamera: (q: TQuat4) => mesh.quaternion.copy(q),
		dispose: () => {
			mesh.geometry.dispose();
			material.dispose();
		},
	};
}
