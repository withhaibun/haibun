/** The update of the notes, from the shape they had before the type's schema stated the conversation a note is part of. */
import { isPersisted } from "../../domains/domain-topology.js";
import { LinkRelations } from "../../domains/link-relations.js";
import { noteDomainDefinition as declared, NoteSchema } from "../../domains/note-domain.js";
import type { TRecordUpdate } from "../domains/record-updates.js";

const { topology } = declared;
if (!isPersisted(topology)) throw new Error("the notes are records of a store, and their type declares no topology that one holds");

export const updates: readonly TRecordUpdate[] = [
	{
		outcome: "A note's schema states the conversation the note is part of, which its records already held",
		from: { topology, schema: NoteSchema.omit({ [LinkRelations.CONTEXT.rel]: true }) },
		next: (record) => record,
	},
];
