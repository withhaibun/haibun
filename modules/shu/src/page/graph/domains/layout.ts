/** What a layout of the graph is given, and what it returns. Each is held in typed arrays, which a page hands to a worker without a copy, and which a layout in another language reads as they are. */

/** An array of numbers over either kind of buffer: one that is handed over, or, on a page isolated from other origins, one that both sides read. */
type TNumbers = Float64Array<ArrayBufferLike>;

/** The nodes and the links of one placement, each by its index. A number a node or a link doesn't state is NaN. */
export type TLayoutInput = {
	/** The nodes the graph already placed hold still, so its newcomers settle near where they start in place of crossing the layout. */
	damped: boolean;
	/** The x and y of each node before the placement. */
	at: TNumbers;
	/** The x and y each node is held at. */
	held: TNumbers;
	/** The x and y each node is drawn toward, and how strongly. */
	toward: TNumbers;
	/** How strongly each node repels the others. */
	charge: TNumbers;
	/** The radius within which each node keeps another out. */
	radius: TNumbers;
	/** The nodes each link joins. */
	ends: Uint32Array<ArrayBufferLike>;
	/** The length each link is drawn to. */
	length: TNumbers;
	/** How strongly each link is drawn to its length. One that doesn't state it is as strong as its ends have few links. */
	spring: TNumbers;
};

/** The x and y of each node, by its index. */
export type TPlaces = TNumbers;

/** The buffers of `arrays` that are handed to the other side: each but one that both sides read. */
export const handedOver = (arrays: readonly unknown[]): ArrayBuffer[] =>
	arrays.flatMap((array) => (ArrayBuffer.isView(array) && array.buffer instanceof ArrayBuffer ? [array.buffer] : []));
