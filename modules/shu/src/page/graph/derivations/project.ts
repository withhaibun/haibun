/**
 * The one mapping between a canvas pixel and normalised device coordinates: the two directions the graph reads it in:
 * projecting a node OUT to the pixel it draws at, and picking a pointer's pixel back IN to the ray that hits it.
 *
 * These are exact inverses, and they must stay so: the graph projects a node to aim at it and raycasts that same pixel
 * to identify it, so any drift between the two directions means a node cannot be picked where it is drawn. Kept pure:
 * rect arithmetic without a camera or THREE, so the property is provable without a browser (polymorphic-project.test.ts),
 * leaving only the raycast itself to need one.
 */

/** Normalised device coordinates run -1..1 on each axis (y up), so the box's edge is 1 and its full extent is 2. */
export const NDC_EDGE = 1;
export const NDC_SPAN = NDC_EDGE * 2;

/** The part of a canvas' client rect that a projection fills. */
export type TCanvasRect = { left: number; top: number; width: number; height: number };

/** A point in normalised device coordinates. */
export type TNdc = { x: number; y: number };

/** A point in client (viewport) pixels, as a pointer event carries them. */
export type TClientPoint = { x: number; y: number };

/** Where NDC lands on screen: the pixel that draws a node projected to `ndc`. */
export function ndcToClient(ndc: TNdc, rect: TCanvasRect): TClientPoint {
	return { x: rect.left + ((ndc.x + NDC_EDGE) / NDC_SPAN) * rect.width, y: rect.top + ((NDC_EDGE - ndc.y) / NDC_SPAN) * rect.height };
}

/** What NDC a screen pixel names: the origin of a pick ray. The inverse of `ndcToClient`. */
export function clientToNdc(point: TClientPoint, rect: TCanvasRect): TNdc {
	return { x: ((point.x - rect.left) / rect.width) * NDC_SPAN - NDC_EDGE, y: NDC_EDGE - ((point.y - rect.top) / rect.height) * NDC_SPAN };
}

/** A camera's world matrix, column by column, as far as its back direction. */
type TBasisColumns = readonly [number, number, number, number, number, number, number, number, number, number, number, ...number[]];

/** Returns the camera's right, up and back directions in world space: the first three columns of its world matrix. A world
 *  direction's component along each is where it points on screen and toward the camera. */
export const cameraBasis = (m: TBasisColumns): { right: TXyz; up: TXyz; back: TXyz } => ({
	right: { x: m[0], y: m[1], z: m[2] },
	up: { x: m[4], y: m[5], z: m[6] },
	back: { x: m[8], y: m[9], z: m[10] },
});

/** A direction in world space. */
type TXyz = { x: number; y: number; z: number };

/** A box in client pixels: how far across and down it reaches, `y` counting down the canvas. */
export type TPxBox = { x: readonly [number, number]; y: readonly [number, number] };

/** Whether two drawn boxes share any part. */
export const boxesMeet = (a: TPxBox, b: TPxBox): boolean => a.x[0] < b.x[1] && b.x[0] < a.x[1] && a.y[0] < b.y[1] && b.y[0] < a.y[1];
/** Whether a drawn box covers the pixel `at`. */
export const boxHolds = ({ x, y }: TPxBox, at: TClientPoint): boolean => x[0] <= at.x && at.x <= x[1] && y[0] <= at.y && at.y <= y[1];
/** The box a canvas fills. */
export const canvasBox = ({ left, top, width, height }: TCanvasRect): TPxBox => ({ x: [left, left + width], y: [top, top + height] });
/** Whether any part of a drawn box shows on the canvas. */
export const showsOnCanvas = (box: TPxBox, canvas: TCanvasRect): boolean => boxesMeet(box, canvasBox(canvas));
/** Whether a drawn box stands whole on the canvas. */
export const boxWithin = ({ x, y }: TPxBox, { left, top, width, height }: TCanvasRect): boolean => x[0] >= left && x[1] <= left + width && y[0] >= top && y[1] <= top + height;

/** Where a node is drawn: its pixel, and whether it is in front of the camera. */
export type TDrawnAt = TClientPoint & { inFront: boolean };

/** The screen a camera draws the world on: its right and up in world space, where a world point draws in client pixels, the world length of
 *  one client pixel at a world point, which is null where the camera can't measure it, and the canvas it draws on. */
export type TScreen = { right: TXyz; up: TXyz; drawsAt: (at: TXyz) => TClientPoint; worldPerPxAt: (at: TXyz) => number | null; canvas: TCanvasRect };

/** Returns how far along the ray from `origin` in the unit direction `along` it first meets the sphere of `radius` about the world's origin, undefined where it misses it, or starts within it or past it. */
export function sphereAlong(radius: number, origin: TXyz, along: TXyz): number | undefined {
	const toward = -(origin.x * along.x + origin.y * along.y + origin.z * along.z);
	const within = radius ** 2 - (origin.x ** 2 + origin.y ** 2 + origin.z ** 2 - toward ** 2);
	const at = toward - Math.sqrt(Math.max(within, 0));
	return within < 0 || at < 0 ? undefined : at;
}
