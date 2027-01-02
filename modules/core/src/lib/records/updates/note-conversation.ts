/** The updates of the notes: from the shape they had before the type's schema stated the conversation a note is part of, and from the shape that stated it as the id of its first question. */
import * as z from "zod";
import { CONVERSATION_LABEL } from "../../domains/record-labels.js";
import { LinkRelations } from "../../domains/link-relations.js";
import { NoteSchema } from "../../domains/note-domain.js";
import type { TRecordUpdate } from "../domains/record-updates.js";
import { NOTE_NAMED_AS_WRITTEN as topology } from "./note-name.js";
import { NODE_KEY, referencedNames, referenceTo, type TNode } from "../domains/unit.js";

const IN = LinkRelations.CONTEXT.rel;
/** The topology of the notes while a property stated their conversation, which an edge states now. */
const STATED = { ...topology, properties: { ...topology.properties, [IN]: IN }, edges: Object.fromEntries(Object.entries({ ...topology.edges }).filter(([edge]) => edge !== IN)) };
/** The label of the type of the models, which a conversation's questions are addressed to. */
const MODEL_LABEL = "Kihan";

/** Returns the id of the conversation a note was part of: the one it states, or its own where it is a question that starts one. */
function conversationOf(note: TNode): string | undefined {
	const stated = note[IN];
	if (typeof stated === "string") return stated;
	return referencedNames(note[LinkRelations.ADDRESSED_TO.rel]).some(({ label }) => label === MODEL_LABEL) ? String(note.id) : undefined;
}

export const updates: readonly TRecordUpdate[] = [
	{
		outcome: "A note's schema states the conversation the note is part of, which its records already held",
		from: { topology: STATED, schema: NoteSchema },
		next: (record) => record,
	},
	{
		outcome: "A note links the Conversation it is in, whose id is that of the conversation's first question",
		from: { topology: STATED, schema: NoteSchema.extend({ [IN]: z.string().optional() }) },
		// X-DECISION: the first question names the conversation. A note that the update reaches before that question creates the conversation without a name, and at the note's own level.
		next: (note, _beside, _move, create) => {
			const { [IN]: _stated, ...kept } = note;
			const id = conversationOf(note);
			if (id === undefined) return kept;
			const { accessLevel, generatedAtTime, name } = note;
			create({ [NODE_KEY.type]: CONVERSATION_LABEL, id, accessLevel, generatedAtTime, ...(note.id === id && name !== undefined ? { name } : {}) });
			return { ...kept, [IN]: referenceTo(CONVERSATION_LABEL, id) };
		},
	},
];
