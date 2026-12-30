// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { makePicturePlane, releaseTexture, type PictureThree } from "./picture-planes.js";

/** The part of three a picture plane is made of, which records the textures made and disposed. */
function fakeThree() {
	const made: ImageBitmap[] = [];
	const disposed: ImageBitmap[] = [];
	class Part {
		dispose(): void {
			// a part holds nothing to free
		}
	}
	const T = {
		PlaneGeometry: Part,
		MeshBasicMaterial: Part,
		Mesh: class {
			position = { set: () => undefined };
			quaternion = { copy: () => undefined };
			renderOrder = 0;
			constructor(readonly geometry: Part) {}
		},
		CanvasTexture: class {
			constructor(private readonly image: ImageBitmap) {
				made.push(image);
			}
			dispose(): void {
				disposed.push(this.image);
			}
		},
	};
	return { T: T as unknown as PictureThree, made, disposed };
}

describe("picture planes", () => {
	it("makes one texture of a bitmap, and disposes it once the bitmap is released, not with a plane", () => {
		const { T, made, disposed } = fakeThree();
		const bitmap = {} as ImageBitmap;
		const plane = () => makePicturePlane(T, { id: "a", latitude: 0, longitude: 0, bitmap }, 1, { x: 0, y: 0, z: 0 }, 1);
		const [first, second] = [plane(), plane()];
		first.dispose();
		second.dispose();
		expect([made.length, disposed.length]).toEqual([1, 0]);
		releaseTexture(bitmap);
		expect(disposed).toEqual([bitmap]);
	});
});
