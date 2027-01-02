import { describe, expect, it } from "vitest";
import { itemAt } from "../../domains/item-at.js";
import { NOTE_LABEL } from "../../domains/record-labels.js";
import { noteDomainDefinition } from "../../domains/note-domain.js";
import { shapesBeforeLevelNames } from "../../test/update-rules.js";
import { updates } from "./note-derivation.js";

describe("the update of the notes to a type that states what a note was derived from", () => {
	it("leads from the shape a store held before, whatever the type declares later", () => {
		expect(updates.map(({ from }) => shapesBeforeLevelNames([from])[NOTE_LABEL])).toEqual(["1g0mo02gARycTqv-X_0zAwYu_zOOFy6Fues-8JnkH20"]);
		expect(shapesBeforeLevelNames([itemAt(updates, 0).from])).not.toEqual(shapesBeforeLevelNames([noteDomainDefinition]));
	});
});
