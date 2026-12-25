import { moreRestricted, type AccessLevel } from "../../domains/resources.js";
import type { TSeqPath } from "../../domains/protocol.js";

/** A step in progress: the level its record states, and the most private level at which it, or a step beneath it, read arguments above the level its call reads at, where one did. */
export type TStepLevel = { readonly level: AccessLevel; readAt: AccessLevel | undefined };

const morePrivate = (one: AccessLevel | undefined, other: AccessLevel): AccessLevel => (one === undefined ? other : moreRestricted(one, other));

/**
 * The levels of the steps in progress that leave a record. A step's result can quote the result of a step beneath it, whose record is more private where it read a value of its
 * author's, such as a variable under `reading at "public"`. A step that ends reads here whether its record may state its result.
 */
export class StepLevels {
	readonly #held = new Map<string, TStepLevel>();

	/** Holds the step at `path`, whose record states `level`. `readAt` is the level it reads its arguments at, where they are above its call's level. Each step above it in progress may quote what its record
	 *  states above the call's level, as `narrowed` states it does. Returns the step's level, which a write the step makes after it ends reads too. */
	begin(path: TSeqPath, level: AccessLevel, readAt: AccessLevel | undefined, narrowed: boolean): Readonly<TStepLevel> {
		const begun: TStepLevel = { level, readAt };
		this.#held.set(path.join("."), begun);
		if (!narrowed) return begun;
		for (let depth = path.length - 1; depth > 0; depth--) {
			const above = this.#held.get(path.slice(0, depth).join("."));
			if (above !== undefined) above.readAt = morePrivate(above.readAt, level);
		}
		return begun;
	}

	/** The level of the values that the result of the step at `path` may quote, where it is more private than the step's record, and undefined otherwise. */
	quotes(path: TSeqPath): AccessLevel | undefined {
		const held = this.#held.get(path.join("."));
		if (held?.readAt === undefined) return undefined;
		const quoted = moreRestricted(held.readAt, held.level);
		return quoted === held.level ? undefined : quoted;
	}

	/** Releases the step at `path` once it ended. */
	end(path: TSeqPath): void {
		this.#held.delete(path.join("."));
	}
}
