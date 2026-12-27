/**
 * An edge as the scene draws it: a band along the edge's route, an arrowhead toward its target, and its label at the route's middle. The scene's batches draw the band and the
 * arrowhead, and the library's particles follow the curve the edge returns.
 */
import { EdgeCurve, straight, type TReachingRay } from "../derivations/edge-curve.js";
import type { LabelVisual, TEdgeCurve, TEdgeRoute, TEdgeVisual, XYZ } from "../domains/graph-types.js";
import { InstancedVisual, SHAPE, type TInstancedPart } from "./scene-marks.js";
import type { TInstancedBand } from "./instanced-marks.js";

/** An arrowhead's length, sized to a chip's text (about 3), and its width. */
const ARROW = { length: 3.5, width: 1.75 } as const;
/** An edge is drawn behind every mark. */
const EDGE_ORDER = { group: 0, within: 0 } as const;

export class EdgeVisual extends InstancedVisual implements TEdgeVisual {
	#curve: EdgeCurve | undefined;
	#look = { color: "#000000", light: 1 };
	#bands: TInstancedBand[] = [];

	/** An edge `width` world units thick that carries `label`. */
	constructor(
		readonly label: LabelVisual,
		private readonly width: number,
	) {
		super();
	}

	place(route: TEdgeRoute): TEdgeCurve {
		const curve = new EdgeCurve(route);
		const { points } = curve.measured((length) => [length / 2, Math.max(0, route.arrowAt * length - ARROW.length), route.arrowAt * length]);
		const [middle, tail, head] = points as [XYZ, XYZ, XYZ];
		const curves = [...curve.cubics, straight(tail, head)];
		if (this.#bands.length === curves.length) {
			this.#bands.forEach((band, i) => (band.curve = curves[i] ?? band.curve));
			this.looksNew = true;
		} else {
			const last = curves.length - 1;
			this.#bands = curves.map((run, i) => ({ curve: run, width: i === last ? ARROW.width : this.width, pointed: i === last, ...this.#look }));
			this.parts = this.#bands.map((mark, i): TInstancedPart => ({ mark, shape: i === last ? SHAPE.head : SHAPE.band, order: EDGE_ORDER }));
		}
		this.label.object.position.set(middle.x, middle.y, middle.z);
		this.#curve = curve;
		return curve;
	}

	paint(color: string): void {
		if (color !== this.#look.color) this.#draw({ ...this.#look, color });
	}

	get opacity(): number {
		return this.#look.light;
	}

	set opacity(light: number) {
		this.#draw({ ...this.#look, light });
	}

	#draw(look: { color: string; light: number }): void {
		this.#look = look;
		for (const band of this.#bands) Object.assign(band, look);
		this.looksNew = true;
	}

	/** Returns how far along `ray` it passes the edge's line, or undefined where it doesn't, or the edge is dark. */
	passedAt(ray: TReachingRay): number | undefined {
		return this.#look.light > 0 ? this.#curve?.passedAt(ray, this.width) : undefined;
	}

	/** Edges are drawn behind the marks in one colour or another, whichever is nearer, so their depth states no order. */
	protected override settle(): number {
		return 0;
	}
}
