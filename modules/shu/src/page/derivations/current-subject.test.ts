/**
 * An entry without a record the instance doesn't hold.
 */
import { describe, expect, it } from "vitest";
import { anIndividual } from "@haibun/core/lib/conversation/domains/context-patterns.js";
import { NOTE_LABEL } from "@haibun/core/lib/domains/resources.js";
import type { TEntry } from "../domains/current-subject.js";
import { entryWithout } from "./current-subject.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";

const EMAIL = { id: "loaf-47", label: "Email" };
const TURN = "question-1";
const ENTRY: TEntry = {
	record: { id: "answer-1", label: NOTE_LABEL },
	turn: TURN,
	bundle: { patterns: [anIndividual(EMAIL.label, EMAIL.id), anIndividual("Email", "other")], accessLevel: Access.confidential },
};

describe("an entry without a record", () => {
	it("is none where the record is the entry's own or names the entry's turn", () => {
		expect(entryWithout(ENTRY, { id: "answer-1", label: NOTE_LABEL })).toBeNull();
		expect(entryWithout(ENTRY, { id: TURN, label: NOTE_LABEL })).toBeNull();
		expect(entryWithout(ENTRY, { id: TURN, label: "Email" }), "a record of another type with the turn's id isn't the turn").toBe(ENTRY);
	});

	it("doesn't name the record in its bundle, and is the entry itself where it never named the record", () => {
		expect(entryWithout(ENTRY, EMAIL)?.bundle.patterns).toEqual([anIndividual("Email", "other")]);
		expect(entryWithout(ENTRY, { id: "absent", label: "Email" })).toBe(ENTRY);
	});
});
