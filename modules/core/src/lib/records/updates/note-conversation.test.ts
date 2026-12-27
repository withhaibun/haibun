import { describe, expect, it } from "vitest";
import { Access } from "../../domains/access-levels.js";
import { itemAt } from "../../domains/item-at.js";
import { NOTE_LABEL } from "../../domains/record-labels.js";
import { LinkRelations } from "../../domains/link-relations.js";
import { NoteSchema } from "../../domains/note-domain.js";
import { storedShapes } from "../domains/stored-shapes.js";
import { updates } from "./note-conversation.js";

describe("the update of the notes whose schema states their conversation", () => {
	const { from, next } = itemAt(updates, 0);

	it("leads from the shape a store held before, whatever the type declares later", () => {
		expect(storedShapes([from])).toEqual({ [NOTE_LABEL]: "dHPXmzhqqq4yPCZAxAfIx1pSo59q42iv6CxtyoscBLw" });
	});

	it("keeps the conversation a record states, which the schema now reads", () => {
		const held = {
			"@type": NOTE_LABEL,
			id: "n2",
			author: "user:tester",
			generatedAtTime: "2026-12-06T00:00:00.000Z",
			accessLevel: Access.private,
			[LinkRelations.CONTEXT.rel]: "n1",
		};
		const updated = next(held, [], () => false);
		expect(updated).toEqual(held);
		expect(NoteSchema.parse(updated)[LinkRelations.CONTEXT.rel]).toBe("n1");
	});
});
