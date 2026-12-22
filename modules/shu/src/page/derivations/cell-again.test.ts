/**
 * The control a stale cell of a thread offers: a step cell's statement, a question cell's turn and the model it names, and none for a
 * current record, a record that isn't a Note, or a prose Note.
 */
import { describe, expect, it } from "vitest";
import { LinkRelations, NOTE_LABEL } from "@haibun/core/lib/domains/resources.js";
import { InvalidationSchema } from "@haibun/core/lib/records/domains/invalidation.js";
import { STALENESS_UNREAD } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import { NOTE_EDGE } from "@haibun/core/lib/domains/note-domain.js";
import { EARL_LABEL } from "@haibun/core/lib/domains/earl.js";
import { referenceTo } from "@haibun/core/lib/records/domains/unit.js";
import { CELL_KIND, cellAgainOf } from "./cell-again.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";
import { ACTION_STATUS } from "@haibun/core/lib/domains/action-status.js";

const AT = "2026-12-06T00:00:00.000Z";
const CELL = { persistedAs: NOTE_LABEL, id: "cell-1" };
/** The invalidation that states the cell stale. */
const STALE = {
	invalidation: InvalidationSchema.parse({
		id: "inv-1",
		actionStatus: ACTION_STATUS.completed,
		attempts: 1,
		scheduledTime: AT,
		invalidatedType: NOTE_LABEL,
		invalidatedId: CELL.id,
		atTime: AT,
		depth: 1,
		generatedAtTime: AT,
		accessLevel: "private",
	}),
};
const STATED = { statement: { functor: "shown", args: [], options: [] }, line: "show the records" };
/** The conversation target type a model's records are, and a model of it. */
const MODEL_TYPE = "Kihan";
const MODEL = { persistedAs: MODEL_TYPE, id: "provider:model" };
const AUTHOR = { persistedAs: "Principal", id: "did:key:z6Mk" };

describe("a stale cell's control", () => {
	it("dispatches a step cell's statement again", () => {
		expect(cellAgainOf(CELL, { statement: STATED, accessLevel: Access.private }, [], STALE, [MODEL_TYPE])).toEqual({
			kind: CELL_KIND.step,
			cell: CELL,
			accessLevel: Access.private,
			statement: STATED,
		});
	});

	it("proves a step cell that states an assertion set again under that set", () => {
		const stated = { statement: STATED, accessLevel: Access.private, [NOTE_EDGE.assuming]: referenceTo(EARL_LABEL.assertionSet, "set-1") };
		expect(cellAgainOf(CELL, stated, [], STALE, [MODEL_TYPE])).toEqual({
			kind: CELL_KIND.step,
			cell: CELL,
			accessLevel: Access.private,
			statement: STATED,
			assuming: { persistedAs: EARL_LABEL.assertionSet, id: "set-1" },
		});
	});

	it("sends a question cell's question again to the model its turn named, in the session its context names, or that it names as a first question", () => {
		const again = { kind: CELL_KIND.question, question: CELL.id, targetType: MODEL_TYPE, target: MODEL.id };
		expect(cellAgainOf(CELL, { [LinkRelations.CONTEXT.rel]: "first" }, [AUTHOR, MODEL], STALE, [MODEL_TYPE])).toEqual({ ...again, session: "first" });
		expect(cellAgainOf(CELL, {}, [MODEL], STALE, [MODEL_TYPE]), "a session's first question names the session").toEqual({ ...again, session: CELL.id });
	});

	it("offers none for a current cell, a cell whose staleness wasn't read, a prose cell, a reply to a person, or a record that isn't a Note", () => {
		expect(cellAgainOf(CELL, { statement: STATED, accessLevel: Access.private }, [], { invalidation: null }, [MODEL_TYPE])).toBeUndefined();
		expect(cellAgainOf(CELL, { statement: STATED, accessLevel: Access.private }, [], { unread: STALENESS_UNREAD.heldCopy }, [MODEL_TYPE])).toBeUndefined();
		expect(cellAgainOf(CELL, { statement: STATED, accessLevel: Access.private }, [], undefined, [MODEL_TYPE])).toBeUndefined();
		expect(cellAgainOf(CELL, {}, [], STALE, [MODEL_TYPE]), "a prose cell").toBeUndefined();
		expect(cellAgainOf(CELL, {}, [AUTHOR], STALE, [MODEL_TYPE]), "a response, addressed to the person who asked").toBeUndefined();
		expect(cellAgainOf({ persistedAs: "Person", id: "p1" }, { statement: STATED, accessLevel: Access.private }, [], STALE, [MODEL_TYPE])).toBeUndefined();
	});
});
