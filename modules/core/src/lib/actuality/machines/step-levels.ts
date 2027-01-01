import { isReturned, type TAction, type TReturned } from "../../domains/actions.js";
import { moreRestricted, readMoreWidely, type AccessLevel } from "../../domains/resources.js";
import type { TSeqPath } from "../../domains/protocol.js";

/** A step in progress: the level its record states, the most confidential level at which it, or a step beneath it, read a value its arguments name, where one did, the level up to which its call is returned a
 *  value and the actions the call holds, and the most confidential level of the values its result may quote, apart for each action whose holders read them and for those that a level alone states. */
export type TStepLevel = {
	readonly level: AccessLevel;
	readAt: AccessLevel | undefined;
	readonly returnedAt: AccessLevel;
	readonly held: string | readonly string[] | undefined;
	readonly quoted: Map<TAction | undefined, AccessLevel>;
};

const morePrivate = (one: AccessLevel | undefined, other: AccessLevel): AccessLevel => (one === undefined ? other : moreRestricted(one, other));

/**
 * The levels of the steps in progress that leave a record. A step's result can quote the result of a step beneath it, whose record is more confidential where it read a value of its
 * author's, such as a variable under `reading at "unrestricted"`. A step that ends reads here whether its record may state its result.
 */
export class StepLevels {
	readonly #held = new Map<string, TStepLevel>();

	/** Holds the step at `path`, whose record states `level`. `readAt` is the level it reads the values its arguments name at, where they name any, and `quotedAt` the level of those its result may quote. Each
	 *  step above it in progress may quote what its record states above the call's level, as `narrowed` states it does. Returns the step's level, which a write the step makes after it ends reads too. */
	begin(path: TSeqPath, { quotedAt, narrowed, ...step }: Omit<TStepLevel, "quoted"> & { quotedAt: AccessLevel; narrowed: boolean }): Readonly<TStepLevel> {
		// X-DECISION: a value that a statement bound, or that an argument names, is quoted by its level alone, also where a read returned it whose action the caller holds: a variable is a record at that
		// level, which a caller reads by the level it reads at.
		const begun: TStepLevel = { ...step, quoted: new Map([[undefined, quotedAt]]) };
		this.#held.set(path.join("."), begun);
		if (narrowed) this.#mayQuote(path.slice(0, -1), step.level);
		return begun;
	}

	/** States that the step at `path` returned the value `returned`, which its result and those of the steps above it in progress quote, where its level is more confidential than those its call is returned. */
	returned(path: TSeqPath, returned: TReturned): void {
		const held = this.#held.get(path.join("."));
		if (held !== undefined && readMoreWidely(held.returnedAt, returned.level)) this.#mayQuote(path, returned.level, returned.heldBy);
	}

	/** Holds that the step at `path` and each above it may quote a value read at `level`, which the holders of `heldBy` read too, where it is stated. */
	#mayQuote(path: TSeqPath, level: AccessLevel, heldBy?: TAction): void {
		for (let depth = path.length; depth > 0; depth--) {
			const step = this.#held.get(path.slice(0, depth).join("."));
			if (step === undefined) continue;
			// A record states nothing more of a value that is no more confidential than the record is.
			if (readMoreWidely(step.level, level)) step.readAt = morePrivate(step.readAt, level);
			step.quoted.set(heldBy, morePrivate(step.quoted.get(heldBy), level));
		}
	}

	/** The most confidential level of the values that the result of the step at `path` may quote and that its call isn't returned (`isReturned`), and undefined where it is returned each. */
	unread(path: TSeqPath): AccessLevel | undefined {
		const step = this.#held.get(path.join("."));
		if (step === undefined) return undefined;
		const { quoted, returnedAt, held } = step;
		return [...quoted].reduce<AccessLevel | undefined>(
			(unread, [heldBy, level]) => (isReturned({ level, heldBy }, returnedAt, held) ? unread : morePrivate(unread, level)),
			undefined,
		);
	}

	/** The level of the values that the result of the step at `path` may quote, where it is more confidential than the step's record, and undefined otherwise. */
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
