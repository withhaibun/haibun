/**
 * The light of the marks the graph draws: every change of a mark's opacity eases from what it is now to its aim, so a reader sees which marks a
 * hover, a preview or a search dims and lights, what comes and what goes. An aim stated anew on the way turns the light back from where it is. For a
 * reader who prefers reduced motion, each mark takes its aim at once.
 */
import { EFFECT_MS, easeInOutCubic } from "../domains/effects.js";

/** What the scene lights: a node's visual, an edge, a label, or a material of a group's box. */
export type TLitMark = { opacity: number };
type TMove = { from: number; to: number; at: number };

export class LightTween {
	readonly #moves = new Map<TLitMark, TMove>();
	/** The marks that go out together, and what releases them once they are out. */
	readonly #goingOut = new Map<readonly TLitMark[], () => void>();

	/** `now` is the scene's clock, and `moves` states whether the reader takes motion. */
	constructor(
		private readonly now: () => number,
		private readonly moves: () => boolean,
	) {}

	/** Whether a mark's light is on its way, which the scene draws. */
	get running(): boolean {
		return this.#moves.size > 0;
	}

	/** Aims the light of `mark` at `to`, from what it is now. */
	aim(mark: TLitMark, to: number): void {
		if ((this.#moves.get(mark)?.to ?? mark.opacity) === to) return;
		if (this.moves()) this.#moves.set(mark, { from: mark.opacity, to, at: this.now() });
		else this.#land(mark, to);
	}

	/** Draws `mark`, which the scene didn't draw before, from dark to `to`. */
	comeIn(mark: TLitMark, to: number): void {
		mark.opacity = 0;
		this.aim(mark, to);
	}

	/** Lets `marks` go dark together, and calls `release` once they are. */
	goOut(marks: readonly TLitMark[], release: () => void): void {
		this.#goingOut.set(marks, release);
		for (const mark of marks) this.aim(mark, 0);
		this.#releaseDark();
	}

	/** Gives `next`, which is drawn in place of `mark`, its light and its aim. */
	replace(mark: TLitMark, next: TLitMark): void {
		next.opacity = mark.opacity;
		const move = this.#moves.get(mark);
		if (move === undefined) return;
		this.#moves.delete(mark);
		this.#moves.set(next, move);
	}

	/** Draws each light on its way as it is now. */
	update(): void {
		const [now, moves] = [this.now(), this.moves()];
		for (const [mark, { from, to, at }] of this.#moves) {
			const share = moves ? (now - at) / EFFECT_MS.light : 1;
			if (share >= 1) this.#land(mark, to);
			else mark.opacity = from + (to - from) * easeInOutCubic(Math.max(0, share));
		}
		this.#releaseDark();
	}

	/** Releases at once every mark that goes out. */
	end(): void {
		for (const marks of this.#goingOut.keys()) for (const mark of marks) this.#land(mark, 0);
		this.#releaseDark();
		this.#moves.clear();
	}

	#land(mark: TLitMark, to: number): void {
		mark.opacity = to;
		this.#moves.delete(mark);
	}

	#releaseDark(): void {
		for (const [marks, release] of this.#goingOut) {
			if (marks.some((mark) => this.#moves.has(mark))) continue;
			this.#goingOut.delete(marks);
			release();
		}
	}
}
