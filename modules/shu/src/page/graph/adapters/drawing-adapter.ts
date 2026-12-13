/**
 * What the browser gives the graph to draw with.
 *
 * The scene's renderer draws with a WebGL2 context taken from a canvas as the scene is built, and the library it draws with has no
 * other path: the three both A-Frame and the graph's node shapes use is WebGL2 only. A browser that hands no context still reads and
 * places the graph's records and draws nothing of them, so a view needs the reading to keep an undrawn graph apart from a graph whose
 * store holds nothing. The probe takes the context on a canvas of its own, which is the reading the scene itself would have made.
 */
import { LACKS_WEBGL2, type TDrawing } from "../domains/drawing.js";

/** The reading, taken once for the page: every view on a page renders with the same adapter. */
let taken: TDrawing | undefined;

/** Releases the context the probe no longer needs: a browser keeps only a few live contexts, and past that it takes the oldest one
 *  down, so a probe that held its own could stop a later scene from drawing. */
function release(context: WebGLRenderingContext): void {
	context.getExtension("WEBGL_lose_context")?.loseContext();
}

/** Returns whether this browser hands a canvas the WebGL2 context the graph's renderer draws with. */
export function drawingAdapter(): TDrawing {
	if (taken === undefined) {
		const context = document.createElement("canvas").getContext("webgl2");
		if (context === null) taken = { draws: false, lacks: LACKS_WEBGL2 };
		else {
			release(context);
			taken = { draws: true };
		}
	}
	return taken;
}
