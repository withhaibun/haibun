/**
 * The labels of the marks and the edges. Each states what it reads, its look and its measured size, and holds a text of troika's only while the picture draws it. So the
 * texts in a scene are those `drawn-labels.ts` selects, and their number depends on the size of the picture and not on how many records it draws.
 */
import { cutToFit } from "../derivations/label-cut.js";
import type { DrawnLabel, MarkLabel, Obj3D, TQuat4, XYZ } from "../domains/graph-types.js";
import type { TLabelMeasure } from "./label-measure.js";
import { makeTroikaText, type TTextAnchor } from "./troika-label.js";

/** How many labels that the picture stopped drawing keep their texts, so one that comes back is drawn at once. */
const KEPT_LABELS = 500;

/** How a label is drawn: on `parent`, which its mark or its edge holds, at `at` there. One that `turns` faces the camera itself, and another lies on a mark that does. A label with a `fit` is cut to that width. */
export type TSceneLabelLook = {
	parent: Obj3D;
	fontSize: number;
	color: string;
	renderOrder: number;
	anchor: TTextAnchor;
	emphasis: boolean | string;
	turns: boolean;
	at?: XYZ;
	fit?: number;
	halo?: string;
};

/** An object of three.js as far as the scene it stands in. */
type TInScene = { parent?: TInScene | null; isScene?: boolean };

/** Where a text `w` wide and `h` high starts from its position on each axis, by its anchor. */
const STARTS = { left: 0, center: -0.5, right: -1, bottom: 0, middle: -0.5, top: -1 } as const;

export class SceneLabel implements MarkLabel {
	#drawn: DrawnLabel | undefined;
	#text: string;
	/** The text as it is drawn, cut to its mark. */
	#written = "";
	#bounds: readonly [number, number, number, number] = [0, 0, 0, 0];
	#opacity = 1;
	#at: XYZ;
	/** Whether its text, where it holds one, is laid out. */
	#laid = true;
	readonly turns: boolean;

	constructor(
		text: string,
		readonly look: TSceneLabelLook,
		private readonly measure: TLabelMeasure,
		private readonly laidOut: () => void,
	) {
		this.#text = text;
		this.#at = look.at ?? { x: 0, y: 0, z: 0 };
		this.turns = look.turns;
		this.#write();
	}

	#write(): void {
		const { fit, fontSize, anchor } = this.look;
		this.#written = fit === undefined ? this.#text : cutToFit(this.#text, fit, (text) => this.measure(text).w * fontSize);
		const { w, h } = this.measure(this.#written);
		const [left, bottom] = [STARTS[anchor.x] * w * fontSize, STARTS[anchor.y] * h * fontSize];
		this.#bounds = [left, bottom, left + w * fontSize, bottom + h * fontSize];
	}

	/** Draws the label, or takes it off the picture with its text kept for its return. */
	show(on: boolean): void {
		if (on && this.#drawn === undefined) {
			this.#laid = false;
			const { parent: _parent, at: _at, turns: _turns, fit: _fit, ...look } = this.look;
			this.#drawn = makeTroikaText(this.#written, { ...look, laidOut: () => this.#landed() });
			this.#drawn.opacity = this.#opacity;
			this.place(this.#at);
		}
		if (this.#drawn !== undefined) this.look.parent[on ? "add" : "remove"]?.(this.#drawn.object);
	}

	#landed(): void {
		this.#laid = true;
		this.laidOut();
	}

	/** Whether its text is still to be laid out. */
	get laying(): boolean {
		return !this.#laid;
	}

	/** Whether what holds the label stands in a scene, so the picture may draw it. */
	get stands(): boolean {
		let at: TInScene | null | undefined = this.look.parent as TInScene | null | undefined;
		while (at && at.isScene !== true) at = at.parent;
		return at?.isScene === true;
	}

	/** Places the label at `at` on what holds it. */
	place(at: XYZ): void {
		this.#at = at;
		this.#drawn?.object.position.set(at.x, at.y, at.z);
	}

	get at(): XYZ {
		return this.#at;
	}

	get text(): string {
		return this.#text;
	}

	set text(text: string) {
		if (text === this.#text) return;
		this.#text = text;
		this.#write();
		if (this.#drawn === undefined) return;
		this.#laid = false;
		this.#drawn.text = this.#written;
	}

	get color(): string {
		return this.look.color;
	}

	set color(color: string) {
		this.look.color = color;
		if (this.#drawn !== undefined) this.#drawn.color = color;
	}

	get halo(): string | undefined {
		return this.look.halo;
	}

	set halo(color: string | undefined) {
		if (this.#drawn !== undefined) this.#drawn.halo = color;
		if (color !== undefined) this.look.halo = color;
	}

	get opacity(): number {
		return this.#opacity;
	}

	set opacity(opacity: number) {
		this.#opacity = opacity;
		if (this.#drawn !== undefined) this.#drawn.opacity = opacity;
	}

	get bounds(): readonly [number, number, number, number] {
		return this.#bounds;
	}

	faceCamera(q: TQuat4): void {
		this.#drawn?.faceCamera(q);
	}

	dispose(): void {
		this.show(false);
		this.#drawn?.dispose();
		this.#drawn = undefined;
	}
}

/** The labels of one scene, and the texts of those it draws. */
export class SceneLabels {
	#drawn: ReadonlySet<MarkLabel> = new Set();
	/** The labels that keep a text without being drawn, the longest so first: each may return, since what holds it stands in the scene. */
	readonly #kept = new Set<MarkLabel>();

	/** `measure` states what a text takes, and `laidOut` is called as a drawn text is laid out, off the main thread, so a resting scene draws it. */
	constructor(
		private readonly measure: TLabelMeasure,
		private readonly laidOut: () => void,
	) {}

	label(text: string, look: TSceneLabelLook): SceneLabel {
		return new SceneLabel(text, look, this.measure, this.laidOut);
	}

	/** Draws `labels` and no other. Returns whether that changes what is drawn. */
	draw(labels: ReadonlySet<MarkLabel>): boolean {
		const [come, gone] = [[...labels].filter((label) => !this.#drawn.has(label)), [...this.#drawn].filter((label) => !labels.has(label))];
		this.#drawn = labels;
		for (const label of come) {
			this.#kept.delete(label);
			label.show(true);
		}
		for (const label of gone) {
			label.show(false);
			this.#kept.add(label);
		}
		for (const label of this.#kept) if (this.#kept.size > KEPT_LABELS || !label.stands) this.#release(label);
		return come.length + gone.length > 0;
	}

	/** Whether the text of a drawn label is still to be laid out. */
	get laying(): boolean {
		return [...this.#drawn].some((label) => label.laying);
	}

	/** Turns to the camera the drawn labels that no mark turns. */
	faceCamera(q: TQuat4): void {
		for (const label of this.#drawn) if (label.turns) label.faceCamera(q);
	}

	#release(label: MarkLabel): void {
		this.#kept.delete(label);
		label.dispose();
	}

	dispose(): void {
		this.draw(new Set());
		for (const label of this.#kept) this.#release(label);
	}
}
