/** What an edge of the graph states beneath its predicate, as the picture draws it and the accessible reading reads it. */
import { ellipsize } from "@haibun/core/lib/domains/util.js";

/** The lines each edge states beneath its predicate, by the edge's key (`edgeKey`). */
export type TEdgeNotes = ReadonlyMap<string, readonly string[]>;

/** The longest line of a note the picture draws, which the reading states whole. */
const DRAWN_NOTE_CHARS = 60;

/** Returns an edge's text in the picture: its predicate, and each line of its note under it. */
export const withNotes = (text: string, notes: readonly string[] | undefined): string =>
	notes === undefined ? text : [text, ...notes.map((note) => ellipsize(note, DRAWN_NOTE_CHARS))].join("\n");

/** Whether `a` and `b` state the same on each edge, or on each node. */
export const sameNotes = <T>(a: ReadonlyMap<string, T>, b: ReadonlyMap<string, T>): boolean => JSON.stringify([...a]) === JSON.stringify([...b]);
