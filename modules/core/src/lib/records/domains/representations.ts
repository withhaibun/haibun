/**
 * The representations the loaded steppers declare: for a type, the format its own records are stated in as text, such as the proof a step's record holds in N3. The step
 * that reads a record returns the text where its call names the format, so a record's address, its links and its read serve it as they serve every format.
 */
import type { TStepFormat } from "../../steps/domains/stepper.js";

/** The format in which a record of the type `persistedAs` is read as text, by its media type. `text` returns the text of the record `id` at the level its call reads at. */
export type TRepresentation = { persistedAs: string; mediaType: string; text: (id: string) => Promise<string> };

/** The refusal of a second representation of a type. */
export const representedRefusal = (persistedAs: string, held: string, second: string): string =>
	`the type ${persistedAs} has the representation ${held}, so ${second} can't be a second one. Declare one representation for each type`;

// C-DECISION: a type has one representation, since a record's links state each relation once, and `alternate` is the relation of its representation.
export class Representations {
	private readonly byType = new Map<string, TRepresentation>();

	/** Throws where two of `declared` are of one type. */
	constructor(declared: readonly TRepresentation[]) {
		for (const one of declared) {
			const held = this.byType.get(one.persistedAs);
			if (held !== undefined) throw new Error(representedRefusal(one.persistedAs, held.mediaType, one.mediaType));
			this.byType.set(one.persistedAs, one);
		}
	}

	/** The representation of the records of the type `label`, or undefined where no stepper declares one. */
	of(label: string): TRepresentation | undefined {
		return this.byType.get(label);
	}

	/** Each representation as a format of the step that reads a record. */
	formats(): TStepFormat[] {
		return Array.from(this.byType.values(), ({ persistedAs, mediaType }) => ({ mediaType, of: persistedAs }));
	}
}
