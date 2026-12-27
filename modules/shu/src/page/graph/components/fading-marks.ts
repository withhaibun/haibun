/** A group of marks that comes in as a view first draws it and goes out as the reader leaves the view. */
import type { LabelVisual, TLitMark } from "../domains/graph-types.js";
import { disposeGroup, type Obj3D } from "./enclosure.js";

/** The scene's light, as marks that come and go take it. */
export type TMarkLight = { comeIn(mark: TLitMark, to: number): void; goOut(marks: readonly TLitMark[], release: () => void): void };

type TShown = { readonly group: Obj3D; readonly labels: readonly LabelVisual[] };

/** Returns what lights the marks of `group`: the materials of its objects, and the labels, whose text lights itself. */
function marksOf({ group, labels }: TShown): TLitMark[] {
	const texts = new Set<unknown>(labels.map(({ object }) => object));
	const materials = new Set<TLitMark>();
	const collect = (object: Obj3D): void => {
		const { material } = object as { material?: TLitMark };
		if (material !== undefined && !texts.has(object)) materials.add(material);
		for (const child of object.children) collect(child);
	};
	collect(group);
	return [...materials, ...labels];
}

export class FadingMarks {
	#shown: TShown | undefined;

	constructor(private readonly light: TMarkLight) {}

	get labels(): readonly LabelVisual[] {
		return this.#shown?.labels ?? [];
	}

	/** Draws `group` in `parent`, in place of the group drawn before. The first one comes in. */
	show(parent: Obj3D, group: Obj3D, labels: readonly LabelVisual[] = []): void {
		const was = this.#shown;
		if (was?.group === group) return;
		if (was !== undefined) disposeGroup(was.group, true);
		parent.add(group);
		this.#shown = { group, labels };
		if (was === undefined) for (const mark of marksOf(this.#shown)) this.light.comeIn(mark, mark.opacity);
	}

	/** Lets the marks go out where they are, and releases them once they are out. */
	leave(): void {
		const shown = this.#shown;
		if (shown === undefined) return;
		this.#shown = undefined;
		this.light.goOut(marksOf(shown), () => disposeGroup(shown.group, true));
	}

	/** Releases the marks at once. */
	clear(): void {
		if (this.#shown !== undefined) disposeGroup(this.#shown.group, true);
		this.#shown = undefined;
	}
}
