import { describe, expect, it } from "vitest";
import { Access } from "../../domains/access-levels.js";
import { itemAt } from "../../domains/item-at.js";
import { MEDIA_TYPE } from "../../domains/media-types.js";
import { BODY_LABEL, NOTE_LABEL } from "../../domains/record-labels.js";
import { noteDomainDefinition } from "../../domains/note-domain.js";
import { shapesBeforeLevelNames } from "../../test/update-rules.js";
import type { TNode } from "../domains/unit.js";
import { updates } from "./note-name.js";

const note: TNode = {
	"@type": NOTE_LABEL,
	id: "n-1",
	author: "user:tester",
	name: "- The seat. ([seat.txt](#File:umQ…",
	generatedAtTime: "2026-12-06T00:00:00.000Z",
	accessLevel: Access.confidential,
};
const body = (content: string, mediaType: string): TNode => ({ "@type": BODY_LABEL, id: `n-1-${mediaType}`, content, mediaType, accessLevel: Access.confidential });
const updated = (beside: readonly TNode[]): TNode =>
	itemAt(updates, 0).next(
		note,
		beside,
		() => false,
		() => undefined,
	);

describe("the update of the notes to the name their words give them", () => {
	it("leads from the shape a store held before, whatever the type declares later", () => {
		expect(updates.map(({ from }) => shapesBeforeLevelNames([from])[NOTE_LABEL])).toEqual(["LY5QSM5hXXztwEW8-ZJ34W8OSPn1SyU9dZlJEq-UHWs"]);
		expect(shapesBeforeLevelNames([itemAt(updates, 0).from])).not.toEqual(shapesBeforeLevelNames([noteDomainDefinition]));
	});

	it("names a note by the words of its own text, and leaves one whose text isn't held as it is", () => {
		const context = body('{"@graph":[]}', MEDIA_TYPE.json);
		expect(updated([context, body("- The seat. ([seat.txt](#File:umQw6iXQiDTh))", MEDIA_TYPE.markdown)])).toEqual({ ...note, name: "The seat. (seat.txt)" });
		expect(updated([context])).toEqual(note);
	});
});
