import { moreRestricted, type AccessLevel } from "../../domains/resources.js";
import type { TSeqPath } from "../../domains/protocol.js";

/** A step in progress: the level its record states, and the most private level of a step beneath it that read its arguments above the level its call reads at. */
type TStepLevel = { level: AccessLevel; beneath: AccessLevel };

/**
 * The levels of the steps in progress that leave a record. A step's result can quote the result of a step beneath it, whose record is more private where it read a value of its
 * author's, such as a variable under `reading at "public"`. A step that ends reads here whether its record may state its result.
 */
export class StepLevels {
	readonly #held = new Map<string, TStepLevel>();

	/** Holds the step at `path`, whose record states `level`. Where the step reads its arguments above its call's level, as `narrowed` states, each step above it in progress may quote them. */
	begin(path: TSeqPath, level: AccessLevel, narrowed: boolean): void {
		this.#held.set(path.join("."), { level, beneath: level });
		if (!narrowed) return;
		for (let depth = path.length - 1; depth > 0; depth--) {
			const above = this.#held.get(path.slice(0, depth).join("."));
			if (above !== undefined) above.beneath = moreRestricted(above.beneath, level);
		}
	}

	/** The level of the values that the result of the step at `path` may quote, where it is more private than the step's record, and undefined otherwise. */
	quotes(path: TSeqPath): AccessLevel | undefined {
		const held = this.#held.get(path.join("."));
		return held === undefined || held.beneath === held.level ? undefined : held.beneath;
	}

	/** Releases the step at `path` once it ended. */
	end(path: TSeqPath): void {
		this.#held.delete(path.join("."));
	}
}
