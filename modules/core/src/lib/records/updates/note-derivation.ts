/** The update of the notes to a type that states which records a note was derived from as a whole, so a store that holds notes reads that relation of them. No note stated it before, so each note stays as it is. */
import { isPersisted } from "../../domains/domain-topology.js";
import { LinkRelations } from "../../domains/link-relations.js";
import { noteDomainDefinition as declared, NoteSchema } from "../../domains/note-domain.js";
import type { TRecordUpdate } from "../domains/record-updates.js";

const { topology } = declared;
if (!isPersisted(topology)) throw new Error("the notes are records of a store, and their type declares no topology that one holds");
const { [LinkRelations.WAS_DERIVED_FROM.rel]: _derivedFrom, ...edges } = { ...topology.edges };
/** The topology of the notes while a note stated no record that it was derived from. */
export const NOTE_WITHOUT_DERIVATION = { ...topology, edges };

export const updates: readonly TRecordUpdate[] = [
	{ outcome: "A note can state the records that it was derived from", from: { topology: NOTE_WITHOUT_DERIVATION, schema: NoteSchema }, next: (note) => note },
];
