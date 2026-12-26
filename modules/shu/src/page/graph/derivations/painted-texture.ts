/** A picture that scenes draw many times, painted once on one canvas. */

/** A texture as the picture hands it out. */
export type TPaintedTexture = { clone(): TPaintedTexture };

/** The slice of the scene's THREE that a painted picture needs, passed in, never separately imported. */
export type PaintedThree = { CanvasTexture: new (canvas: HTMLCanvasElement) => TPaintedTexture };

/**
 * Returns the function that gives each mark or surface a texture of its own, over the one picture that `paint` draws at its first use.
 * A renderer uploads the picture once for all of them. A texture holds each renderer that drew it, so an object disposes its own with its
 * material, and a scene that ends takes its textures with it.
 */
export function paintedTexture(
	name: string,
	[width, height]: readonly [number, number],
	paint: (context: CanvasRenderingContext2D) => void,
): (three: PaintedThree) => TPaintedTexture {
	let painted: TPaintedTexture | undefined;
	return (three) => {
		if (painted === undefined) {
			const canvas = Object.assign(document.createElement("canvas"), { width, height });
			const context = canvas.getContext("2d");
			if (context === null) throw new Error(`the canvas refused a 2d context, so ${name} can't be painted`);
			paint(context);
			painted = new three.CanvasTexture(canvas);
		}
		return painted.clone();
	};
}
