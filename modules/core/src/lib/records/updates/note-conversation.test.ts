import { describe, expect, it } from "vitest";
import { Access } from "../../domains/access-levels.js";
import { itemAt } from "../../domains/item-at.js";
import { CONVERSATION_LABEL, NOTE_LABEL, PRINCIPAL_LABEL } from "../../domains/record-labels.js";
import { LinkRelations } from "../../domains/link-relations.js";
import { noteDomainDefinition } from "../../domains/note-domain.js";
import { shapesBeforeLevelNames } from "../../test/update-rules.js";
import { referenceTo, type TNode } from "../domains/unit.js";
import { updates } from "./note-conversation.js";

const IN = LinkRelations.CONTEXT.rel;
const note = (id: string, stated: Record<string, unknown>): TNode => ({
	"@type": NOTE_LABEL,
	id,
	author: "user:tester",
	name: `the words of ${id}`,
	generatedAtTime: "2026-12-06T00:00:00.000Z",
	accessLevel: Access.confidential,
	...stated,
});

describe("the updates of the notes to the Conversation each is in", () => {
	const { next } = itemAt(updates, 1);
	const updated = (held: TNode) => {
		const created: TNode[] = [];
		return {
			node: next(
				held,
				[],
				() => false,
				(each) => created.push(each),
			),
			created,
		};
	};
	const conversation = { "@type": CONVERSATION_LABEL, id: "first", accessLevel: Access.confidential, generatedAtTime: "2026-12-06T00:00:00.000Z" };

	it("lead from the shapes a store held before, whatever the type declares later", () => {
		expect(updates.map(({ from }) => shapesBeforeLevelNames([from])[NOTE_LABEL])).toEqual([
			"dHPXmzhqqq4yPCZAxAfIx1pSo59q42iv6CxtyoscBLw",
			"xvkb6NGwU-Gn4tJAHfR8v3B7exSNDA-IpQGLvLhCiJM",
		]);
		expect(updates.map(({ from }) => shapesBeforeLevelNames([from]))).not.toContainEqual(shapesBeforeLevelNames([noteDomainDefinition]));
	});

	it("link a note to the Conversation of the first question it stated, and that question to the one it names", () => {
		const { [IN]: _stated, ...later } = note("later", {});
		expect(updated(note("later", { [IN]: "first" }))).toEqual({ node: { ...later, [IN]: referenceTo(CONVERSATION_LABEL, "first") }, created: [conversation] });
		const question = note("first", { [LinkRelations.ADDRESSED_TO.rel]: referenceTo("Kihan", "a model") });
		expect(updated(question)).toEqual({ node: { ...question, [IN]: referenceTo(CONVERSATION_LABEL, "first") }, created: [{ ...conversation, name: "the words of first" }] });
	});

	it("leave a note that is in no conversation as it is", () => {
		const kept = note("a comment", { [LinkRelations.ADDRESSED_TO.rel]: referenceTo(PRINCIPAL_LABEL, "a reader") });
		expect(updated(kept)).toEqual({ node: kept, created: [] });
	});
});
