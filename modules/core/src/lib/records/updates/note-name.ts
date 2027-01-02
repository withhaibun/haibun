/** The update of the notes to the name that the words of their text give them, which was the start of the text as it is written in markdown. */
import { HAS_BODY_EDGE } from "../../domains/record-labels.js";
import { textName } from "../../domains/discourse-writes.js";
import { MEDIA_TYPE } from "../../domains/media-types.js";
import { NoteSchema } from "../../domains/note-domain.js";
import type { TRecordUpdate } from "../domains/record-updates.js";
import { NOTE_WITHOUT_DERIVATION } from "./note-derivation.js";

const { nameFrom: _words, ...asWritten } = NOTE_WITHOUT_DERIVATION;
/** The topology of the notes while a note was named by its text as it is written. */
export const NOTE_NAMED_AS_WRITTEN = asWritten;

export const updates: readonly TRecordUpdate[] = [
	{
		outcome: "A note is named by the words of its text, without its markup",
		from: { topology: NOTE_NAMED_AS_WRITTEN, schema: NoteSchema },
		beside: HAS_BODY_EDGE,
		next: (note, bodies) => {
			const text = bodies.find(({ mediaType }) => mediaType === MEDIA_TYPE.markdown)?.content;
			return typeof text === "string" ? { ...note, name: textName(text) } : note;
		},
	},
];
